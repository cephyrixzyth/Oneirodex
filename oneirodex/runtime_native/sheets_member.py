"""Copies and hours that a member keeps in a spreadsheet or another tracker."""
from __future__ import annotations

from .household_member import _call
from .json_routes import JsonContext, JsonRoutes, body_dict


def shelf_import(ctx: JsonContext):
    """``{"csv", "apply"}``: what would be added, or with ``apply`` the adding itself."""
    from oneirodex.utils import shelf_import as sheet

    body = body_dict(ctx)
    return _call(sheet.apply if body.get('apply') is True else sheet.preview, ctx.user, body.get('csv'))


def playtime_import(ctx: JsonContext):
    from oneirodex.utils import playtime_import as times

    if ctx.method == 'GET':
        return times.kept(ctx.user.id)
    if ctx.method == 'DELETE':
        return {'removed': times.remove(ctx.user)}
    body = body_dict(ctx)
    return _call(times.apply if body.get('apply') is True else times.preview,
                 ctx.user, body.get('csv'), body.get('unit') or None)


def register_sheet_routes(routes: JsonRoutes) -> None:
    from oneirodex.utils.sheets import MAX_SHEET_BYTES

    # JSON may write one character of the file as six.
    limit = MAX_SHEET_BYTES * 2
    routes.add('/api/me/shelf/import', ['POST'], shelf_import, max_body=limit)
    routes.add('/api/me/playtime/import', ['GET', 'POST', 'DELETE'], playtime_import, max_body=limit)
