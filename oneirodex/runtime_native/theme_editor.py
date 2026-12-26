"""Admin API behind the theme editor: read the made themes, save one."""
from __future__ import annotations

import os

from fastapi import FastAPI

from .json_routes import ApiFailure, JsonRoutes, body_dict


class ThemeEditorData:
    def __init__(self, app):
        self.app = app

    def _paths(self) -> tuple[str, str]:
        from oneirodex.utils.library_paths import library_dir

        source = os.path.join(self.app.root_path, 'setup', 'default_theme')
        return os.path.join(library_dir(self.app.root_path), 'themes'), source

    def payload(self) -> dict:
        from oneirodex.utils.custom_themes import list_recipes, rooms

        return {'rooms': rooms(), 'made': list_recipes(self._paths()[0])}

    def save(self, body: dict) -> dict:
        from oneirodex.utils.asset_version import clear_asset_versions
        from oneirodex.utils.custom_themes import save_custom_theme

        replace = body.get('replace')
        themes, source = self._paths()
        folder = save_custom_theme(
            themes, source, body, replace=replace if isinstance(replace, str) else None,
        )
        clear_asset_versions()
        return {'folder': folder, **self.payload()}


def mount_theme_editor_routes(app: FastAPI, flask_app, *, data_access=None, **kwargs):
    data = data_access or ThemeEditorData(flask_app)
    routes = JsonRoutes(flask_app, defaults={'role': 'admin'}, **kwargs)

    def save(ctx):
        try:
            return data.save(body_dict(ctx))
        except ValueError as exc:
            raise ApiFailure(str(exc)) from exc

    routes.add('/api/admin/themes/editor', ['GET'], lambda ctx: data.payload())
    routes.add('/api/admin/themes/editor', ['POST'], save)
    return routes.mount(app)
