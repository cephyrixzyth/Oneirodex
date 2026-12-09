"""Unmatched rows keep the closest catalog candidates the scan rejected."""
from uuid import uuid4

from oneirodex.models import Library, ScanJob, UnmatchedFolder
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.match_proposal import (
    build_match_proposal,
    hint_fields_from_proposal,
    remember_proposal_hint,
    take_pending_hint,
)


def _proposal():
    return build_match_proposal(
        'Lantern Route',
        [
            {'id': 11, 'name': 'Lantern Route Deluxe', 'match_score': 0.62},
            {'id': 12, 'name': 'Lantern', 'match_score': 0.41},
            {'id': 13, 'name': 'Route 66', 'match_score': 0.2},
            {'id': 14, 'name': 'Night Route', 'match_score': 0.1},
        ],
    )


def test_hint_fields_keep_the_top_three_catalog_candidates():
    hint = hint_fields_from_proposal(_proposal())
    names = [hit['name'] for hit in hint['match_candidates']]
    assert len(names) == 3
    assert {'Lantern Route Deluxe', 'Lantern'} <= set(names)
    assert all({'name', 'igdb_id', 'score'} <= set(hit) for hit in hint['match_candidates'])


def test_pending_hint_is_taken_once():
    path = f'/pending/{uuid4().hex}'
    remember_proposal_hint(path, _proposal())
    assert take_pending_hint(path)['match_candidates']
    assert take_pending_hint(path) is None


def test_log_unmatched_records_candidates_without_a_sidecar(db_session):
    """A read-only folder cannot hold the proposal sidecar; the row still shows the candidates."""
    from oneirodex.utils.scanning import log_unmatched_folder

    library = Library(name='Candidates lib', platform=LibraryPlatform.PCWIN)
    db_session.add(library)
    db_session.commit()
    job = ScanJob(scan_folder='/x', library_uuid=library.uuid, status='Running',
                  setting_remove=False, setting_filefolder=False, is_enabled=True)
    db_session.add(job)
    db_session.commit()
    path = f'/read-only/{uuid4().hex}/Lantern Route'

    remember_proposal_hint(path, _proposal())
    log_unmatched_folder(job.id, path, 'Unmatched', library.uuid)

    row = db_session.query(UnmatchedFolder).filter_by(folder_path=path).one()
    assert row.match_candidates[0]['name'] in {'Lantern Route Deluxe', 'Lantern'}
    assert len(row.match_candidates) == 3
