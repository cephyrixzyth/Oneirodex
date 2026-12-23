"""Regression tests for account and outbound-policy fixes."""
from __future__ import annotations

import pytest

from oneirodex.runtime_native.runtime_context import runtime_config_scope
from oneirodex.utils import login_rate_limit as lrl
from oneirodex.utils import security, setup_code, user_deletion


def test_private_lan_urls_default_on_without_config(monkeypatch):
    monkeypatch.delenv('ALLOW_PRIVATE_LAN_URLS', raising=False)
    assert security.allow_private_lan_urls_enabled() is True
    monkeypatch.setenv('ALLOW_PRIVATE_LAN_URLS', 'false')
    assert security.allow_private_lan_urls_enabled() is False


@pytest.mark.parametrize('value,expected', [(True, True), (False, False), ('false', False), ('on', True)])
def test_private_lan_urls_follow_the_running_config(monkeypatch, value, expected):
    monkeypatch.setenv('ALLOW_PRIVATE_LAN_URLS', 'false' if expected else 'true')
    with runtime_config_scope({'ALLOW_PRIVATE_LAN_URLS': value}):
        assert security.allow_private_lan_urls_enabled() is expected


def test_lan_connector_url_allowed_by_default_but_never_cloud_metadata(monkeypatch):
    monkeypatch.delenv('ALLOW_PRIVATE_LAN_URLS', raising=False)
    with runtime_config_scope({'ALLOW_PRIVATE_LAN_URLS': True}):
        assert security.validate_connector_http_url('http://192.168.1.20:9696')[0] is True
        assert security.validate_connector_http_url('http://169.254.169.254/latest')[0] is False
        assert security.validate_user_outbound_http_url('http://192.168.1.20:9696')[0] is False


def test_identifier_replacement_respects_word_boundaries():
    replace = user_deletion._replace_identifiers
    assert replace('Custom scan started by tom', ['tom']) == 'Custom scan started by [deleted account]'
    assert replace('Tom, TOM and tomcat', ['tom']) == '[deleted account], [deleted account] and tomcat'
    assert replace('mail to a@b.co sent', ['a@b.co']) == 'mail to [deleted account] sent'


def test_setup_code_check_tolerates_non_ascii(monkeypatch):
    monkeypatch.setattr(setup_code, 'ensure_code', lambda: 'ABCD1234')
    assert setup_code.check('ÀBCD1234') is False
    assert setup_code.check('abcd-1234') is True


def test_rate_keys_bucket_ipv6_by_64_and_keep_ipv4_exact():
    assert lrl.auth_endpoint_key('pairing_start', '2001:db8:1:2::1') == lrl.auth_endpoint_key(
        'pairing_start', '2001:db8:1:2:ffff::9')
    assert lrl.auth_endpoint_key('pairing_start', '2001:db8:1:3::1') != lrl.auth_endpoint_key(
        'pairing_start', '2001:db8:1:2::1')
    assert lrl.auth_endpoint_key('x', '10.0.0.1') == 'x:10.0.0.1'
    assert lrl.login_rate_key('::ffff:10.0.0.1', 'a') == lrl.login_rate_key('10.0.0.1', 'a')


def test_wrong_guesses_elsewhere_do_not_lock_the_owner_out(monkeypatch):
    monkeypatch.setenv('ENABLE_LOGIN_RATE_LIMIT', 'true')
    lrl.reset_for_tests()
    try:
        limit = lrl._defaults()[0]
        stranger = lrl.login_rate_key('203.0.113.9', 'alice')
        owner = lrl.login_rate_key('192.168.1.5', 'alice')
        account = lrl.account_rate_key('alice')
        for _ in range(limit):
            lrl.record_failure(stranger)
            lrl.record_failure(account, scale=lrl.ACCOUNT_GUARD_SCALE)
        assert lrl.is_rate_limited(stranger) is True
        assert lrl.is_rate_limited(owner) is False
        assert lrl.is_rate_limited(account, scale=lrl.ACCOUNT_GUARD_SCALE) is False
    finally:
        lrl.reset_for_tests()
