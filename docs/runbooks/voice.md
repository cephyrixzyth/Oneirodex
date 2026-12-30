# Voice and screen sharing

> **Doc status:** Active

Members talk and share screens from browser to browser. There is no media server to run, and no ports to open besides the web app's own. What members see is in [social-and-voice.md](../user/social-and-voice.md).

## What it needs

| | |
|---|---|
| Turned on | `ENABLE_VOICE=true` (the default) |
| HTTPS | Browsers give out the microphone and the screen only on an HTTPS address (or `localhost`). Use your reverse proxy, or `ONEIRODEX_HTTPS=true` |
| Members outside the home network | A STUN server, and for strict networks a TURN server, in `WEBRTC_ICE_SERVERS` |

```bash
# .env, then: docker compose up -d
WEBRTC_ICE_SERVERS=stun:stun.example.org:3478,turn:turn.example.org:3478|name|password
```

At home nothing is needed for that last row. A STUN server only tells a browser its own outside address. A TURN server passes on the encrypted sound and picture when two networks do not let browsers reach each other. The same setting serves **Play together from a link**.

## Limits

- 8 people in a room, one device per member.
- Each person sends to every other person, so sharing a screen with seven others needs seven times the upload of one.

## Coming from LiveKit

Versions up to 1.10 used a separate LiveKit container. It is no longer used:

1. Remove the container: `docker rm -f oneirodex-livekit`.
2. Remove `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and the port settings from `.env`, and close ports 7880, 7881 and 7882 if you opened them.
3. `ENABLE_LIVEKIT` still works as an older name of `ENABLE_VOICE`. If your `.env` has `ENABLE_LIVEKIT=false`, replace it with `ENABLE_VOICE=true` to turn voice on.

## When it does not work

| Symptom | Cause |
|---|---|
| “Voice is turned off on this server” | `ENABLE_VOICE=false` or the older `ENABLE_LIVEKIT=false` |
| “Browsers only allow the microphone … on an HTTPS address” | The library is open on plain `http://` |
| Somebody stays on “connecting…” | They are on another network: set `WEBRTC_ICE_SERVERS`. A browser that blocks WebRTC has the same effect |
| “This voice room is not open to you” | No access to that space or game, or a child account at the household lobby |
