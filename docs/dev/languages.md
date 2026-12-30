# Languages

The sources hold plain American English. Do not add translation calls to a page: the web build finds the visible text and wraps it (`frontend/shared/i18n/transform.mjs`).

| What | Where |
| --- | --- |
| Languages and regional versions | `oneirodex/utils/locale_core.py`, `frontend/shared/src/LanguagePicker.tsx` |
| Translations, English text to translation | `oneirodex/locales/<language>/`: `member.json`, `admin.json`, and `shared.json` for text on both |
| Regional differences only | `oneirodex/locales/<language>-<REGION>.json` |
| Every English message, and the app that shows it | `oneirodex/locales/source.json` |
| Script that puts one language on a page | `/api/i18n.js` |

## After changing text

Run `python scripts/i18n.py` and commit `source.json`. It lists how many messages each language is missing. A message without a translation is shown in English, so nothing breaks while one is missing.

`{0}` stands for a value and `<0>...</0>` for an element such as a link or bold text. A translation must keep them all; the order may change.

## When the build cannot know

- Text the server sends: show it with `tServer(text)` from `@oneirodex/ui`, and make sure `scripts/i18n.py` lists it.
- A word that the code also compares, such as a stored status: keep the value English and use `tServer` where it is drawn.
- A single word on its own in a place the build does not recognize: wrap it in `t('Word')`.
- Never look something up by its visible text. Use an id.
- Give every `<option>` a `value`. Without one, the translated text becomes the value.

## Order of choice

A person's own choice comes first, then the language picked on the sign-in page (a cookie), then the server's default. The server default can also follow the browser.

## What stays English

The Onei story and show, loading trivia, emails, the desktop app, server error pages, and text from outside such as game descriptions.
