"""FastAPI application factory."""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI
from pydantic import BaseModel

from .api import admin, catalogue, dashboard, tickets
from .auth import mint_token
from .config import Settings, get_settings
from .db import close_pool, tx
from .errors import ApiError, FeatureDisabled, Forbidden, NotFound, api_error_handler


def require_itsm_enabled(settings: Settings = Depends(get_settings)) -> None:
    if not settings.enable_itsm:
        raise FeatureDisabled("ITSM is not enabled")


class DevTokenIn(BaseModel):
    person_id: str


def create_app() -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        close_pool()

    app = FastAPI(title="DreamShift ITSM", version="0.1.0", lifespan=lifespan,
                  docs_url="/docs" if settings.is_dev else None, redoc_url=None)
    app.add_exception_handler(ApiError, api_error_handler)

    @app.get("/health")
    def health():
        with tx(None) as cur:
            cur.execute("select 1")
        return {"status": "ok", "env": settings.app_env, "itsm_enabled": settings.enable_itsm}

    v1 = APIRouter(prefix="/api/v1", dependencies=[Depends(require_itsm_enabled)])
    for module in (tickets, catalogue, dashboard, admin):
        v1.include_router(module.router)

    if settings.allow_dev_tokens:
        if not settings.is_dev:  # belt and braces; Settings already refuses this in production
            raise RuntimeError("Development tokens are only available in development")

        @v1.post("/dev/token", tags=["development"])
        def dev_token(body: DevTokenIn):
            """DEVELOPMENT ONLY: sign a token for an existing person, as EMS would."""
            with tx(None) as cur:
                cur.execute("select * from people where id = %s", (body.person_id,))
                person = cur.fetchone()
            if not person:
                raise NotFound("No such person")
            if not person["active"]:
                raise Forbidden("Person is inactive")
            return {"token": mint_token(settings, sub=person["id"], email=person["email"],
                                        name=person["name"], ems_role=person["ems_role"]),
                    "warning": "Development token. Never enabled in production."}

    app.include_router(v1)
    return app


app = create_app()
