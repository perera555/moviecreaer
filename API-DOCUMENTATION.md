# CINEFORGE AI: API documentation

Base path: `/api/v1`. All responses are JSON unless noted, with `Cache-Control: no-store`.
Errors use the shape `{ "error": "message", "fields"?: { "field": "message" } }`.

**Authentication:** the session cookie (`cf_session`, HttpOnly, SameSite=Lax), set by signing in on the website.
There are no public API keys yet. Write endpoints reject cross-origin requests (`403`).

## Customer endpoints

### `POST /api/v1/assets`: upload one file

The raw file bytes are the request body (`Content-Type: application/octet-stream`). They are streamed to disk,
never fully buffered. Metadata goes in the query string.

| Query | Required | Notes |
|---|---|---|
| `kind` | yes | `IMAGE`, `LOGO`, `PRODUCT`, `PERSON`, `VIDEO`, `AUDIO` |
| `filename` | yes | Original name, for display only |
| `rightsConfirmed` | yes | Must be `1`: the uploader owns the file or is licensed to use it |
| `subjectName` | for `PERSON` | Name of the person shown |
| `likenessConsent` | for `PERSON` | Must be `1` |
| `projectId` | no | Attach to one of the caller's own projects |

The real type is detected from the file's content. SVG and HTML are refused. Size limits: images 20 MB,
video 200 MB, audio 50 MB. Rate limit: 60 uploads per hour per account.

`201` → `{ id, kind, mimeType, sizeBytes, originalName }`
· `400` invalid metadata · `401` not signed in · `403` cross-origin · `404` project not found · `413` too large · `415` wrong or unsupported type · `429` rate limited

### `GET /api/v1/assets?kind=&projectId=`

The caller's own files, newest first (max 500).

### `GET /api/v1/assets/{id}/file`

Streams the caller's own file. It is served with `X-Content-Type-Options: nosniff` and a sandbox CSP. Returns `404` for anyone else's file.

### `GET /api/v1/account/export`

Downloads the caller's personal data as JSON: account, profile, projects, files, consents, sessions and recent
audit entries. Password hashes, 2FA secrets and token hashes are never included.

## Admin endpoints (read-only)

These need a session with the right permission **and** an admin panel unlocked with the PIN in the last 12
hours. Anything else returns `404`, so the endpoints' existence is not revealed.

| Endpoint | Permission | Query |
|---|---|---|
| `GET /api/v1/admin/metrics` | `dashboard.view` | none |
| `GET /api/v1/admin/customers` | `customers.view` | `q`, `status=ACTIVE\|SUSPENDED`, `staff=true\|false`, `page` (25 per page) |
| `GET /api/v1/admin/audit-logs` | `audit.view` | `action` (prefix), `actor` (email contains), `from`/`to` (`YYYY-MM-DD`, UTC), `page` (50 per page) |

Metrics that depend on later phases (`revenue`, `activeSubscriptions`, `creditPurchases`, `generationJobs`,
`providerCosts`) are `null` until those features exist. They are never estimated.

Admin **changes** (suspend, roles, providers, keys, settings) go through Server Actions in the admin panel.
Each action re-checks the session, the PIN unlock and the exact permission, and writes an audit entry.
