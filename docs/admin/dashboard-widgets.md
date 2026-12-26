# Dashboard widgets (Homepage and others)

> **Doc status:** Active

`GET /api/widget` returns a small JSON summary for a homelab dashboard tile. It needs an API token, so make one first: Account → Tokens → new token with the **Dashboard widget** preset (read-only, `read:library`). The numbers follow what that token's member can see; an admin's token also gets household totals.

```json
{
  "version": "1.7.6",
  "games": 2140,
  "libraries": 12,
  "systems": 9,
  "playing_now": 1,
  "playing_now_names": ["sam: Chrono Trigger"],
  "my_hours_this_week": 6.5,
  "pending_requests": 2,
  "scan_running": false,
  "scans_queued": 0,
  "members": 4,
  "household_hours_this_week": 18.2
}
```

`members` and `household_hours_this_week` are only there for an admin's token. `pending_requests` counts the household's open requests for an admin and your own for anyone else.

## Homepage

Use the `customapi` widget. Point `url` at the address Homepage can reach (often the container name on a shared Docker network):

```yaml
- Oneirodex:
    href: https://games.example.lan
    icon: mdi-gamepad-variant
    widget:
      type: customapi
      url: http://oneirodex:5006/api/widget
      refreshInterval: 60000
      headers:
        Authorization: Bearer gt_xxxxxxxx_your-token
      mappings:
        - field: games
          label: Games
          format: number
        - field: playing_now
          label: Playing now
          format: number
        - field: household_hours_this_week
          label: Hours this week
          suffix: h
        - field: pending_requests
          label: Requests
          format: number
```

## Prometheus

`GET /api/metrics` gives the same numbers in the Prometheus text format, with the same token. Member names are left out.

```yaml
scrape_configs:
  - job_name: oneirodex
    metrics_path: /api/metrics
    authorization:
      credentials: <token>
    static_configs:
      - targets: ["oneirodex:5006"]
```

Every name starts with `oneirodex_`, such as `oneirodex_games`, `oneirodex_playing_now` and `oneirodex_scan_running`. `oneirodex_members` and `oneirodex_household_hours_7d` need an admin's token.

## Play time for other trackers

`GET /api/playtime/feed` lists the token owner's finished sessions, oldest first, so a tracker can copy them. Each has the game's name, platform, IGDB and Steam ids, start, end, seconds and note. Send `limit` (up to 500) and optionally `since` (an ISO 8601 time). Keep `next_cursor` and send it back as `cursor` next time to get only what ended after it. Play logged by hand for an earlier time sits before the cursor, so read again from `since` now and then to pick it up.

## Other dashboards

Anything that can send a header and read JSON works the same way (Dashy, Glance, Homarr's custom API tiles where available, Home Assistant's RESTful sensor): send `Authorization: Bearer <token>` and read the fields above. Revoke the token under Account → Tokens to cut a dashboard off.
