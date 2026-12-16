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

## Other dashboards

Anything that can send a header and read JSON works the same way (Dashy, Glance, Homarr's custom API tiles where available, Home Assistant's RESTful sensor): send `Authorization: Bearer <token>` and read the fields above. Revoke the token under Account → Tokens to cut a dashboard off.
