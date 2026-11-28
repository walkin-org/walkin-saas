# SaaS API integration guide

The [OpenAPI 3.1.1 contract](05-openapi.json) describes the proposed Express API under `/api/v1`. It includes resource shapes, mutation inputs, all routes, typed filters, permissions and representative request and error examples. Keep static Express routes such as `/entitlements/effective` ahead of the corresponding `/{id}` registration. [OpenAPI 3.1 specification](https://spec.openapis.org/oas/v3.1.1.html).

The contract covers planned SaaS capabilities. Current persistence and deployment are documented in the [Aurora PostgreSQL design](../../docs/15_Unified_Database_Design.md) and [feature layers](../../docs/16_Feature_Database_Layers.md).

## HTTP conventions

- Success returns `{"data": ...}`. Lists add `page` with `limit`, `hasMore` and nullable `nextCursor`. Creation returns 201 and a relative `Location`. Accepted async password reset returns 202. Commands with no representation return 204.
- The SaaS browser sends the Secure, HttpOnly, host-only `__Host-walkin_session` cookie. Mutations require matching Origin and an `X-CSRF-Token` tied to the session, with same-origin JSON enforcement on public credential exchanges. `/auth/me` returns a CSRF token for page reloads. Cookie rotation changes both verifiers. Auth and media signing responses use `Cache-Control: no-store`.
- A tenant request sends `X-Organization-Id`. The backend binds the request to the authenticated identity, active tenant membership, capability, resource scope and any relevant assignment. Path parents and query filters can narrow this authorized set. Platform system operations and identity endpoints derive scope from the authenticated user and their explicit permissions.
- Dates use RFC 3339 UTC with milliseconds and `Z`. Report date-only ranges start at local midnight on `from` and end before local midnight on `to`. Lookup and non-report operational date-time filters use instant bounds. Use RFC 9562 UUID v4/v7 in lower case, JSON booleans and camel-case field names.
- List queries default to 25 rows and accept at most 100. The cursor is opaque, signed and carries the filter/sort fingerprint, tenant, principal and authorization generation. Order by the declared sort plus UUID tie-breaker or a stable group key for reports. A changed visibility generation or expired cursor requires restarting. Use `bbox=west,south,east,north` in WGS84 for shops, with a split longitude predicate when crossing the antimeridian.
- Validate known fields, string lengths, finite numeric values, enums and foreign references. In PATCH bodies omission preserves a field, explicit null clears nullable fields, and supplied arrays replace their collection. Compare embedded relationship IDs to path parents and authorized project scope.

## Conditional writes and problem details

A versioned resource response includes `ETag: "v3"` for version 3. Send `If-Match: "v3"` on guarded mutations. For shop details, project participation and attribute values the precondition belongs to the **canonical shop**. For a quality decision it belongs to the **review**, and approval separately checks the proposal's canonical base shop version. Before committing, the service checks both affected object versions and the caller's current grant.

Supply a UUID `Idempotency-Key` where required. The receipt namespace is tenant, authenticated actor, operation and key. Hash the normalized request, path and relevant preconditions. A committed request replays its terminal result while the receipt is valid and the actor still has access. A different input with the same key returns `409 idempotency_key_reused`. Transient failures leave the client free to retry. Objects such as invitation credentials, browser session secrets and signed URLs are excluded from stored replay bodies. For the initial contract, retain SaaS retry receipts for at least the documented client retry window. Configure that window before rollout and preserve stable entity UUIDs or natural keys when replay receipts expire.

| HTTP status | Use |
| --- | --- |
| 400 | Malformed JSON, UUID, cursor, query or conditional header |
| 401 | Missing, expired or revoked authentication |
| 403 | Authenticated request lacks action capability, fails a grant check or has invalid CSRF |
| 404 | Missing resource or resource outside authorized scope |
| 409 | Duplicate key, stale canonical base, invalid state transition or blocking review issues |
| 410 | Expired cursor or changed visibility requiring restart |
| 412 / 428 | ETag mismatch or missing required precondition |
| 415 / 422 | Wrong media type or invalid submitted values and relationships |
| 429 / 503 | Rate limit or temporary service failure. Retry using the indicated delay. |

Errors use `application/problem+json` with `type`, `title`, `status`, stable `code`, safe `detail`, server `requestId` and optional-position field issues expressed as JSON Pointer in `errors[].path`. Cross-tenant failures never echo foreign resource details.

```http
GET /api/v1/shops?limit=25&sort=-createdAt
X-Organization-Id: 9054738c-e68d-4eca-89ca-551bfcf4c308
```

```http
POST /api/v1/reviews/ef94d911-38d1-4b4e-a23b-b604d24d042a/approve
Content-Type: application/json
X-Organization-Id: 9054738c-e68d-4eca-89ca-551bfcf4c308
X-CSRF-Token: <session token>
If-Match: "v3"
Idempotency-Key: a63d8b23-253d-48f5-8b93-845fc8bdf85a

{"expectedShopVersion":5,"comment":"Verified location and signboard."}
```

## Dynamic collection and approval

- For form drafts, stable field and option UUIDs can be supplied by administrators or generated by the server and returned. Publishing validates unique keys and positions, choice types and their options, rule bounds, and visibility predicates against earlier fields in the version. Conditional fields are evaluated without scripts. Visibility expressions use version 1, `all` or `any`, and typed `answered`, `equals` or `includes` predicates. Hidden answers are rejected. Visible required answers and configured media requirements are checked before submission.
- A field answer uses a discriminator and a typed value. Select values contain exact option UUIDs, multi-select values contain a unique array of those UUIDs, and file/image values contain a same-tenant authorized media UUID. Validate per-type constraints rather than coercing strings into numbers or booleans. Project attributes follow the same type contract and include their exact definition version.
- A shop proposal uses `schemaVersion: 1`, an optional allowlisted core field and child-detail patch, and optional typed attribute deltas. Bind every delta to the submission project and published configuration. Removing a project attribute uses a null typed value with an explicit definition version. A stale shop base returns 409 and exposes only authorized state. Rebase via a new corrective attempt with an explicit updated base and preserve prior evidence.
- Reviews are queued when the attempt freezes. A reviewer claims or receives it before deciding. Approval requires an authorized assigned reviewer, no unresolved blockers, verified required media, valid references, the expected shop base and a collision-free plan. Reject and request-correction require a reason. Approval is all-or-nothing and produces one canonical revision. Reviewer comments and issue-management commands must authorize against the same review and serialize with terminal decisions.
- Restore of an ordinary archived shop revalidates references, visibility, state and conflicts against current data. A merged shop requires a dedicated administrative reversal and reconciliation plan. Duplicate merges require tenant-wide canonical authority and both shop versions. Report and client aliases resolve to the survivor for current records while evidence remains attached to its historical UUID.

## Storage and reports

Register expected file metadata, return a pending asset ID, request a signed single-part PUT and send the exact signed headers. Use the registered checksum and length to verify the stored object. Expired and failed transfer attempts can be replaced without replacing logical evidence IDs. Sign a download only after evaluating the current link scope and verification state. Use object keys prefixed by tenant, asset and an immutable file identity. [S3 presigned URLs and checksums](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html), [S3 conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html).

Report collections return typed group rows instead of raw SQL. Team and executive ranks use service-approved date windows and visible projects. Tenant totals require tenant reporting authority, while project-scoped callers may query permitted project totals and their progress. Import jobs validate a bounded CSV against a versioned header mapping, return row diagnostics, and require an explicit commit action. The worker records each committed row transactionally with its mapping and uses row receipts for restart.

