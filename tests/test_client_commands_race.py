"""A cancel and a claim for the same command run on separate connections."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from oneirodex.models import User
from oneirodex.utils import client_commands as cc


def test_owner_cancel_and_device_claim_have_one_winner(app, no_savepoint_db, tmp_path, monkeypatch):
    monkeypatch.setattr(cc, '_library_root', lambda: str(tmp_path))
    member = User(name='queuerace', email='queuerace@example.com', role='user',
                  user_id='queue-race-member', state=True)
    member.set_password('password123')
    no_savepoint_db.add(member)
    no_savepoint_db.commit()
    member_id = member.id
    command = cc.enqueue_client_command(member_id, 'race-fixture', 'install', target_device_id='device')
    ready = Barrier(2, timeout=5)

    def claim():
        with app.app_context():
            ready.wait()
            return cc.claim_pending_commands(member_id, device_id='device')

    def cancel():
        with app.app_context():
            ready.wait()
            return cc.cancel_queued_command(member_id, command['id'])

    with ThreadPoolExecutor(max_workers=2) as pool:
        claiming = pool.submit(claim)
        cancelling = pool.submit(cancel)
        claimed = claiming.result(timeout=10)
        result = cancelling.result(timeout=10)

    if claimed:
        assert [row['id'] for row in claimed] == [command['id']]
        assert result == 'in_flight'
    else:
        assert result == 'cancelled'
        assert cc.list_command_status(member_id) == []
