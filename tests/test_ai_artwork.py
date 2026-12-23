"""FEAT-D3 — generated cover art adapter.

The privacy assertions matter most: this is the first feature that sends
anything off-process, so what the prompt may contain is pinned by tests rather
than left to review.
"""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from oneirodex.utils.ai_artwork import (
    A1111Generator,
    ArtworkGenerationError,
    ComfyUIGenerator,
    build_prompt,
    generate_cover_bytes,
    get_generator,
)

# 1x1 PNG
PNG_B64 = (
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)


def _response_with_json(payload, *, status_code=200):
    import json

    body = json.dumps(payload).encode('utf-8')
    response = MagicMock(
        status_code=status_code,
        headers={'Content-Length': str(len(body))},
    )
    response.iter_content.return_value = [body]
    return response


class TestPrompt:
    def test_uses_catalogue_facts(self):
        prompt = build_prompt(name='Portal 2', platform='PC Windows', genres=['Puzzle'])
        assert 'Portal 2' in prompt
        assert 'PC Windows' in prompt
        assert 'Puzzle' in prompt

    def test_never_leaks_paths_or_identity(self):
        """The prompt is built from arguments only — a caller cannot smuggle
        a file path in by passing extra context, because there is nowhere to
        put it."""
        prompt = build_prompt(
            name='Portal 2',
            platform='PC Windows',
            genres=['Puzzle', 'Adventure'],
        )
        for leak in ('/mnt/', 'C:\\', 'Z:\\', 'user', 'library_uuid', '.exe'):
            assert leak.lower() not in prompt.lower()

    def test_caps_genres_so_the_prompt_stays_a_title_not_a_dossier(self):
        prompt = build_prompt(
            name='Game',
            genres=['A', 'B', 'C', 'D', 'E'],
        )
        assert 'D' not in prompt.split(',')[1:4]

    def test_requires_a_title(self):
        with pytest.raises(ValueError):
            build_prompt(name='')


class TestA1111Adapter:
    @patch('oneirodex.utils.ai_artwork.requests.post')
    def test_decodes_returned_image(self, mock_post):
        mock_post.return_value = _response_with_json({'images': [PNG_B64]})
        data = A1111Generator('http://sd:7860').generate(
            'x', width=512, height=768, timeout=5,
        )
        assert data.startswith(b'\x89PNG')
        assert mock_post.call_args.kwargs['allow_redirects'] is False
        assert mock_post.call_args.kwargs['stream'] is True
        mock_post.return_value.close.assert_called_once()

    @patch('oneirodex.utils.ai_artwork.requests.post')
    def test_tolerates_a_data_url_prefix(self, mock_post):
        mock_post.return_value = _response_with_json(
            {'images': [f'data:image/png;base64,{PNG_B64}']},
        )
        data = A1111Generator('http://sd:7860').generate(
            'x', width=512, height=768, timeout=5,
        )
        assert data.startswith(b'\x89PNG')

    @patch('oneirodex.utils.ai_artwork.requests.post')
    def test_http_error_is_reported_not_swallowed(self, mock_post):
        mock_post.return_value = _response_with_json({}, status_code=500)
        with pytest.raises(ArtworkGenerationError, match='HTTP 500'):
            A1111Generator('http://sd:7860').generate('x', width=1, height=1, timeout=1)

    @patch('oneirodex.utils.ai_artwork.requests.post')
    def test_redirect_is_rejected_without_following(self, mock_post):
        mock_post.return_value = _response_with_json({}, status_code=302)
        with pytest.raises(ArtworkGenerationError, match='HTTP 302'):
            A1111Generator('http://sd:7860').generate('x', width=1, height=1, timeout=1)
        assert mock_post.call_args.kwargs['allow_redirects'] is False

    @patch('oneirodex.utils.ai_artwork.requests.post')
    def test_empty_image_list_is_an_error(self, mock_post):
        mock_post.return_value = _response_with_json({'images': []})
        with pytest.raises(ArtworkGenerationError, match='no image'):
            A1111Generator('http://sd:7860').generate('x', width=1, height=1, timeout=1)

    @patch('oneirodex.utils.ai_artwork.requests.post')
    def test_rejects_streamed_response_over_the_artwork_limit(self, mock_post, monkeypatch):
        import oneirodex.utils.ai_artwork as ai_artwork

        body = b'{"images":[]}'
        response = MagicMock(status_code=200, headers={})
        response.iter_content.return_value = [body[:4], body[4:]]
        mock_post.return_value = response
        monkeypatch.setattr(ai_artwork, 'MAX_OUTBOUND_IMAGE_BYTES', 8)

        with pytest.raises(ArtworkGenerationError, match='response is too large'):
            A1111Generator('http://sd:7860').generate('x', width=1, height=1, timeout=1)
        response.close.assert_called()

    @patch('oneirodex.utils.ai_artwork.requests.post')
    def test_unreachable_endpoint_is_an_error(self, mock_post):
        import requests as _requests

        mock_post.side_effect = _requests.RequestException(
            'refused https://user:password@sd.local:7860/generate?token=secret'
        )
        with pytest.raises(ArtworkGenerationError) as error:
            A1111Generator('http://sd:7860').generate('x', width=1, height=1, timeout=1)
        assert 'unreachable' in str(error.value)
        assert 'password' not in str(error.value)
        assert 'token=secret' not in str(error.value)


class TestComfyUI:
    def test_fails_honestly_rather_than_guessing_a_workflow(self):
        with pytest.raises(ArtworkGenerationError, match='workflow'):
            ComfyUIGenerator('http://comfy:8188').generate(
                'x', width=1, height=1, timeout=1,
            )


@pytest.mark.parametrize('failure_stage', ['mkdir', 'open', 'write'])
def test_generated_artwork_save_errors_do_not_expose_filesystem_path(
    failure_stage, monkeypatch, caplog,
):
    import builtins
    import os
    from types import SimpleNamespace

    import oneirodex.runtime_native.db_session as db_session
    import oneirodex.utils.ai_artwork as ai_artwork

    private_path = r'C:\private\oneirodex\covers'
    game = SimpleNamespace(name='Test Game', library=None, genres=[])
    query_result = SimpleNamespace(scalars=lambda: SimpleNamespace(first=lambda: game, all=lambda: []))
    monkeypatch.setattr(
        db_session, 'native_db',
        SimpleNamespace(session=SimpleNamespace(execute=lambda _query: query_result)),
    )
    monkeypatch.setattr(ai_artwork, 'generate_cover_bytes', lambda **_kwargs: b'image')
    monkeypatch.setattr(ai_artwork, 'artwork_engine', lambda _config: 'a1111')

    def fail_with_path(*_args, **_kwargs):
        raise OSError(13, 'Permission denied', private_path)

    if failure_stage == 'mkdir':
        monkeypatch.setattr(os, 'makedirs', fail_with_path)
    else:
        monkeypatch.setattr(os, 'makedirs', lambda *_args, **_kwargs: None)
        if failure_stage == 'open':
            monkeypatch.setattr(builtins, 'open', fail_with_path)
        else:
            class FailingFile:
                def __enter__(self):
                    return self

                def __exit__(self, *_args):
                    return False

                def write(self, _data):
                    fail_with_path()

            monkeypatch.setattr(builtins, 'open', lambda *_args, **_kwargs: FailingFile())

    with pytest.raises(ArtworkGenerationError, match='Could not save generated artwork') as error:
        ai_artwork.generate_and_store_cover(
            'game-1', config={'IMAGE_SAVE_PATH': private_path},
        )

    assert private_path not in str(error.value)
    assert isinstance(error.value.__cause__, OSError)
    assert private_path not in caplog.text
    assert 'PermissionError' in caplog.text


def test_generated_artwork_save_still_persists_when_filesystem_is_available(
    tmp_path, monkeypatch,
):
    from types import SimpleNamespace

    import oneirodex.runtime_native.db_session as db_session
    import oneirodex.utils.ai_artwork as ai_artwork

    game = SimpleNamespace(name='Test Game', library=None, genres=[])
    query_result = SimpleNamespace(
        scalars=lambda: SimpleNamespace(
            first=lambda: game,
            all=lambda: [],
        ),
    )

    class FakeSession:
        committed = False
        added = None

        def execute(self, _query):
            return query_result

        def add(self, image):
            image.id = 42
            self.added = image

        def delete(self, _image):
            raise AssertionError('No previous generated image should be deleted')

        def flush(self):
            pass

        def commit(self):
            self.committed = True

    session = FakeSession()
    monkeypatch.setattr(db_session, 'native_db', SimpleNamespace(session=session))
    monkeypatch.setattr(ai_artwork, 'generate_cover_bytes', lambda **_kwargs: b'image')
    monkeypatch.setattr(ai_artwork, 'artwork_engine', lambda _config: 'a1111')

    result = ai_artwork.generate_and_store_cover(
        'game-1', config={'IMAGE_SAVE_PATH': str(tmp_path)},
    )

    saved = tmp_path / result['filename']
    assert saved.read_bytes() == b'image'
    assert result['url'] == f"/static/library/images/{result['filename']}"
    assert result['image_id'] == 42
    assert session.added.is_generated is True
    assert session.committed is True


class TestGating:
    def test_disabled_by_default(self, app):
        with app.app_context():
            app.config['ENABLE_AI_ARTWORK'] = False
            with pytest.raises(ArtworkGenerationError, match='disabled'):
                generate_cover_bytes(name='Portal 2')

    def test_enabled_but_unconfigured_is_a_clear_error(self, app):
        with app.app_context():
            app.config['ENABLE_AI_ARTWORK'] = True
            app.config['AI_ARTWORK_URL'] = ''
            with pytest.raises(ArtworkGenerationError, match='not configured'):
                generate_cover_bytes(name='Portal 2')

    def test_unknown_engine_is_rejected(self, app):
        with app.app_context():
            app.config['ENABLE_AI_ARTWORK'] = True
            app.config['AI_ARTWORK_URL'] = 'http://sd:7860'
            app.config['AI_ARTWORK_ENGINE'] = 'dall-e'
            with pytest.raises(ArtworkGenerationError, match='Unknown'):
                get_generator()

    def test_a1111_aliases_all_resolve(self, app):
        with app.app_context():
            app.config['AI_ARTWORK_URL'] = 'http://sd:7860'
            for alias in ('a1111', 'automatic1111', 'sdnext', 'forge'):
                app.config['AI_ARTWORK_ENGINE'] = alias
                assert isinstance(get_generator(), A1111Generator)
