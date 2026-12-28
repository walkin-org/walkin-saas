# Walkin Photographer Studio

A Node.js 24 and Express backend with React dashboards for superadmins and data collectors. The React client lives in `client/` and calls the same JSON API available to other clients. One server serves both dashboards and owns authentication, authorization, validation, storage and invitation delivery.

## Road surveys

Follow the [private road strip walkthrough and deployment runbook](docs/18_Road_Strip_Pilot.md) for the offline collector, reviewer, worker and member road view. Start the private pilot with `npm run dev:pilot` on port 3100. Run `npm run test:strip` for the isolated browser test. The local server runs verification inline. Shared deployments opt in with `STRIP_WORKER` after applying migrations 007–014. For signed CloudFront delivery and SQS processing, see the [AWS cache and worker deployment](docs/19_AWS_Strip_Cache.md).

Each approved road photo produces five masked WebP sizes. The [adaptive loading guide](docs/19_AWS_Strip_Cache.md#adaptive-image-delivery) covers image selection, mobile data use and the browser transfer test.

## Run locally

To run without connecting to a PostgreSQL server:

1. Run `npm ci` (include development dependencies, which provide PGlite).
2. Copy `.env.example` to `.env` if you do not already have one. Set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of at least 12 characters for your local administrator.
3. Run `npm run dev:local` and open http://127.0.0.1:3000.

This mode uses embedded PostgreSQL (PGlite), ignores `DATABASE_URL`, and applies migrations automatically. Data persists across restarts in the git-ignored `data/local-postgres/` directory; override it with `LOCAL_DATABASE_DIR`. Run only one app process against that directory at a time. Stop the server before running another command against the same local database. Local mode is refused when `NODE_ENV=production`.

Local mode also creates a test collector: **collector@example.test** / **CollectorTest123!**. Sign in at the same root URL to open the collector dashboard; SMTP is not needed. This fixture is only created for the embedded local database outside production. Existing accounts and changed passwords are preserved on restart.

For commands such as `npm run seed:market`, set `DATABASE_MODE=local` in `.env` to use the same embedded database. Otherwise, commands use `DATABASE_URL`. To connect to a separate PostgreSQL server, leave `DATABASE_MODE` unset, set `DATABASE_URL` in `.env`, and run `npm run dev` (or `npm start`). The application binds to loopback by default.

### AWS development setup

The Mumbai development environment uses the existing `walkin-aurora` writer, database `walkin_saas_dev` and PostgreSQL login `walkin_saas_dev_app`. The private ECR repository and ECS cluster are both named `walkin-saas-dev`. The cluster alone does not serve HTTP traffic.

Leave `DATABASE_MODE` unset so the application uses Aurora. To run locally with the AWS CLI session, use the following PowerShell commands to find the writer and configure the current shell. If the ignored `.env` already contains these settings, just run `npm start`.

```powershell
$writer = aws rds describe-db-clusters --region ap-south-1 --db-cluster-identifier walkin-aurora --query "DBClusters[0].Endpoint" --output text
if ($LASTEXITCODE -ne 0 -or !$writer) { throw "Cannot find the Aurora writer" }
$env:DATABASE_URL = "postgresql://walkin_saas_dev_app@${writer}:5432/walkin_saas_dev?sslmode=verify-full"
$env:DATABASE_IAM_AUTH = 'true'
$env:DB_AUTO_MIGRATE = 'false'
npm start
```

The SDK signs each new connection using the active AWS credentials. The Aurora internet access gateway uses a publicly trusted certificate. Keep TLS verification enabled. The first connection after auto-pause can take over a minute. Check `http://127.0.0.1:3000/api/health` for readiness. Stop the server when idle because its scheduled cleanup queries can wake Aurora.

Use a schema owner for `npm run db:migrate` and grant the runtime role access to new tables as needed. [The one-time role setup](database/aurora-dev-role.sql) is for a fresh, migrated development database. It has already run in Mumbai. Keep `WALKIN_TEST_DATABASE_URL` pointed at a disposable **local** PostgreSQL instance.

Build with `docker build --platform linux/amd64 -t walkin-saas-dev:local .`. The image runs as a non-root user on port 3000 and expects a production HTTPS `APP_URL`. When deploying an ECS service, grant the task role `rds-db:connect` only on `arn:aws:rds-db:ap-south-1:ACCOUNT_ID:dbuser:CLUSTER_RESOURCE_ID/walkin_saas_dev_app`. Use a separate execution role for ECR pulls, logs and secret injection. Configure the HTTPS origin, trusted proxy, initial admin and SMTP before public access. Keep bootstrap and SMTP credentials in Secrets Manager and remove the bootstrap password after first use.

### Storefront photo bucket

Set `STOREFRONT_PHOTO_BUCKET` (and `AWS_REGION=ap-south-1`) to store storefront photos in a private S3 bucket instead of the database. Each photo is one object at `storefronts/<uuid>`; the row keeps only that key in `storefronts.photo_key`. Two smaller WebP copies sit next to it as `<key>-small` (up to 720 px wide) and `<key>-medium` (up to 1280 px). They are made on upload, or on first use for older photos; `npm run photos:resize` makes all missing copies at once. Photos are still served only through the authenticated `/api/storefronts/:id/photo` and `/api/mobile/storefronts/:id/photo` routes, so the bucket needs no public access, CORS or presigned URLs. Photos already stored in the database keep working and are not moved. With the variable unset, or in `DATABASE_MODE=local`, photos stay in the database.

The Mumbai development bucket is `walkin-saas-dev-images-350445709149-ap-south-1`. It blocks all public access, enforces bucket-owner ownership, encrypts with AES256, denies requests that are not over TLS, and keeps replaced or deleted photos as old versions for 30 days. To run locally against it, set `STOREFRONT_PHOTO_BUCKET` to that name and `AWS_REGION=ap-south-1`, with a signed-in AWS profile active (for example `$env:AWS_PROFILE = 'walkin-rds-dev'`).

Any other bucket must block all public access, use default encryption, and deny requests that are not over TLS. The application needs only these permissions (locally, your signed-in AWS profile is used). The `WalkinApiTask` role of the `walkin-api` ECS service already has them as the inline policy `StorefrontImages`; the service uses the bucket once its task definition sets `STOREFRONT_PHOTO_BUCKET` and `AWS_REGION` and runs an image that includes this storage code:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
    "Resource": "arn:aws:s3:::BUCKET_NAME/storefronts/*"
  }]
}
```

The `photo_key` column is added by `npm run db:migrate`; run it with the schema owner before starting a server that has `DB_AUTO_MIGRATE=false`. The same command adds the `storefront_names` and `storefront_search` indexes and the `pg_trgm` extension that search uses. Without them the server still works, only slower.

## Swagger API testing

Sign in as the administrator at http://127.0.0.1:3000, then open **http://127.0.0.1:3000/api/docs/**. The reference and `/api/openapi.json` require an administrator session by default; set `API_DOCS=public` for local development without signing in first, or `API_DOCS=off` to remove them. Swagger UI and its assets are served locally. The live OpenAPI document is at `/api/openapi.json` and contains the implemented endpoints, including the existing staff and mobile APIs. It is generated from the versioned route registrations; the separate `doc/unified/05-openapi.json` remains a future multi-tenant design.

1. Set `DATABASE_URL`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `.env`, then run `npm start`. Startup applies the tracked `walkin` migrations and the existing storefront migrations. Use `npm run db:migrate` separately when provisioning the unified schema.
2. Your dashboard sign-in already set the staff session cookie in this browser, so admin endpoints work in Swagger straight away. A consumer bearer token does not grant admin access.
3. Create a category and market with `/api/v1/admin/categories` and `/api/v1/admin/markets`. Set the market's `status` to `published`. Create a road referencing its `marketId`, a published shop referencing `roadId`, and a product referencing `shopId`.
4. Execute `POST /api/mobile/register`, confirm the emailed link when email delivery is configured, then `POST /api/mobile/login`. Copy `accessToken` into Swagger's **Authorize → consumerBearer** field (the token alone).
5. Test `/api/v1/markets`, `/api/v1/shops`, `/api/v1/products`, and the user endpoints below. Use the IDs returned by creation and list responses. Swagger supplies an empty JSON object for commands such as follow and share.

For Android, use the same consumer token on `/api/v1` requests. Emulator base URL: `http://10.0.2.2:3000`; physical devices need a reachable server address. Set `HOST=0.0.0.0` only when intentionally exposing the development server to a network you trust: without HTTPS, passwords and session tokens cross that network unencrypted. Production clients should use the deployed HTTPS origin. Swagger browser testing is same-origin and does not require CORS.

## Versioned Android and administration APIs

This implementation supports one installation with a global administrator and consumers. It does not implement the future organization/project multi-tenant SaaS contract.

| API group | Implemented routes under `/api/v1` |
| --- | --- |
| Admin catalog | CRUD `/admin/markets`, `/admin/categories`, `/admin/roads`, `/admin/shops`, `/admin/products`; `PUT /admin/shops/:id/categories`. Market/shop deletion archives; product deletion deactivates. Referenced categories and roads cannot be deleted. |
| Admin metadata | List, create and detail for `/admin/shop-images`, `/admin/rush-observations`, `/admin/market-scenes`. Observations and scene revisions are append-only through the API. |
| Admin access/review | `/admin/overview`, `/admin/users`, `PATCH /admin/users/:id/access` with `disabled`, `/admin/data-collections`, `POST /admin/data-collections/:id/review`. Disabling a consumer revokes their sessions. A pending submission receives one final approval/rejection; rejection requires issues. Validation records a decision and does not copy submitted JSON into the canonical shop. |
| Collector evidence | Staff collectors can list/post `/collector/submissions` for immutable `shop_data` evidence. Existing storefront/photo capture remains under `/api/storefronts`. |
| Discovery | `/markets`, `/markets/nearby`, `/markets/low-rush`, `/categories`, `/shops`, `/shops/popular`, `/products`, `/search?q=...` |
| Market experience | `/markets/:id`, `/markets/:id/shops`, `/markets/:id/map`, `/markets/:id/streetview` |
| Shop experience | `/shops/:id`, `/shops/:id/products`, `/shops/:id/images`, `/shops/:id/building3d`, `/products/:id` |
| Basket | `GET/DELETE /basket`, `PUT /basket/items` with `productId` and `quantity`, `DELETE /basket/items/:id` (product ID) |
| Following/favorites | `GET /follows`, `POST/DELETE /shops/:id/follow`, `GET /favorites`, `POST/DELETE /products/:id/favorite` |
| Collections | List/create `/collections`; get/rename/delete `/collections/:id`; get/add `/collections/:id/places`; delete `/collections/:id/places/:itemId` |
| Sharing/saved | `POST/DELETE /collections/:id/share`; public `GET /shared/collections/:token`; `GET/POST /saved`; `DELETE /saved/:itemId` |
| Profile | `GET/PATCH /me`; list/create `/me/addresses`; patch/delete `/me/addresses/:id`; get/post `/me/consents` |
| Engagement | `GET /me/stats`, `GET /me/referral`, `POST /referral/redeem`, `GET /devices`, `POST /devices/register`, `DELETE /devices/:id` |

Versioned success responses use `{ "data": ... }`; lists also return `page: { limit, offset, hasMore, nextOffset }`. Lists default to 25 and allow 1–100 items. This implemented API uses offset pagination, not the signed cursors in the future SaaS design. The market map paginates roads and shop anchors independently using the same offset; keep requesting pages until `hasMore` is false. The basket is bounded to 100 distinct products and returns all of them. Money, stock and quantity response fields use decimal strings to avoid bigint precision loss; send safe integer numbers when writing. Basket totals are grouped by currency, exclude unavailable quantities, and do not reserve stock or initiate payment.

New validation/storage errors use `{ "error": { "code", "message" }, "requestId" }`. Shared authentication and JSON-content errors preserve the existing `{ "error": "message" }` format. Unknown body fields are rejected. PATCH omission preserves a value; explicit null clears nullable fields. Published shops inside draft or archived markets are hidden from Android, as are their products and saved/followed listings. Rush results include source and timestamp; expired/future observations are excluded. Nearby radius is measured in kilometres (maximum 200). Popular shops use stored sourced ratings. Search currently uses PostgreSQL name matching.

`POST /api/mobile/password` accepts `currentPassword` and `newPassword` and revokes all of that consumer's sessions; sign in again afterward. Profile edits preserve the existing authentication identity. On first versioned consumer/collector access, the backend creates the caller's `walkin.users` profile under the account's own UUID. A profile that already exists under the same email with a different ID is never adopted: the request fails with `409 identity_conflict` until an administrator links the records in the database. `/api/v1/me` returns the platform ID used by the feature tables. `/admin/users` lists every sign-in account plus any unlinked platform profile, and `PATCH /admin/users/:id/access` can disable any consumer; staff account/invitation administration remains under `/api/admin/collectors`. `avatarKey` must be a storage key under `users/{your id}/`. Basket lines whose product is no longer public keep only `productId`, `quantity` and `available: false`.

Asset endpoints return registered private storage keys and manifests; they do not upload files or grant download access to private object storage. Existing storefront image APIs still return image bytes. OTP/social login, external search providers, AI generation, push delivery, checkout/orders and provider integrations require additional provider configuration and implementation. Device registration stores tokens only, referrals do not grant points automatically, and stats reflect existing reward events. The legacy storefront catalog and unified market/shop catalog remain separate datasets.

Run `npm test` for the new HTTP integration suite and schema tests using isolated in-memory PGlite PostgreSQL. No configured application database is touched by those tests. Set `WALKIN_TEST_DATABASE_URL` to a disposable local PostgreSQL server with database-creation permission to also run the existing process-restart/media migration test. Run `npm run build` to verify the dashboard build.

## Dashboard access

The image-collection workspace is available at `/collector` for collectors and `/admin/catalog` for administrators. Administrators land in the image library after signing in; operational metrics remain under Overview. The responsive layout uses a restrained palette, consistent spacing, an image grid, and one primary capture action. Search, sorting, and the **Needs photo** and **Unmapped** filters use the records visible to the signed-in account.

Choose **Add a shop** and follow three steps: **Photo** (one JPG or PNG up to 5 MiB, with a crop tool and a size check), **Shop details** (name, market and an optional landmark) and **Place on the road** (optional). A step opens only when the ones before it are complete, and going back keeps what was entered. After saving, choose the next shop on the same road, place the shop, or open the road map. Shops without a road are listed under **Not on the map**. Existing shops can be edited without re-uploading the photo. Unsaved edits prompt before leaving, inputs are kept after errors, and archiving asks for confirmation.

Run `npm run test:ui` for isolated browser checks covering collection filters, image validation, create/edit/archive, map placement, save retries, and mobile layouts. This builds the client and uses a temporary HTTP fixture without accessing `DATABASE_URL`. The runner uses installed Chrome/Edge on Windows; elsewhere install Playwright Chromium (`npx playwright install chromium`) or set `WALKIN_BROWSER_PATH` to a compatible browser executable. QA screenshots are written to the ignored `.tmp/ui/` directory and show sample records only.

Copy `.env.example` to `.env`, set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of 12–256 characters, and restart. Sign in at the root URL. The first startup with these values creates the superadmin. Once created, its password hash is stored in the database and the bootstrap password can be removed from the environment.

The superadmin dashboard shows process CPU, memory, uptime, API timings, database latency, server errors and the last 200 API requests. Metrics and the request log are per server process and reset on restart. Eight-hour staff sessions are stored in the database, so they survive restarts and are shared by every instance. Each collector sees their own storefronts. Pre-login records remain available through the authenticated superadmin catalog API.

Set `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`, relay credentials and `APP_URL`. Use port 587 with STARTTLS or 465 with implicit TLS. For remote collectors, point `APP_URL` at a reachable HTTPS reverse proxy forwarding to the loopback server. From the superadmin dashboard enter the collector's email address and select **Email login details**. The email includes their login ID and a random temporary password valid for 24 hours. The collector must replace it on first login. Failed or expired invitations can be retried. A sent status means the SMTP relay accepted the message.

## Database and media storage

Each installation uses one database. The `users` table holds the three identities used by the application. The database enforces a unique normalized email and restricts the role to `admin` (superadmin), `collector` or `consumer` (Android). All three use the same UUID primary key format.

| Table | Data and relationships |
| --- | --- |
| `users` | UUID `id`, unique `email`, optional `display_name`, role, scrypt password hash, disabled flag, temporary-password flag, invitation expiry and delivery state, and UTC creation time. |
| `mobile_sessions` | Hashed bearer token, expiry, and `user_id` referencing `users.id`. Deleting the user cascades to their sessions. |
| `market_roads` | Market, area type, road name, direction landmarks and length. |
| `storefronts` | Store metadata, JPEG/PNG bytes, archive state, optional road placement and `owner_user_id` referencing `users.id`. The `owner` field retains the original staff email for display. Demo records can be unassigned. |

On startup, the identity migration copies legacy accounts, links existing session tokens and storefront owners to their user IDs, and commits the changes together. Existing password hashes and invitation state are preserved. Legacy creation times remain null because the earlier schema did not record them. Unmatched historical owner emails remain visible to superadmins. Creating a storefront and its image is one SQL insert. Lists select metadata only.

- **Amazon Aurora PostgreSQL** uses the cluster writer endpoint for catalog writes. Set `DATABASE_URL` with `sslmode=verify-full`. For direct VPC connections, configure the AWS RDS CA bundle before starting Node. For the Mumbai internet access gateway, follow [AWS development setup](#aws-development-setup). The migration owner creates the legacy tables in the default schema and the application tables in `walkin`.
- **Existing photos** — on startup the backend copies images from the previous `DATA_DIR/photos` directory or configured private S3/R2 bucket into the same database, including archived rows. Keep the original source and read credentials available until migration completes. If a source image is missing, restore it and restart. Completed copies are skipped and original objects are retained.

## Android API

### Straight-road market map

Each road belongs to a business market or shopping area. Its named start is 0 metres. Stand at the start and face the end landmark to identify left and right. Measure each façade from its **first edge** encountered while walking forward and record its width along the road. A storefront at offset 4 m with an 8 m frontage occupies metres 4–12. Offsets are shared by both sides, so opposite shops can overlap longitudinally and gaps can represent passages. For reverse travel, swap sides and use `length_m - offsetM - frontageM` as the new offset. Keep shop signage readable when changing direction.

In the third step of **Add a shop**, choose **Add a road that is not listed** or select an existing road. Enter the side, offset and frontage and attach a front-facing JPEG or PNG. Transparent PNGs can be used for isolated façades. Existing catalog records have no inferred placement. Edit one to place it on a road or replace its façade.

| Endpoint | Purpose |
| --- | --- |
| Staff `GET /api/roads`, `POST /api/roads` | List or create roads. Creation takes `market`, `area_type` (`business_market` or `shopping_area`), `name`, `start_label`, `end_label` and `length_m`. |
| Staff `POST /api/storefronts`, `PUT /api/storefronts/:id` | Send the usual storefront data plus `"placement":{"roadId":"…","side":"left","offsetM":4,"frontageM":8}`. Omit placement on edit to preserve it, or send null to unmap. The façade must fit inside the road. |
| Android `GET /api/mobile/roads` | Discover road IDs, market names, endpoints and lengths using the consumer bearer token. |
| Android `GET /api/mobile/roads/:roadId/map` | Returns `road`, `left` and `right`. Each side is ordered by offset, then storefront ID. Each item includes `storefrontId`, `name`, `landmark`, `offsetM`, `frontageM` and `facadeUrl`. Fetch images with the same bearer token. A null image URL reserves space for an unphotographed shop. |

The fictional **Demo Arcade Market** dataset is in `datasets/demo-market/road.json` with four original schematic PNG façades. Run `npm run seed:market` to load it into the configured database. Repeated runs retain existing demo records. Fetch `/api/mobile/roads/demo-arcade-lane/map` to test the Android layout.

Point the Android client at the same backend as the dashboards. In the standard Android emulator, use `http://10.0.2.2:3000` for a local debug build with cleartext development traffic enabled. For devices in production, use your deployed HTTPS API origin. The app only needs the API address and its consumer session.

| Method | Path | Request or response |
| --- | --- | --- |
| POST | `/api/mobile/register` | JSON email and password (12–256 characters), plus optional `displayName` (1–120 characters). With email delivery configured it always answers HTTP 202 `{email, verification:"pending"}` and emails a confirmation link; the account cannot sign in until the link is confirmed. Without email delivery (local development) it returns the new user ID and email with HTTP 201. |
| POST | `/api/mobile/verification` | JSON `email`. Sends a fresh confirmation link. Always HTTP 202. |
| POST | `/api/password-reset` | JSON `email`, any role. Emails a one-time reset code valid for one hour. Always HTTP 202. |
| POST | `/api/password-reset/confirm` | JSON `token` (the emailed code) and `password`. Sets the password and ends every session, 204. |
| POST | `/api/mobile/login` | JSON email and password. Returns `accessToken` and ISO `expiresAt` (30 days). HTTP 403 means the email address is not confirmed yet. The ten most recent tokens per account stay valid. |
| GET | `/api/mobile/me` | Returns the signed-in consumer's ID, email, display name, role and temporary-password flag. Requires a bearer token. |
| GET | `/api/mobile/storefronts?q=market&limit=50&cursor=…` | Returns `items` and `nextCursor` (null at the end). Limit 1–100. `offset` and `nextOffset` still work for older apps but get slower with depth. |
| GET | `/api/mobile/storefronts/:id` | Returns id, name, market, landmark, created and photoUrl. |
| GET | `/api/mobile/storefronts/:id/photo` | Returns the original JPEG or PNG, or a smaller WebP with `?size=small` or `?size=medium`. Resolve the relative `photoUrl` against the API origin. A null URL means the record has no image. |
| POST | `/api/mobile/logout` | Send an empty JSON object to revoke the bearer token. |

Send `Authorization: Bearer <accessToken>` on catalog, image and logout requests, including requests made by the Android image loader. Sign in again on HTTP 401. Dashboard writes appear immediately for all signed-in consumers. Archiving removes a storefront and its photo from the feed and detail endpoints. Staff accounts use the separate dashboard login.

## API

Start a session with `POST /api/login`. Send the returned `walkin_sid` cookie on subsequent requests. Send JSON bodies with `Content-Type: application/json`. A temporary credential grants access to identity, password replacement and logout until the user chooses a password. The server enforces account roles and record ownership for every catalog operation.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/health` | Public readiness check, 200 when the database responds or 503 otherwise |
| POST | `/api/login` | Accepts `email` and `password`, sets a session cookie and returns email, role and temporary-password state |
| GET | `/api/me` | Current identity and temporary-password state |
| POST | `/api/password` | Replaces the temporary password using `password`. With a permanent password, also send `currentPassword` to change it. Rotates the session cookie and ends the account's other sessions, 204 |
| GET | `/api/admin/audit` | Persistent security audit trail, newest first: sign-ins, failures, lockouts, password changes and every administrator change. `?limit=` (max 500) and `?offset=` |
| POST | `/api/logout` | Send an empty JSON object to end the session, 204 |
| GET | `/api/admin/overview` | Superadmin runtime metrics, database latency, storage settings and recent requests |
| GET | `/api/admin/logs` | Latest 200 requests, newest first. Add `?errors=true` for HTTP 4xx and 5xx |
| GET | `/api/admin/collectors` | Collector email, access and invitation state |
| POST | `/api/admin/collectors` | Send `email` to invite a collector or retry a failed or expired invitation, 201 after SMTP acceptance |
| PATCH | `/api/admin/collectors/:email` | URL-encode the email. Send `disabled` (true ends active sessions), `displayName`, or, while an invitation is waiting, a new `email`, which sends a new invitation there |
| DELETE | `/api/admin/collectors/:email` | Remove an invitation or a collector. Returns 409 when shops or road surveys belong to them; disable access instead |
| POST | `/api/admin/collectors/:email/invitation` | Send a waiting invitation again. The earlier temporary password stops working |
| GET | `/api/storefronts` | One page of visible records: `items`, `nextCursor` (null at the end) and, on the first page, `counts` for the filters. `?q=` searches names, markets and landmarks, `?filter=` is `all`, `photo` or `unmapped`, `?sort=` is `newest`, `oldest` or `name`, `?limit=` is 1–100 (default 24). Pass `?cursor=` from the previous page for the next one. `?road=` returns the shops on one road instead |
| POST | `/api/storefronts` | Creates a record and returns it with HTTP 201 |
| GET | `/api/storefronts/:id` | One visible storefront |
| PUT | `/api/storefronts/:id` | Replace name, market and landmark. The photo and owner are preserved |
| DELETE | `/api/storefronts/:id` | Archive the record, 204. The database retains the row and underlying photo. Catalog and photo routes hide archived records |
| GET | `/api/storefronts/:id/photo` | Original JPEG or PNG image, or HTTP 404. `?size=small` or `?size=medium` returns a smaller WebP |

Send JSON with required `name` and `market` fields, optional `landmark`, and optional `photo` containing base64 image bytes (5 MiB maximum before encoding). The photo must decode as a JPEG or PNG; it is re-encoded before storage, which removes EXIF data such as GPS position and device details. A collector can record up to 500 storefronts per 24 hours.

## Security configuration

| Setting | Purpose |
| --- | --- |
| `APP_URL` | The public origin. When it is `https://`, session cookies are `Secure` and `Strict-Transport-Security` is sent. `NODE_ENV=production` refuses to start without it. |
| `TRUST_PROXY` | Number of reverse proxies in front of the app, or their addresses. Without it, everyone behind the proxy shares one rate limit. |
| `SMTP_*`, `MAIL_FROM` | Enable collector invitations, consumer email confirmation and password reset. Without them confirmation is not enforced, which is only suitable for local development. |
| `API_DOCS` | `admin` (default), `public` or `off`. |
| `RATE_LIMIT_PER_MINUTE` | Requests per client network per minute (default 600). Each signed-in account gets half. |
| `DB_AUTO_MIGRATE` | Set to `false` in production and run `npm run db:migrate` with a schema-owner role, so the server's own database role needs no DDL rights. |
| `DATABASE_ALLOW_PLAINTEXT` | A remote `DATABASE_URL` without `sslmode` is refused unless this is `true`. |
| `DATABASE_IAM_AUTH` | Set to `true` for passwordless Aurora IAM connections. Requires an RDS endpoint and `?sslmode=verify-full` as the only URL option. |

Sign-in is limited to 25 failures per client network and 20 failures per account in ten minutes; the limits are stored in the database and are not reset by signing in to a different account. Passwords are hashed with scrypt (N=32768, r=8, p=3) and older hashes are upgraded at the next sign-in. `test/security-regression.test.mjs` keeps each audited issue fixed.

Run `npm run build` to compile the React client. Set `WALKIN_TEST_DATABASE_URL` to a disposable local PostgreSQL server with database-creation permission before running `npm test` for PostgreSQL and catalog integration coverage. Both `npm start` and `npm run dev` compile the client automatically. Development mode watches backend and JSX files. Refresh the browser after a JSX edit.

## Unified platform design

The [application reference](docs/README.md) documents React Native, AWS-hosted APIs, and Aurora PostgreSQL.

Run `npm run db:migrate` against the configured PostgreSQL writer to create or upgrade the `walkin` schema and the catalog and access tables. See the [unified database design and deployment steps](docs/15_Unified_Database_Design.md#migration) and the [feature layers](docs/16_Feature_Database_Layers.md). The `/api/v1` routes use this schema. Existing `/api/storefronts` and `/api/mobile/storefronts` routes retain their legacy PostgreSQL tables.
