import pytest

from itsm.domain import lifecycle as lc
from itsm.domain.forms import FormError, validate_schema, validate_submission


def state(status, assignee=None, deadline=None, resolution=None):
    return lc.TicketState(status, assignee, deadline, resolution)


def test_every_status_has_a_staff_transition_entry():
    assert set(lc.STAFF_TRANSITIONS) == set(lc.STATUSES)
    for targets in lc.STAFF_TRANSITIONS.values():
        assert targets <= set(lc.STATUSES)


def test_requester_cannot_accept_or_progress_work():
    for to in ("triage", "accepted", "scheduled", "in_progress"):
        with pytest.raises(lc.TransitionError):
            lc.check_transition(state("submitted"), to, is_staff=False, is_requester=True)


def test_requester_can_cancel_confirm_and_reopen():
    lc.check_transition(state("submitted"), "cancelled", is_staff=False, is_requester=True, reason="no longer needed")
    lc.check_transition(state("awaiting_confirmation", "e", resolution="done"), "closed", is_staff=False, is_requester=True)
    lc.check_transition(state("closed"), "reopened", is_staff=False, is_requester=True, reason="still broken")


def test_scheduling_needs_assignee_and_commitment():
    with pytest.raises(lc.TransitionError, match="Assign"):
        lc.check_transition(state("accepted"), "scheduled", is_staff=True, is_requester=False)
    with pytest.raises(lc.TransitionError, match="committed deadline"):
        lc.check_transition(state("accepted", "e"), "scheduled", is_staff=True, is_requester=False)
    lc.check_transition(state("accepted", "e", "2030-01-01"), "scheduled", is_staff=True, is_requester=False)


def test_confirmation_and_closing_need_resolution():
    with pytest.raises(lc.TransitionError, match="resolution"):
        lc.check_transition(state("in_progress", "e"), "awaiting_confirmation", is_staff=True, is_requester=False)
    lc.check_transition(state("in_progress", "e"), "awaiting_confirmation", is_staff=True, is_requester=False,
                        resolution="Fixed the sync")


def test_reasons_required_for_negative_moves():
    with pytest.raises(lc.TransitionError, match="reason"):
        lc.check_transition(state("triage"), "rejected", is_staff=True, is_requester=False)


def test_terminal_states_are_final_except_reopen_from_closed():
    assert lc.STAFF_TRANSITIONS["rejected"] == frozenset()
    assert lc.STAFF_TRANSITIONS["cancelled"] == frozenset()
    assert lc.STAFF_TRANSITIONS["closed"] == frozenset({"reopened"})


SCHEMA = [
    {"key": "system", "label": "System", "type": "system", "required": True},
    {"key": "freq", "label": "Frequency", "type": "select", "options": ["Daily", "Weekly"]},
    {"key": "minutes", "label": "Minutes", "type": "number", "min": 0, "max": 100},
    {"key": "at", "label": "At", "type": "datetime"},
    {"key": "link", "label": "Link", "type": "url"},
]


def test_form_validation_accepts_clean_data():
    out = validate_submission(SCHEMA, {"system": " n8n ", "freq": "Daily", "minutes": 5,
                                       "at": "2030-01-01T09:00:00+05:30", "link": "https://x.io/a"})
    assert out["system"] == "n8n"


@pytest.mark.parametrize("data,field", [
    ({}, "system"),
    ({"system": "x", "freq": "Hourly"}, "freq"),
    ({"system": "x", "minutes": 500}, "minutes"),
    ({"system": "x", "minutes": True}, "minutes"),
    ({"system": "x", "at": "2030-01-01T09:00:00"}, "at"),
    ({"system": "x", "link": "javascript:alert(1)"}, "link"),
    ({"system": "x", "surprise": 1}, "surprise"),
])
def test_form_validation_rejects_bad_fields(data, field):
    with pytest.raises(FormError) as exc:
        validate_submission(SCHEMA, data)
    assert field in exc.value.errors


def test_schema_validation():
    validate_schema(SCHEMA)
    with pytest.raises(FormError):
        validate_schema([{"key": "A b", "label": "", "type": "nope"}])
    with pytest.raises(FormError):
        validate_schema([{"key": "a", "label": "A", "type": "select"}])
