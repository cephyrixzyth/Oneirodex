"""Login rate-limit unit tests (no DB)."""

import os

from oneirodex.utils import login_rate_limit as lrl


_ENV = {
    'ENABLE_LOGIN_RATE_LIMIT': 'true',
    'LOGIN_RATE_LIMIT_ATTEMPTS': '3',
    'LOGIN_RATE_LIMIT_WINDOW_SECONDS': '60',
}

_saved: dict[str, str | None] = {}


def setup_function():
    # Saved and restored rather than just set. These are process-wide, and the
    # teardown reset only the limiter's own state — so every file that ran after
    # this one did so with login rate limiting switched on and a 3-attempt
    # window, which is not what any of them meant to test.
    lrl.reset_for_tests()
    for key, value in _ENV.items():
        _saved[key] = os.environ.get(key)
        os.environ[key] = value


def teardown_function():
    lrl.reset_for_tests()
    for key, previous in _saved.items():
        if previous is None:
            os.environ.pop(key, None)
        else:
            os.environ[key] = previous
    _saved.clear()


def test_not_limited_until_threshold():
    key = lrl.login_rate_key('1.2.3.4', 'alice')
    assert lrl.is_rate_limited(key) is False
    lrl.record_failure(key)
    lrl.record_failure(key)
    assert lrl.is_rate_limited(key) is False
    lrl.record_failure(key)
    assert lrl.is_rate_limited(key) is True


def test_clear_failures_unlocks():
    key = lrl.login_rate_key('1.2.3.4', 'bob')
    for _ in range(5):
        lrl.record_failure(key)
    assert lrl.is_rate_limited(key) is True
    lrl.clear_failures(key)
    assert lrl.is_rate_limited(key) is False


def test_window_expiry(monkeypatch):
    key = lrl.login_rate_key('9.9.9.9', 'carol')
    now = 1000.0
    lrl.record_failure(key, now=now)
    lrl.record_failure(key, now=now + 1)
    lrl.record_failure(key, now=now + 2)
    assert lrl.is_rate_limited(key, now=now + 3) is True
    # After window (60s) all hits expire
    assert lrl.is_rate_limited(key, now=now + 70) is False


def test_disabled_never_limits(monkeypatch):
    monkeypatch.setenv('ENABLE_LOGIN_RATE_LIMIT', 'false')
    key = lrl.login_rate_key('5.5.5.5', 'dave')
    for _ in range(20):
        lrl.record_failure(key)
    assert lrl.is_rate_limited(key) is False


def test_distinct_limit_checks_do_not_allocate_buckets():
    for index in range(100_000):
        assert lrl.is_rate_limited(f'probe:{index}') is False
    assert lrl._hits == {}


def test_distinct_failures_are_bounded_and_evict_oldest_key():
    for index in range(60_000):
        lrl.record_failure(f'failure:{index}', now=1000.0)
    assert len(lrl._hits) <= lrl._MAX_KEYS
    assert 'failure:0' not in lrl._hits
    assert 'failure:59999' in lrl._hits


def test_password_reset_email_key_is_normalized_and_non_reversible():
    first = lrl.password_reset_email_key('Member@Example.com', 'test-secret')
    same_address = lrl.password_reset_email_key(' member@example.COM ', 'test-secret')

    assert first == same_address
    assert 'member@example.com' not in first
    assert first != lrl.password_reset_email_key('member@example.com', 'other-secret')


def test_attempts_left_counts_down_and_retry_after_reports_the_wait():
    key = lrl.login_rate_key('5.5.5.5', 'dana')
    assert lrl.attempts_left(key, now=100.0) == 3
    assert lrl.retry_after_seconds(key, now=100.0) == 0
    lrl.record_failure(key, now=100.0)
    lrl.record_failure(key, now=110.0)
    assert lrl.attempts_left(key, now=111.0) == 1
    lrl.record_failure(key, now=120.0)
    assert lrl.attempts_left(key, now=121.0) == 0
    # Oldest failure (t=100) leaves the 60 s window at t=160.
    assert lrl.retry_after_seconds(key, now=121.0) == 39
    assert lrl.retry_after_seconds(key, now=161.0) == 0
    assert lrl.attempts_left(key, now=161.0) == 1


def test_helpers_are_quiet_when_limiting_is_off(monkeypatch):
    monkeypatch.setenv('ENABLE_LOGIN_RATE_LIMIT', 'false')
    key = lrl.login_rate_key('6.6.6.6', 'erin')
    assert lrl.attempts_left(key) is None
    assert lrl.retry_after_seconds(key) == 0


def test_describe_wait_wording():
    assert lrl.describe_wait(1) == '1 second'
    assert lrl.describe_wait(39.2) == '40 seconds'
    assert lrl.describe_wait(60) == '1 minute'
    assert lrl.describe_wait(61) == '2 minutes'
    assert lrl.describe_wait(300) == '5 minutes'
    assert lrl.lockout_seconds() == 60


def test_account_keys_are_per_user_and_guard_scale_raises_the_limit():
    alice, bob = lrl.account_rate_key('Alice'), lrl.account_rate_key('bob')
    assert alice == lrl.account_rate_key(' alice ')
    for _ in range(3):
        lrl.record_failure(alice)
    assert lrl.is_rate_limited(alice) is True
    assert lrl.is_rate_limited(bob) is False

    address = lrl.login_rate_key('7.7.7.7', None)
    for _ in range(3 * lrl.ADDRESS_GUARD_SCALE - 1):
        lrl.record_failure(address, scale=lrl.ADDRESS_GUARD_SCALE)
    assert lrl.is_rate_limited(address) is True  # unscaled view would pause
    assert lrl.is_rate_limited(address, scale=lrl.ADDRESS_GUARD_SCALE) is False
    lrl.record_failure(address, scale=lrl.ADDRESS_GUARD_SCALE)
    assert lrl.is_rate_limited(address, scale=lrl.ADDRESS_GUARD_SCALE) is True
