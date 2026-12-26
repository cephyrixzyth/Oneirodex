"""FastAPI admin read for scan queue/job status."""
from __future__ import annotations

from fastapi import FastAPI
from starlette.responses import JSONResponse

from .json_routes import JsonRoutes, refuse_json
from .query_compat import first_query_value
from .route_plumbing import json_error as _error


class ScanJobReadData:
    def path_info(self, raw):
        import os

        try:
            exists = os.path.exists(raw)
        except OSError:
            exists = False
        return {
            'path': raw,
            'exists': exists,
            'is_dir': os.path.isdir(raw) if exists else False,
            'basename': os.path.basename(raw.rstrip('\\/')) if raw else None,
            'open_via': 'desktop',
            'note': 'Server returns path string only; Desktop companion opens host explorer.',
        }

    def drain_if_idle(self, app, *, database_scope=None):
        from oneirodex.utils.scan_queue import maybe_drain_scan_queue

        maybe_drain_scan_queue(app, database_scope=database_scope)

    def list_jobs(self, filters):
        from sqlalchemy import or_, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Library, ScanJob

        query = (
            select(ScanJob)
            .outerjoin(Library, ScanJob.library_uuid == Library.uuid)
            .order_by(ScanJob.last_run.desc().nullslast())
        )
        if filters['statuses']:
            query = query.where(ScanJob.status.in_(filters['statuses']))
        if filters['library_uuid']:
            query = query.where(ScanJob.library_uuid == filters['library_uuid'])
        if filters['q']:
            pattern = f"%{filters['q']}%"
            query = query.where(or_(
                ScanJob.scan_folder.ilike(pattern), Library.name.ilike(pattern),
            ))
        return db.session.execute(query).scalars().unique().all()

    def failure_reasons(self, job_ids):
        """Unmatched folders per job and reason: {job_id: [{reason, label, count}]}."""
        from sqlalchemy import func, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import UnmatchedFolder
        from oneirodex.utils.scan_job_timing import unmatched_reason_label

        if not job_ids:
            return {}
        rows = db.session.execute(
            select(UnmatchedFolder.scan_job_id, UnmatchedFolder.match_reason, func.count())
            .where(UnmatchedFolder.scan_job_id.in_(job_ids))
            .group_by(UnmatchedFolder.scan_job_id, UnmatchedFolder.match_reason)
        ).all()
        out = {}
        for job_id, reason, count in rows:
            out.setdefault(job_id, []).append({
                'reason': reason or 'no_confident_match',
                'label': unmatched_reason_label(reason),
                'count': int(count),
            })
        for items in out.values():
            items.sort(key=lambda item: -item['count'])
        return out

    def queue_position(self, job_id):
        from oneirodex.utils.scan_queue import queue_position

        return queue_position(job_id)


def create_scan_job_reads_router(flask_app, *, database_scope=None, data_access=None, **wiring):
    from .acquire_status import _login_redirect

    data = data_access or ScanJobReadData()
    routes = JsonRoutes(flask_app, database_scope=database_scope, **wiring, defaults={
        'role': 'admin', 'no_store': False, 'errors': 'propagate',
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
        'below_role': refuse_json('Admin required'),
        'missing_scope': refuse_json('Admin required'),
    })

    def scan_jobs_status(ctx):
        try:
            try:
                data.drain_if_idle(flask_app, database_scope=database_scope)
            except Exception:  # best-effort safety drain, matching legacy poll
                pass
            from oneirodex.utils.scan_job_timing import (
                compute_scan_job_timing, current_item, parse_scan_job_status_filter,
            )

            query = ctx.request.query_params
            filters = {
                'statuses': parse_scan_job_status_filter(
                    first_query_value(query, 'status'),
                ),
                'library_uuid': (first_query_value(query, 'library_uuid') or '').strip(),
                'q': (
                    first_query_value(query, 'q')
                    or first_query_value(query, 'name')
                    or ''
                ).strip(),
            }
            rows = []
            jobs = data.list_jobs(filters)
            reason_reader = getattr(data, 'failure_reasons', None)
            reasons = reason_reader([job.id for job in jobs]) if reason_reader else {}
            for job in jobs:
                timing = compute_scan_job_timing(job)
                processed = timing['folders_processed']
                total = job.total_folders or 0
                row = {
                    'id': job.id,
                    'library_name': job.library.name if job.library else 'No Library Assigned',
                    'library_uuid': job.library_uuid,
                    'folders': job.folders,
                    'status': job.status,
                    'total_folders': total,
                    'folders_success': job.folders_success or 0,
                    'folders_failed': job.folders_failed or 0,
                    'folders_processed': processed,
                    'removed_count': job.removed_count or 0,
                    'scan_folder': job.scan_folder,
                    'setting_remove': bool(job.setting_remove),
                    'setting_filefolder': bool(job.setting_filefolder),
                    'setting_download_missing_images': bool(job.setting_download_missing_images),
                    # getattr: lightweight job rows (tests, older readers)
                    # may not carry the newer per-scan options.
                    'setting_force_updates_extras': bool(getattr(job, 'setting_force_updates_extras', False)),
                    'setting_fetch_hltb': bool(getattr(job, 'setting_fetch_hltb', False)),
                    'setting_force_hltb_refetch': bool(getattr(job, 'setting_force_hltb_refetch', False)),
                    'setting_recheck_matches': getattr(job, 'setting_recheck_matches', None) is not False,
                    'setting_retry_unmatched': getattr(job, 'setting_retry_unmatched', None) is not False,
                    'setting_propose_only': getattr(job, 'setting_propose_only', None) is True,
                    'current_processing': current_item(job),
                    'error_message': job.error_message or '',
                    'last_run': job.last_run.strftime('%Y-%m-%d %H:%M:%S') if job.last_run else 'Not Available',
                    'last_update': job.last_progress_update.isoformat() if job.last_progress_update else None,
                    'next_run': job.next_run.strftime('%Y-%m-%d %H:%M:%S') if job.next_run else 'Not Scheduled',
                    'progress_percentage': round(processed / total * 100, 1) if total > 0 else 0,
                    'failure_reasons': reasons.get(job.id, []),
                    **timing,
                }
                if job.status == 'Queued':
                    row['queue_position'] = data.queue_position(job.id)
                rows.append(row)
            return JSONResponse(rows)
        except Exception:  # noqa: BLE001 — status polling must not leak ORM errors
            import logging

            logging.getLogger(__name__).exception('Scan job status read failed')
            from oneirodex.utils.api_contract import api_error_payload

            body, status = api_error_payload('Scan status is unavailable', code='internal')
            return JSONResponse(body, status_code=status)

    def open_path_info(ctx):
        query = ctx.request.query_params
        raw = (
            first_query_value(query, 'path') or first_query_value(query, 'full_disk_path') or ''
        ).strip()
        if not raw:
            return _error('path required', 'bad_request')
        if len(raw) > 2048:
            return _error('path too long', 'bad_request')
        from oneirodex.utils.client_commands import validate_open_path_target

        try:
            raw = validate_open_path_target(raw)
        except ValueError:
            return _error('path is outside configured library roots', 'forbidden')
        return JSONResponse(data.path_info(raw))

    routes.add('/api/scan_jobs_status', ['GET'], scan_jobs_status)
    routes.add('/api/path/open', ['GET'], open_path_info)
    return routes.router


def mount_scan_job_reads_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_scan_job_reads_router(flask_app, **kwargs))
    return app
