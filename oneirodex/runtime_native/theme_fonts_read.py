"""Native authenticated read API for the selectable theme-font catalogue."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .json_routes import JsonRoutes


class ThemeFontsData:
    """Read the local font inventory without calling providers or writing files."""

    def __init__(self, font_path: str | None = None):
        self.font_path = font_path

    def catalogue(self) -> dict:
        from oneirodex.utils.theme_fonts import (
            PLATFORM_FONT_HINTS,
            available_fonts,
        )

        catalogue = available_fonts(self.font_path)
        return {
            'fonts': [
                {'id': key, **{k: v for k, v in entry.items() if k != 'file'}}
                for key, entry in sorted(catalogue.items())
            ],
            'platform_hints': PLATFORM_FONT_HINTS,
            'note': (
                'Console manufacturers\' typefaces are not bundled — these are '
                'OFL/public-domain faces chosen to evoke each era. Custom licensed '
                'fonts are managed by your server administrator.'
            ),
        }


def create_theme_fonts_read_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or ThemeFontsData(flask_app.config.get('FONT_PATH') or None)
    routes = JsonRoutes(flask_app, **wiring)

    def theme_fonts_catalogue(ctx):
        try:
            from oneirodex.utils.api_contract import api_ok_payload

            return JSONResponse(api_ok_payload(data.catalogue()))
        except Exception:  # noqa: BLE001 — keep filesystem details private
            from oneirodex.utils.api_contract import api_error_payload

            payload, status = api_error_payload(
                'Could not retrieve the theme font catalogue', code='internal',
            )
            return JSONResponse(payload, status_code=status)

    routes.add(
        '/api/theme/fonts', ['GET'], theme_fonts_catalogue,
        read_scope=None, no_store=False, errors='propagate',
        signed_out=lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    )
    return routes.router



def mount_theme_fonts_read_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_theme_fonts_read_router(flask_app, **kwargs))
    return app
