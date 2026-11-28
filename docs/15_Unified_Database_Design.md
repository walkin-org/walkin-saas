# Unified PostgreSQL database design

The unified database starts with **seven core business tables**. The [feature layers](16_Feature_Database_Layers.md) extend that same database for discovery, shopping, saved items, profile and engagement, and cached summaries. The SaaS and mobile backends share one Aurora PostgreSQL database on AWS. The backend connects to the cluster writer endpoint. Mobile devices use the HTTPS API.

## Tables and fields

| Table | Fields | Relationship |
| --- | --- | --- |
| `roles` | `id`, `tag`, `name` | One role can be assigned to many users. |
| `users` | `id`, `email`, `display_name`, `device`, `role_id`, `auth_token_hash`, `session_id`, `last_login_at`, `session_expires_at` | `role_id` is a required foreign key to `roles.id`. |
| `roads` | `id`, `name`, `location`, optional `latitude` and `longitude` | A road can have many shops. |
| `shops` | `id`, `name`, `gst_number`, `owner_name`, `owner_user_id`, `road_id`, `shop_no`, `order_in_map`, `opening_hours_json` | The road and owner account can be assigned after the shop is recorded. When both are set, map order belongs to the road and ownership belongs to the linked account. |
| `shop_images` | `id`, `shop_id`, `front_image_key`, `front_image_versions_json`, `other_images_json` | Each capture belongs to a shop. File bytes are stored in S3. |
| `shop_products` | `id`, `shop_id`, `name`, `quantity_available`, `price_minor`, `sale_price_minor`, `discount_minor`, `currency` | Each product belongs to a shop. Discount is calculated from the regular and sale prices. |
| `data_collections` | `id`, `collector_user_id`, `shop_id`, `collection_type`, `shop_image_id`, `shop_data_json`, `validation_data`, `error_logs_validation`, `submitted_at`, `validated_at` | Each submission belongs to a volunteer and a shop. An image submission references a capture of the same shop. A shop-data submission holds a JSON object of proposed changes. |

```mermaid
erDiagram
    ROLES ||--o{ USERS : assigned_to
    USERS |o--o{ SHOPS : owns
    ROADS |o--o{ SHOPS : contains
    SHOPS ||--o{ SHOP_IMAGES : has
    SHOPS ||--o{ SHOP_PRODUCTS : offers
    USERS ||--o{ DATA_COLLECTIONS : submits
    SHOPS ||--o{ DATA_COLLECTIONS : receives
    SHOP_IMAGES |o--o| DATA_COLLECTIONS : provides_evidence
```

## Roles and sessions

| Seeded tag | Intended access |
| --- | --- |
| `user` | Default consumer role. |
| `business` | Shop owner. The backend checks the active role and `shops.owner_user_id` before granting owner access. |
| `volunteer` | Data collector. The backend takes `collector_user_id` from the authenticated account. PostgreSQL requires the role at the time of submission. |
| `admin` | Manages operational catalog data and validates submissions under the API's permissions. |
| `super_admin` | Platform administration and privileged role assignment. |

The account holds one active session. `device` records the client installation ID. Store the hash of a randomly generated session secret in `auth_token_hash`, and send the secret to the authenticated client. Resolve the active session by ID and check expiry and the token hash on every protected request. Rotate the session on sign-in. Clear its ID, token hash, and expiry together on sign-out. Keep login times in UTC. [OWASP session storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#server-side-session-token-storage).

## Catalog and collection rules

- Use UUIDs for account, road, shop, image, product, and collection IDs. Reuse the same ID when retrying a submission. Apply authorization before returning any previously submitted row.
- Within a road, order mapped shops by `order_in_map`, then shop ID. Display shops without a specified position after the ordered shops. Keep shop numbers as text so values such as `11-A` or `003` survive.
- Store the front photo's S3 object key in `front_image_key`. Store a map from variant names to S3 keys in `front_image_versions_json`, for example `{"thumbnail":"shops/.../thumb.jpg"}`. Store an array of other S3 keys in `other_images_json`. The backend checks that every key belongs to the authorized shop and capture before it saves or serves the image record.
- Store prices and discounts in minor units of the declared currency. A quantity of zero means out of stock. A null quantity means unknown availability.
- An `image` collection references one `shop_images` record. A `shop_data` collection stores its proposed shop changes in `shop_data_json`. Collectors can retrieve their own submissions using `collector_user_id`. Submitted evidence and attribution are immutable. A correction uses a new submission.
- Validation starts pending with `validation_data = NULL`. Set it to `true` for passed or `false` for failed. Updating accepted shop fields is a backend action that validates the requested changes and records the result in the same transaction.

## Validation error logs

A failed image or shop-data submission stores at least one error in `data_collections.error_logs_validation`. Each entry has a required `code` and optional `field` and `message` strings. Use a new submission when the volunteer corrects the evidence so the earlier failure remains visible.

```json
[
  {
    "code": "blurred_image",
    "field": "front_image",
    "message": "Retake the front photo. The sign is hard to read."
  }
]
```

The `collection_validation_errors` view returns one row per error with the submission, shop, collector, time, and error details. For a volunteer's history, filter by the collector ID from the authenticated account. Reviewers use the same view within their authorized scope.

## Migration

Set `DATABASE_URL` in the environment or `.env` to the Aurora PostgreSQL cluster writer endpoint with `sslmode=verify-full`. Set `NODE_EXTRA_CA_CERTS` in the process environment to the AWS RDS CA bundle. Use a migration account that can create and own the `walkin` schema. [Aurora writer endpoint](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Aurora.Endpoints.Cluster.html), [Aurora PostgreSQL certificate verification](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/ssl-certificate-rotation-aurora-postgresql.html).

From the repository root with Node.js 24 and the project dependencies installed:

```powershell
npm run db:migrate
```

The [core migration](../database/postgresql/migrations/001_core.sql) builds the seven foundation tables and seeds the five roles. The [validation log migration](../database/postgresql/migrations/002_validation_errors.sql) adds the log view and constraints. The runner applies these and the [feature migrations](16_Feature_Database_Layers.md) in order for 25 business tables. PostgreSQL uses UUID keys, JSONB documents, booleans for flags, dates for calendar values, and timestamps with time zone for instants. The transaction locks concurrent runners and records file checksums in `walkin._walkin_migrations`.

These migrations create or update the `walkin` schema. The catalog server uses its legacy PostgreSQL tables separately. An existing data cutover needs a field mapping and verified transfer. For integration tests, set `WALKIN_TEST_DATABASE_URL` to a disposable local PostgreSQL server and run `node --test test/postgresql-database.test.mjs`.

