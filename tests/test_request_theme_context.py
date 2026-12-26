"""Member theme isolation without an app, database or filesystem fixture."""
import asyncio
from contextvars import Context
from types import SimpleNamespace
import unittest

from oneirodex.utils.request_theme import request_theme, set_request_theme_from_user


def member(theme):
    return SimpleNamespace(preferences=SimpleNamespace(theme=theme))


class RequestThemeContextTests(unittest.TestCase):
    def tearDown(self):
        set_request_theme_from_user(None)

    def test_member_theme_is_available_to_server_art(self):
        set_request_theme_from_user(member('mosslight'))
        self.assertEqual(request_theme(), 'mosslight')

    def test_signed_out_request_clears_previous_member_theme(self):
        set_request_theme_from_user(member('mosslight'))
        set_request_theme_from_user(None)
        self.assertIsNone(request_theme())

    def test_missing_or_failed_preferences_do_not_reuse_previous_theme(self):
        class MissingPreferences:
            @property
            def preferences(self):
                raise RuntimeError('unavailable preference row')
        for user in (SimpleNamespace(), MissingPreferences(), member('')):
            set_request_theme_from_user(member('mosslight'))
            set_request_theme_from_user(user)
            self.assertIsNone(request_theme())

    def test_concurrent_members_keep_separate_themes(self):
        async def read(theme):
            set_request_theme_from_user(member(theme))
            await asyncio.sleep(0)
            return request_theme()
        async def check():
            return await asyncio.gather(read('mosslight'), read('signal-room'), read('default'))
        set_request_theme_from_user(None)
        self.assertEqual(asyncio.run(check()), ['mosslight','signal-room','default'])
        self.assertIsNone(request_theme())


if __name__ == '__main__':
    unittest.main()


def test_device_theme_needs_the_right_member_and_an_installed_theme(tmp_path, monkeypatch):
    from oneirodex.utils import library_paths
    from oneirodex.utils.request_theme import theme_for_user

    (tmp_path / 'themes' / 'daybreak').mkdir(parents=True)
    monkeypatch.setattr(library_paths, 'library_dir', lambda *_a: str(tmp_path))

    def shown(cookie):
        user = SimpleNamespace(id=7, preferences=SimpleNamespace(theme='afterglow'))

        def run():
            set_request_theme_from_user(user, {'od_theme_now': cookie})
            assert request_theme() == theme_for_user(user)
            return request_theme()

        return Context().run(run)

    assert shown('7.daybreak') == 'daybreak'
    for ignored in ('8.daybreak', '7.missing', '7.../themes/daybreak', '7.', 'daybreak', ''):
        assert shown(ignored) == 'afterglow', ignored
