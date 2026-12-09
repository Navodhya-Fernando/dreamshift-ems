"""Dynamic request forms.

A request type's ``form_schema`` is a list of field definitions stored as configuration:

    {"key": "affected_system", "label": "Affected system", "type": "system", "required": true}

Supported types: text, textarea, number, date, datetime, select, multiselect, url, system,
boolean, attachment. Submissions are validated here, on the server, against that schema.
"""
from __future__ import annotations

import datetime as dt
import re
from typing import Any

FIELD_TYPES = {"text", "textarea", "number", "date", "datetime", "select", "multiselect", "url", "system", "boolean", "attachment"}
_KEY = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_URL = re.compile(r"^https?://[^\s]{3,2000}$")
MAX_TEXT = {"text": 500, "textarea": 10000, "system": 200, "url": 2000}


class FormError(ValueError):
    def __init__(self, errors: dict[str, str]):
        super().__init__("; ".join(f"{k}: {v}" for k, v in errors.items()))
        self.errors = errors


def validate_schema(schema: Any) -> list[dict]:
    """Validate a form definition (used by the catalogue admin API)."""
    if not isinstance(schema, list):
        raise FormError({"form_schema": "must be a list"})
    seen: set[str] = set()
    errors: dict[str, str] = {}
    for i, field in enumerate(schema):
        if not isinstance(field, dict):
            errors[f"[{i}]"] = "must be an object"
            continue
        key, ftype = field.get("key"), field.get("type")
        if not isinstance(key, str) or not _KEY.match(key):
            errors[f"[{i}].key"] = "must be snake_case"
        elif key in seen:
            errors[f"[{i}].key"] = "duplicate"
        else:
            seen.add(key)
        if ftype not in FIELD_TYPES:
            errors[f"[{i}].type"] = f"must be one of {sorted(FIELD_TYPES)}"
        if ftype in {"select", "multiselect"} and not (isinstance(field.get("options"), list) and field["options"]):
            errors[f"[{i}].options"] = "required for select fields"
        if not isinstance(field.get("label"), str) or not field["label"].strip():
            errors[f"[{i}].label"] = "required"
    if errors:
        raise FormError(errors)
    return schema


def validate_submission(schema: list[dict], data: Any) -> dict:
    """Return cleaned form data or raise ``FormError`` with per-field messages."""
    if data is None:
        data = {}
    if not isinstance(data, dict):
        raise FormError({"form_data": "must be an object"})
    fields = {f["key"]: f for f in schema}
    errors: dict[str, str] = {}
    for key in data:
        if key not in fields:
            errors[key] = "unknown field"
    clean: dict[str, Any] = {}
    for key, f in fields.items():
        value = data.get(key)
        empty = value is None or value == "" or value == []
        if empty:
            if f.get("required"):
                errors[key] = "required"
            continue
        try:
            clean[key] = _coerce(f, value)
        except ValueError as exc:
            errors[key] = str(exc)
    if errors:
        raise FormError(errors)
    return clean


def _coerce(f: dict, value: Any) -> Any:
    t = f["type"]
    if t in {"text", "textarea", "system", "url"}:
        if not isinstance(value, str):
            raise ValueError("must be text")
        value = value.strip()
        if len(value) > MAX_TEXT[t]:
            raise ValueError(f"must be at most {MAX_TEXT[t]} characters")
        if t == "url" and not _URL.match(value):
            raise ValueError("must be an http(s) URL")
        return value
    if t == "number":
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("must be a number")
        if "min" in f and value < f["min"] or "max" in f and value > f["max"]:
            raise ValueError("out of range")
        return value
    if t == "boolean":
        if not isinstance(value, bool):
            raise ValueError("must be true or false")
        return value
    if t == "date":
        return dt.date.fromisoformat(str(value)).isoformat()
    if t == "datetime":
        parsed = dt.datetime.fromisoformat(str(value))
        if parsed.tzinfo is None:
            raise ValueError("must include a time zone offset")
        return parsed.isoformat()
    if t == "select":
        if value not in f["options"]:
            raise ValueError("not an allowed option")
        return value
    if t == "multiselect":
        if not isinstance(value, list) or any(v not in f["options"] for v in value):
            raise ValueError("contains an option that is not allowed")
        return list(dict.fromkeys(value))
    if t == "attachment":
        # Attachment ids are issued by the attachment service (Phase 2); only shape is checked here.
        if not isinstance(value, list) or not all(isinstance(v, str) and len(v) <= 64 for v in value):
            raise ValueError("must be a list of attachment ids")
        return value
    raise ValueError("unsupported field type")
