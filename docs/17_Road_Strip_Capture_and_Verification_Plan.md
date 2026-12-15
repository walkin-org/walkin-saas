# Road strip: capture, verification and delivery plan

**Status:** proposal, not yet built. **Date:** 14 December 2026. **Revision 2:** designed for 1 million users.

This document plans the feature at the centre of the product: a consumer opens a road and sees its shops on the left and right, in walking order, each with a verified shopfront photo, a name and a distance from the start of the road.

It covers the product flow, the architecture, how the data is collected in the field, the database changes, the API, the verification algorithm, the build order and the decisions still open.

Revision 2 redesigns the plan for 1 million users. The first revision was enough for one pilot market; sections 13 to 19 and the changes marked "scale" throughout are what a million users add. The feature is still built and proven on one market first (section 10), but on foundations that do not have to be replaced later.

## 1. The product in one paragraph

The operator (admin) hires image collectors. A collector walks a road and photographs each shopfront in order. Each photo is uploaded, checked automatically, and either **verified**, which makes it visible to consumers, or **flagged**, which notifies the collector with a reason so they can retake it. The admin can override the algorithm. Consumers only ever see verified photos.

There is one operator. The design has no tenants or billing. Shop owners get a limited "claim and correct my listing" account in the last stage (section 16), because at this scale the operator cannot keep every listing fresh alone.

### 1.1 Scale target

These are planning assumptions, not measurements. They should be replaced with real numbers after the first city.

| Quantity | Assumption |
| --- | --- |
| Registered consumers | 1,000,000 |
| Daily active consumers | 150,000 (15%) |
| Peak API requests | about 1,500 per second if nothing were cached; under 200 per second reaching the servers with the caching in section 13 |
| Read to write ratio | above 100 to 1 |
| Coverage | about 20 cities, 2,000 roads per city, 60 shops per road: roughly 2.4 million shopfront captures for a first full survey |
| Collectors and reviewers | several hundred collectors, tens of reviewers |
| Availability target | 99.9% for consumer reads; road strip served in under 300 ms at the 95th percentile |

## 2. What exists today and what is missing

| Step | Today | Gap |
| --- | --- | --- |
| Admin hires collectors | Email invitation with a temporary password; admin can disable an account. | Email (SMTP) is not configured in the deployed service, so invitations cannot be delivered. |
| Collector uploads a photo | `POST /api/storefronts` takes a base64 photo with name, market, landmark and road placement. Photos are cleaned and stored in S3. | The photo travels through the API as base64 (slow, 5 MiB limit, no offline support). The collector types the offset in metres by hand. |
| Algorithm verifies | Nothing. | No status, no checks, no stored result. |
| Verified photo visible to users | Every capture is visible to consumers immediately via `/api/mobile/storefronts`. | No verification gate. |
| Flagged capture notifies collector | Nothing. | No flag reason, no notifications. |
| Road strip screen | `GET /api/mobile/roads/:roadId/map` already returns `left` and `right` lists ordered by `offset_m`. | Returns unverified captures; image is streamed through the API with no resized copies or caching. |

Underneath, the data lives in two unconnected models: `public.storefronts` / `public.market_roads` (used by the capture flow) and `walkin.shops` / `walkin.roads` / `walkin.markets` (used by the consumer `/api/v1` API). A capture never becomes a `walkin.shops` row. This plan moves the capture flow onto the `walkin` model and retires the two `public` tables.

The deployed database currently holds one user and one storefront, so none of the changes below needs a data backfill.

## 3. Architecture

```mermaid
flowchart TB
    subgraph Field
      C[Collector app]
      A[Admin and reviewer dashboard]
    end
    subgraph Consumers
      U[Consumer app]
    end
    CDN[CloudFront + WAF]
    U -- strips, images, catalogue --> CDN
    U -- personal data, sign-in --> CDN
    CDN -- cache miss / private calls --> ALB[Load balancer]
    C --> ALB
    A --> ALB
    ALB --> API[API service<br/>autoscaled, 2+ zones]
    API --> PX[RDS Proxy]
    PX --> DBW[(Aurora writer)]
    PX --> DBR[(Aurora reader)]
    C -- signed upload --> O[(S3 originals<br/>private)]
    API -- enqueue --> Q[[SQS queue]]
    Q --> W[Verification worker<br/>scales on queue length]
    W --> O
    W --> PX
    W -- resized images, strip JSON --> P[(S3 public content)]
    P --> CDN
```

### Components

| Component | Responsibility | Notes |
| --- | --- | --- |
| API (existing ECS service) | Auth, capture sessions, upload URLs, road strip, review queue, notifications. | No image bytes pass through it after this change. |
| S3 originals (existing bucket) | The collector's original photo. Private. | Key `captures/<capture id>/original`. Existing bucket and settings are kept. |
| SQS queue | One message per capture to verify. | A dead-letter queue catches captures that fail three times. |
| Verification worker | Runs the checks, writes results, creates resized copies, creates notifications. | A second ECS task or a Lambda function using the same container image. Scales to zero when idle. |
| S3 public images | Resized, privacy-blurred copies of **verified** captures only. | Separate bucket or prefix, readable only by CloudFront. |
| CloudFront | Serves images to the consumer app with long cache lifetimes. | Image keys contain the capture ID, so a retake gets a new URL and no cache purge is needed. |
| CloudFront in front of the API (scale) | Serves the road strip and public catalogue from cache; passes private calls through. | Section 13. |
| AWS WAF (scale) | Rate limits by network at the edge, replacing the per-container in-memory limiter. | The database-backed sign-in throttle stays. |
| API autoscaling (scale) | At least two containers in two availability zones, scaling on CPU and request count. | Today there is one container. |
| RDS Proxy and an Aurora reader (scale) | Pools connections and moves read queries off the writer. | Aurora must no longer pause at zero capacity. |

### Why these choices

- **Direct upload to S3.** A base64 photo through the API is about a third larger, ties up the API container, and fails outright on a weak connection. A signed upload URL lets the phone retry on its own.
- **Background verification.** Checks take seconds and can fail. The collector should get "uploaded, checking" immediately and keep walking.
- **Separate public copies.** Originals may contain faces and number plates and must never be public. Only the processed copy is.
- **CDN.** A road strip shows 20 to 60 images. Streaming each through Node, as today, will not hold up.
- **Published strips (scale).** A strip changes only when a capture verifies or an admin edits it. Computing it from the database on every view wastes the database on the most common request, so it is built once and served as a file.

## 4. How the data is collected

### 4.1 Why GPS alone is not enough

Phone GPS in a dense market is typically 5 to 15 m off, and a shopfront is often 3 m wide. GPS cannot decide the order of neighbouring shops. **Order comes from the collector walking in sequence; GPS is a cross-check and the source of approximate distance.**

### 4.2 Admin sets up the road

1. Create the market (name, city, location).
2. Create each road: name, the start point and end point marked on a map, and a label for each end ("Clock Tower end", "Bus Stand end").
3. Length is computed from the two points and can be corrected by hand.

"Left" and "right" always mean as seen walking from the start point to the end point.

### 4.3 Collector walk session

1. The collector opens an assigned road and chooses a side (left or right).
2. The app checks they are standing near the start point, then starts a **walk session**.
3. For each shop, in order, they take one straight-on photo of the shopfront. The app records with each shot:
   - sequence number within the session,
   - latitude, longitude and GPS accuracy,
   - compass heading,
   - capture time,
   - the shop name (typed, or confirmed from the signboard suggestion once that exists),
   - an optional note ("closed today", "shop is upstairs").
4. Gaps are recorded too: "no shop here" or "could not photograph" keeps the sequence honest.
5. At the end point they finish the session, then repeat for the other side.

### 4.4 In-app guard rails

These catch most bad photos before upload, which is cheaper than flagging afterwards:

- A portrait frame guide matching the consumer tile shape.
- Refuse the shot if the phone is tilted more than about 15 degrees or GPS accuracy is worse than 25 m.
- A quick on-device blur and brightness check with "retake?" prompt.

### 4.5 Offline first

Markets have poor signal. Captures are saved on the phone with their details and uploaded in the background when a connection is available. Each capture has an ID generated on the phone, so a retried upload never creates a duplicate.

### 4.6 From captures to positions

After a session finishes, the server computes each shop's `offset_m`:

1. Project each capture's GPS point onto the line from the road's start to its end.
2. Force the distances to increase with sequence number (a later shop can never be closer to the start than an earlier one).
3. Where two neighbours end up closer than a minimum frontage (2 m), spread them evenly between the nearest reliable points.
4. `frontage_m` is the gap to the next shop on the same side.

Labels such as `L1` and `R2` are not stored. They are each shop's rank on its side.

### 4.7 Roads that are not straight, and shops that are not on the street (scale)

The first revision assumed a straight line between two points. Real markets have bent lanes, arcades and upper floors, so:

- A road is a **path of points**, not two endpoints. The admin taps along the lane on the map; captures are projected onto the nearest segment of the path.
- A shop can front **more than one road** (a corner shop). Placement is therefore stored per frontage, not on the shop.
- A frontage can carry a **floor and unit label** ("1st floor", "Shop 14, arcade"), shown on the tile; ground-floor frontages set the walking order.
- A long road is returned in **pages of 60 frontages per side**, so a 300-shop road does not load at once.

### 4.8 Retakes and updates

A flagged capture is retaken as a single shot linked to the same shop and sequence number, without redoing the session. A re-survey months later is a new session; when its captures verify, they replace the old ones.

## 5. Verification

### 5.1 Capture states

```mermaid
stateDiagram-v2
    [*] --> uploading
    uploading --> pending: photo confirmed in S3
    pending --> verified: all blocking checks pass
    pending --> flagged: a blocking check fails
    pending --> needs_review: checks are inconclusive or errored
    flagged --> replaced: collector retakes
    needs_review --> verified: admin approves
    needs_review --> flagged: admin rejects
    flagged --> verified: admin overrides
    verified --> replaced: newer capture verified
    verified --> withdrawn: admin removes
```

Consumers see a shop only when it has a capture in `verified`.

### 5.2 Checks

| Check | Method | On failure | Collector sees |
| --- | --- | --- | --- |
| File is a real JPEG or PNG of sufficient size | Decode with `sharp`; minimum 1080 px on the short side. | Flag | "Photo resolution is too low." |
| Sharpness | Variance of the Laplacian on a downscaled greyscale copy. | Flag | "Photo is blurry." |
| Exposure | Mean brightness and clipped-pixel share. | Flag | "Photo is too dark / too bright." |
| Duplicate | Perceptual hash compared with other captures on the same road. | Flag | "This shop was already captured." |
| Location | Distance from the GPS point to the road line, allowing for reported accuracy. | Flag | "Photo was taken too far from this road." |
| Sequence sanity | Capture time and position move forward along the road. | Needs review | (admin only) |
| Is a shopfront, taken straight-on | Vision model. Phase 2. | Flag | "This does not look like a shop front." |
| Faces and number plates | Detection model; regions are blurred in the public copy. Phase 2. | Never flags | (nothing) |
| Signboard text | Text recognition; compared with the typed name. Phase 2. | Needs review if very different | (admin only) |

Phase 1 uses only the first six rows, which need no machine-learning model: `sharp` (already a dependency) and arithmetic.

### 5.3 Rules for the worker

- Every check writes a row with its result, score, threshold and algorithm version, so a decision can be explained and re-run later.
- A check that crashes never verifies a capture. The capture goes to `needs_review`.
- Processing is idempotent: running the same capture twice gives the same rows.
- Thresholds are configuration, not code, so they can be tuned after the first real survey.

### 5.4 Admin review queue

The admin dashboard lists `needs_review` and `flagged` captures with the photo, the failed checks and scores, and the neighbouring captures in the session. Actions: approve, reject with a reason, or reorder within the session. Every action is written to the existing audit log.

### 5.5 Notifications

A flagged capture creates a notification for its collector with the capture, the reason code and a plain-language message. The collector app shows an unread count and a list; opening one leads straight to "retake". Push delivery can be added later using the existing `push_devices` table.

## 6. Database changes

All changes are in the `walkin` schema, in one new numbered migration (`007_road_strip_capture.sql`), run by the schema owner before the new code is deployed.

### 6.1 Changes to existing tables

```sql
ALTER TABLE walkin.roads
  ADD COLUMN start_label text,
  ADD COLUMN end_label text,
  ADD COLUMN start_latitude double precision CHECK (start_latitude BETWEEN -90 AND 90),
  ADD COLUMN start_longitude double precision CHECK (start_longitude BETWEEN -180 AND 180),
  ADD COLUMN end_latitude double precision CHECK (end_latitude BETWEEN -90 AND 90),
  ADD COLUMN end_longitude double precision CHECK (end_longitude BETWEEN -180 AND 180),
  ADD COLUMN length_m double precision CHECK (length_m > 0),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD CONSTRAINT roads_endpoints_together CHECK (
    num_nulls(start_latitude, start_longitude, end_latitude, end_longitude) IN (0, 4));

ALTER TABLE walkin.shops
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Where a shop meets a road. A corner shop has two rows.
CREATE TABLE walkin.shop_frontages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES walkin.shops(id) ON DELETE CASCADE,
  road_id uuid NOT NULL REFERENCES walkin.roads(id),
  road_side text NOT NULL CHECK (road_side IN ('left','right')),
  sequence integer NOT NULL CHECK (sequence > 0),
  offset_m double precision CHECK (offset_m >= 0),
  frontage_m double precision CHECK (frontage_m > 0),
  floor_label text,
  unit_label text,
  current_capture_id uuid,                      -- the verified capture consumers see
  is_live boolean NOT NULL DEFAULT false,       -- true once verified and the shop is published
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX shop_frontages_slot ON walkin.shop_frontages (road_id, road_side, sequence, coalesce(floor_label, ''));
CREATE INDEX shop_frontages_strip ON walkin.shop_frontages (road_id, road_side, sequence) WHERE is_live;
CREATE INDEX shop_frontages_by_shop ON walkin.shop_frontages (shop_id);
```

`shops.order_in_map` is superseded by `shop_frontages.sequence` and is dropped in a later cleanup migration. `roads.start_*` and `end_*` hold the two ends; the points in between are in `road_points` (section 6.4). `markets`, `shop_products` and `categories` also receive `created_at` and `updated_at`.

### 6.2 New tables

```sql
CREATE TABLE walkin.capture_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collector_user_id uuid NOT NULL REFERENCES walkin.users(id),
  road_id uuid NOT NULL REFERENCES walkin.roads(id),
  road_side text NOT NULL CHECK (road_side IN ('left','right')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','finished','abandoned')),
  started_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at timestamptz,
  CHECK ((status = 'finished') = (finished_at IS NOT NULL))
);

CREATE TABLE walkin.captures (
  id uuid PRIMARY KEY,                          -- generated on the phone, so retries are safe
  session_id uuid NOT NULL REFERENCES walkin.capture_sessions(id),
  shop_id uuid REFERENCES walkin.shops(id),     -- set when the capture is matched to a shop
  frontage_id uuid REFERENCES walkin.shop_frontages(id),
  replaces_capture_id uuid REFERENCES walkin.captures(id),
  sequence integer NOT NULL CHECK (sequence > 0),
  kind text NOT NULL DEFAULT 'shopfront' CHECK (kind IN ('shopfront','gap','inaccessible')),
  shop_name text,
  note text,
  original_key text,                            -- S3 key; null for gap rows
  mime text CHECK (mime IN ('image/jpeg','image/png')),
  width integer, height integer, byte_size bigint,
  perceptual_hash text,
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision CHECK (accuracy_m >= 0),
  heading_deg double precision CHECK (heading_deg >= 0 AND heading_deg < 360),
  captured_at timestamptz NOT NULL,
  uploaded_at timestamptz,
  status text NOT NULL DEFAULT 'uploading'
    CHECK (status IN ('uploading','pending','verified','flagged','needs_review','replaced','withdrawn')),
  decided_at timestamptz,
  decided_by text CHECK (decided_by IN ('algorithm','admin')),
  decided_by_user_id uuid REFERENCES walkin.users(id),
  algorithm_version text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (kind <> 'shopfront' OR shop_name IS NOT NULL),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX captures_by_session ON walkin.captures (session_id, sequence);
CREATE INDEX captures_by_status ON walkin.captures (status, created_at, id);
CREATE INDEX captures_by_shop ON walkin.captures (shop_id, status) WHERE shop_id IS NOT NULL;

ALTER TABLE walkin.shop_frontages
  ADD CONSTRAINT shop_frontages_current_capture FOREIGN KEY (current_capture_id) REFERENCES walkin.captures(id);

CREATE TABLE walkin.capture_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  capture_id uuid NOT NULL REFERENCES walkin.captures(id) ON DELETE CASCADE,
  check_code text NOT NULL,                     -- 'sharpness', 'duplicate', 'location', ...
  result text NOT NULL CHECK (result IN ('pass','fail','inconclusive','error')),
  score double precision,
  threshold double precision,
  reason_code text,                             -- shown to the collector when result = 'fail'
  detail_json jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detail_json) = 'object'),
  algorithm_version text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (capture_id, check_code, algorithm_version)
);

CREATE TABLE walkin.image_variants (
  capture_id uuid NOT NULL REFERENCES walkin.captures(id) ON DELETE CASCADE,
  variant text NOT NULL CHECK (variant IN ('thumb','tile','full')),
  storage_key text NOT NULL,
  mime text NOT NULL,
  width integer NOT NULL, height integer NOT NULL, byte_size bigint NOT NULL,
  PRIMARY KEY (capture_id, variant)
);

CREATE TABLE walkin.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('capture_flagged','capture_verified','session_reviewed')),
  capture_id uuid REFERENCES walkin.captures(id) ON DELETE CASCADE,
  reason_code text,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at timestamptz
);
CREATE INDEX notifications_unread ON walkin.notifications (user_id, created_at DESC) WHERE read_at IS NULL;
```

The runtime role needs `SELECT, INSERT, UPDATE, DELETE` granted on every new table, in the same migration.

### 6.3 Tables retired

| Table | Replaced by | When |
| --- | --- | --- |
| `public.storefronts` (including `photo_bytes`, `photo_key`) | `walkin.shops` + `walkin.captures` | After the new capture flow is live and the one existing row is moved. |
| `public.market_roads` | `walkin.roads` | Same time. |
| `walkin.shop_images`, `walkin.data_collections` | `walkin.captures` + `walkin.capture_checks` | After confirming no rows exist; they model manual review of a different shape. |

`public.users` is merged into `walkin.users` (section 6.4). In the first revision this was left for later; at this scale it is required, because every request currently reads both tables.

### 6.4 Additional changes for scale

```sql
-- One users table. Sign-in columns move from public.users; ids become uuid.
ALTER TABLE walkin.users
  ADD COLUMN password_hash text,
  ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN disabled boolean NOT NULL DEFAULT false,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at timestamptz,
  DROP COLUMN auth_token_hash, DROP COLUMN session_id, DROP COLUMN session_expires_at;  -- unused today

-- Long-lived refresh tokens only. Requests carry a short-lived signed access token (section 13.2).
CREATE TABLE walkin.refresh_tokens (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  device_label text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz NOT NULL
);
CREATE INDEX refresh_tokens_by_user ON walkin.refresh_tokens (user_id);

-- Staff roles beyond the single super admin.
ALTER TABLE walkin.roles DROP CONSTRAINT roles_tag_check;
ALTER TABLE walkin.roles ADD CONSTRAINT roles_tag_check
  CHECK (tag IN ('user','business','volunteer','reviewer','city_manager','admin','super_admin'));
CREATE TABLE walkin.staff_scopes (             -- which markets a reviewer or city manager may act on
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  market_id uuid NOT NULL REFERENCES walkin.markets(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, market_id)
);

-- Field work.
CREATE TABLE walkin.road_points (
  road_id uuid NOT NULL REFERENCES walkin.roads(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  PRIMARY KEY (road_id, position)
);
CREATE TABLE walkin.road_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  road_id uuid NOT NULL REFERENCES walkin.roads(id),
  road_side text NOT NULL CHECK (road_side IN ('left','right')),
  collector_user_id uuid NOT NULL REFERENCES walkin.users(id),
  status text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','in_progress','submitted','accepted','cancelled')),
  due_on date,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX road_assignments_one_open ON walkin.road_assignments (road_id, road_side)
  WHERE status IN ('assigned','in_progress','submitted');
ALTER TABLE walkin.roads
  ADD COLUMN last_surveyed_at timestamptz,
  ADD COLUMN resurvey_after_days integer NOT NULL DEFAULT 180 CHECK (resurvey_after_days > 0),
  ADD COLUMN strip_version bigint NOT NULL DEFAULT 0;   -- bumped whenever the published strip changes

-- Keeping data fresh, and legal requests.
CREATE TABLE walkin.place_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id uuid REFERENCES walkin.users(id) ON DELETE SET NULL,
  shop_id uuid REFERENCES walkin.shops(id) ON DELETE CASCADE,
  road_id uuid REFERENCES walkin.roads(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('closed','wrong_name','wrong_photo','wrong_position','privacy','other')),
  note text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','rejected')),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at timestamptz,
  CHECK ((shop_id IS NULL) <> (road_id IS NULL))
);
CREATE INDEX place_reports_open ON walkin.place_reports (status, created_at) WHERE status = 'open';
CREATE TABLE walkin.shop_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES walkin.shops(id) ON DELETE CASCADE,
  claimant_user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  evidence_json jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(evidence_json) = 'object'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at timestamptz
);

-- Search and nearby. Requires the schema owner to enable the extensions.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE INDEX shops_name_search ON walkin.shops USING gin (name gin_trgm_ops);
CREATE INDEX markets_name_search ON walkin.markets USING gin (name gin_trgm_ops);
CREATE INDEX products_name_search ON walkin.shop_products USING gin (name gin_trgm_ops);
ALTER TABLE walkin.markets ADD COLUMN location geography(Point, 4326)
  GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED;
ALTER TABLE walkin.shops ADD COLUMN location geography(Point, 4326)
  GENERATED ALWAYS AS (CASE WHEN latitude IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography END) STORED;
CREATE INDEX markets_location ON walkin.markets USING gist (location);
CREATE INDEX shops_location ON walkin.shops USING gist (location);
```

Moving the user rows from `public.users` changes their IDs from text to uuid. With one user in the database this is a one-line copy today; it becomes a real migration once consumers exist, which is why it is in stage 1.

**What does not need changing for scale.** One million rows in `users`, and tens of millions in favourites, follows, baskets and captures, are well within what a single Aurora PostgreSQL writer handles. No sharding or table partitioning is planned. `capture_checks` (about 15 to 20 million rows for a full survey) is the one table to revisit: old algorithm versions can be archived to S3.

### 6.5 Relationships

```mermaid
erDiagram
    MARKETS ||--o{ ROADS : has
    ROADS ||--o{ ROAD_POINTS : shaped_by
    ROADS ||--o{ SHOP_FRONTAGES : lines
    SHOPS ||--o{ SHOP_FRONTAGES : fronts
    ROADS ||--o{ ROAD_ASSIGNMENTS : assigned_as
    USERS ||--o{ ROAD_ASSIGNMENTS : works_on
    SHOPS ||--o{ PLACE_REPORTS : reported_in
    ROADS ||--o{ CAPTURE_SESSIONS : surveyed_in
    USERS ||--o{ CAPTURE_SESSIONS : walks
    CAPTURE_SESSIONS ||--o{ CAPTURES : contains
    SHOP_FRONTAGES ||--o{ CAPTURES : photographed_by
    SHOP_FRONTAGES |o--o| CAPTURES : current_capture
    CAPTURES ||--o{ CAPTURE_CHECKS : checked_by
    CAPTURES ||--o{ IMAGE_VARIANTS : resized_to
    CAPTURES ||--o{ NOTIFICATIONS : triggers
    USERS ||--o{ NOTIFICATIONS : receives
```

## 7. API

Paths are under `/api/v1`. Existing sign-in is unchanged.

### 7.1 Collector

| Method and path | Purpose |
| --- | --- |
| `GET /collector/roads` | Roads assigned to or available for this collector, with start and end points. |
| `POST /collector/sessions` | Start a walk session: `roadId`, `side`. |
| `POST /collector/sessions/:id/captures` | Register a capture (ID from the phone, sequence, name, GPS, heading, time). Returns a signed S3 upload URL valid for a few minutes. Safe to repeat. |
| `POST /collector/captures/:id/uploaded` | Confirm the upload. The server checks the object exists and its size, sets `pending`, and enqueues verification. |
| `POST /collector/sessions/:id/finish` | Finish the session; triggers position calculation. |
| `GET /collector/sessions/:id` | Session with each capture's status and flag reasons. |
| `POST /collector/captures/:id/retake` | Register a replacement for a flagged capture. |
| `GET /collector/notifications`, `POST /collector/notifications/:id/read` | Notification list and read marker. |

### 7.2 Consumer

`GET /roads/:id/strip` returns everything the screen needs in one response:

```json
{
  "data": {
    "road": { "id": "…", "name": "Main Bazaar Road", "lengthM": 220, "startLabel": "Clock Tower", "endLabel": "Bus Stand" },
    "left": [
      { "label": "L1", "shopId": "…", "name": "A K Garments", "offsetM": 30, "frontageM": 12,
        "image": { "thumb": "https://cdn…/thumb.webp", "tile": "https://cdn…/tile.webp", "width": 720, "height": 960 } }
    ],
    "right": [
      { "label": "R1", "shopId": "…", "name": "Deena Jewellery", "offsetM": 40, "frontageM": 10, "image": { "…": "…" } }
    ],
    "version": "2026-12-14T10:22:05Z"
  }
}
```

Only published shops with a verified current capture are included.

**Scale:** this response is not computed per request. The worker writes it to `public/strips/<road id>/<strip version>/<side page>.json` whenever the strip changes and bumps `roads.strip_version`. The app learns the current version from the market payload (cached for a minute) and fetches the versioned file, which is cached for a year. Verified strips are public content, so they need no sign-in; personal data (favourites, saved places) is fetched separately. Each side is paged at 60 frontages.

Other consumer additions for scale:

| Method and path | Purpose |
| --- | --- |
| `POST /reports` | Report a closed shop, wrong name, wrong photo or a privacy concern. |
| `DELETE /me` | Delete the account and personal data (section 17). |
| `POST /auth/refresh` | Exchange a refresh token for a new short-lived access token. |
| All list endpoints | Cursor paging (`after=<last id>`) replaces `offset`; lists get a meaningful order. |

### 7.3 Admin

| Method and path | Purpose |
| --- | --- |
| `POST/PATCH /admin/roads` | Extended with start and end points and labels. |
| `GET /admin/captures?status=` | Review queue with checks and scores. |
| `POST /admin/captures/:id/decision` | Approve or reject with a reason. Audited. |
| `PATCH /admin/sessions/:id/order` | Reorder captures in a session. |
| `GET /admin/roads/:id/coverage` | Sessions, counts by status and gaps for a road. |
| `POST /admin/road-assignments` | Assign a road side to a collector with a due date. |
| `POST /admin/sessions/:id/decision` | Accept or return a whole session in one action (batch review). |
| `GET /admin/reports`, `POST /admin/reports/:id/decision` | Consumer reports and takedown requests. |
| `GET /admin/collectors/:id/quality` | Flag rate, retake rate and accepted captures per collector. |

Reviewers and city managers see only the markets listed for them in `staff_scopes`.

## 8. Images

| Variant | Size | Use |
| --- | --- | --- |
| `thumb` | 240 px wide, WebP | Lists and placeholders. |
| `tile` | 720 px wide, WebP | The road strip tile. |
| `full` | 1440 px wide, WebP | Shop detail screen. |

- Variants are created by the worker only after a capture verifies, with faces and plates blurred once that check exists.
- Public keys look like `public/captures/<capture id>/tile.webp` and are cached for a year. A retake has a new capture ID and therefore a new URL.
- Originals keep the existing private bucket settings (no public access, encryption, TLS only, 30-day recovery of deleted versions).

## 9. AWS resources to add

| Resource | Purpose |
| --- | --- |
| SQS queue and dead-letter queue | Verification jobs. |
| Worker (Lambda or second ECS service) with its own role | Read originals, write public images, read and write the database, consume the queue. |
| S3 bucket or prefix for public images | Verified resized copies, readable only by CloudFront. |
| CloudFront distribution | Image delivery. |
| Extra task-role permission | The API needs to create signed upload URLs for `captures/*` and send to the queue. |
| CloudWatch alarms | Queue age, dead-letter count, worker errors. |
| CloudFront in front of the API, with AWS WAF (scale) | Caching of public responses and edge rate limiting. |
| ECS service autoscaling across two zones (scale) | Minimum two API containers. |
| RDS Proxy and one Aurora reader (scale) | Connection pooling and read scaling; Aurora minimum capacity above zero. |
| Staging and production environments (scale) | Today there is only `dev`. |
| Build and deploy pipeline (scale) | Replaces assembling the image by hand. |
| Error tracking and dashboards (scale) | Request rate, latency, errors, queue depth, database load. |

## 10. Build order

The work is staged by audience size. Each stage ends with a test that must pass before the next begins.

### Stage 1: foundations and one pilot market

| Step | Delivers | Done when |
| --- | --- | --- |
| 1. Pipeline and environments | Automated build and deploy; staging and production alongside dev; email configured. | A commit reaches staging without manual steps. |
| 2. Database | Migration `007` (sections 6.1 to 6.4), including the single users table. | Migration runs on a copy and on Aurora; existing tests pass. |
| 3. Sign-in | Short-lived access tokens with refresh tokens. | A request is authenticated without a database read. |
| 4. Road strip | Published strip files and the consumer screen. | A seeded road renders left and right in order from the CDN. |
| 5. Collector capture | Assignments, walk sessions, direct S3 upload, offline queue, positions. | A collector surveys both sides of a real road with the network switched off and on. |
| 6. Verification, phase 1 | Queue, worker, quality, duplicate and location checks, review queue. | A blurry photo is flagged within a minute and never reaches consumers. |
| 7. Notifications | Collector list and retake flow. | A flagged capture leads to a successful retake. |

### Stage 2: one city (about 50,000 users)

| Step | Delivers | Done when |
| --- | --- | --- |
| 8. Platform | CloudFront and WAF in front of the API, autoscaling, RDS Proxy, Aurora reader. | A load test at 300 requests per second passes with one container stopped. |
| 9. Search and nearby | Trigram and spatial indexes, cursor paging. | Search and nearby answer in under 100 ms on a database seeded with 200,000 shops. |
| 10. Verification, phase 2 | Shopfront detection, face and number-plate blurring, signboard text. | Measured against a labelled set from the pilot. **Required before a public launch.** |
| 11. Field operations | Reviewer and city-manager roles, batch review, collector quality scores. | One city manager runs a survey without the super admin. |
| 12. Privacy | Account deletion, report and takedown flow. | Section 17 checklist complete. |

### Stage 3: 1 million users

| Step | Delivers | Done when |
| --- | --- | --- |
| 13. Load and failure testing | Tests at twice the target peak; failover drill; restore from backup drill. | 3,000 requests per second for 30 minutes within the latency target. |
| 14. Image cost controls | Placeholder-first loading, on-device caching, format and size tuning. | Measured data per strip view under 600 KB. |
| 15. Freshness | Re-survey scheduling, consumer reports feeding assignments. | No published road is older than its re-survey interval. |
| 16. Shop-owner claims | Claim, verify and correct a listing. | An owner fixes their own name and hours without staff editing data. |
| 17. Cleanup | Retire `public.storefronts`, `public.market_roads`, `shop_images`, `data_collections` and the old endpoints. | No code references the old tables. |

## 11. Decisions still open

| # | Decision | Recommendation |
| --- | --- | --- |
| 1 | What must the algorithm guarantee at launch? | Quality, duplicate and location only (phase 1). Add shopfront detection once real photos exist to test against. |
| 2 | Do faces and number plates have to be blurred before any photo is public? | Yes for a public launch. Until phase 2, route every capture through admin review, or launch to a closed group. |
| 3 | Can roads bend? | Yes. Roads are paths of points from the start (section 4.7). |
| 4 | Are collectors assigned to roads, or can anyone survey any road? | Assign. It prevents two collectors surveying the same side and makes coverage reporting simple. |
| 5 | Who types the shop name? | The collector, with the signboard suggestion as a helper in phase 2. |
| 6 | How are shops off the street handled (upstairs, inside an arcade)? | Record as a normal capture with a note; a floor or unit field can follow. |
| 7 | Lambda or ECS for the worker? | Lambda while volume is low; it costs nothing when idle. |
| 8 | Are collectors paid per verified capture? | If so, `captures` already holds what is needed for the count; payments are out of scope here. |
| 9 | Is the road strip public without sign-in? | Yes. It is what makes CDN caching possible, and the content is already meant to be public. |
| 10 | Build the shopfront and blurring models, or use a cloud vision service? | Start with a cloud service (Amazon Rekognition covers faces and text); move to an own model only if the per-image cost matters at 2.4 million captures. |
| 11 | When do shop owners get accounts? | Stage 3. Earlier, their corrections arrive as reports. |
| 12 | Which cities, and in what order? | Decides collector hiring and the coverage numbers in section 1.1. |

## 12. Risks

| Risk | Mitigation |
| --- | --- |
| GPS error produces wrong distances. | Order comes from sequence, not GPS; distances are smoothed; admin can correct a road's length and reorder. |
| The algorithm wrongly flags good photos and frustrates collectors. | Thresholds are configurable; every decision is stored with scores; admin override; start lenient and tighten. |
| The algorithm wrongly verifies bad or private images. | `needs_review` on any doubt; admin can withdraw; public copies only, originals private. |
| Weak connectivity loses work. | Offline queue with phone-generated IDs and repeatable requests. |
| A re-survey disagrees with the previous one (shop closed, new shop). | Sessions are kept; a new verified session replaces the old placements for that side as a whole. |
| The worker falls behind during a large survey. | Queue-age alarm; the worker scales on queue length. |
| A traffic spike overloads the database. | Public reads come from the CDN and never reach it; private reads use the reader; WAF limits abusive networks. |
| A cached strip shows a withdrawn photo. | Strip files are versioned, the pointer is cached for one minute only, and a takedown also deletes the public image. |
| Image delivery costs grow faster than revenue. | Section 18: placeholder-first loading and device caching; a monthly budget alarm. |
| Review cannot keep up with collection. | Scoped reviewers, batch review per session, and collector quality scores that reduce checks on reliable collectors. |
| Data goes stale and users lose trust. | Re-survey intervals, consumer reports, and shop-owner claims. |
| A single region outage. | Two availability zones cover most failures; cross-region recovery is from backups, with a stated recovery time (section 19). |

## 13. The read path at scale

Almost all traffic is consumers reading. The design goal is that a consumer browsing markets, roads and shops never causes a database query.

### 13.1 What is served from where

| Content | Served from | Cache lifetime | Refreshed by |
| --- | --- | --- | --- |
| Images | CloudFront from S3 | 1 year | New capture means a new URL. |
| Road strip | CloudFront from S3 (published file) | 1 year per version | Worker publishes a new version. |
| Market list, market detail, shop detail, categories | CloudFront in front of the API | 1 to 5 minutes | Expiry. |
| Search, nearby | API, Aurora reader | 30 seconds at the edge for identical queries | Expiry. |
| Favourites, saved places, basket, profile | API, never cached | none | |
| Sign-in, registration | API, Aurora writer | none | |

Public and personal data are returned by separate endpoints so that public responses stay cacheable. A shop detail response does not contain "is this my favourite"; the app merges that from its own favourites list.

### 13.2 Sign-in without a database read per request

Today each request looks up the session and then the profile in two tables. At 1,500 requests per second that is 3,000 queries per second of pure overhead.

- Sign-in returns a **short-lived signed access token** (15 minutes) containing the user ID and role, and a **refresh token** stored hashed in `refresh_tokens`.
- The API verifies the access token's signature in memory. No database read.
- The app exchanges the refresh token for a new access token when needed. Disabling an account or changing a password deletes its refresh tokens, so access ends within 15 minutes; staff accounts keep the current database-backed sessions so that disabling them is immediate.
- Password hashing is deliberately slow. Sign-in gets its own rate limit at the WAF and its own scaling headroom so a sign-in burst cannot starve browsing.

### 13.3 Search and nearby

- Name search uses trigram indexes, so `ILIKE '%text%'` no longer scans whole tables.
- Nearby uses a spatial index on a generated `location` column instead of computing a distance for every row.
- Lists use cursor paging over a meaningful order (distance, rating, name), not `OFFSET` over random IDs.
- If search needs typo tolerance, Hindi and regional-language matching or ranking, a dedicated search service is the next step. PostgreSQL is enough to start.

## 14. Platform at scale

| Area | Pilot | 1 million users |
| --- | --- | --- |
| API containers | 1 | 2 or more across two zones, autoscaled on CPU and request count |
| Rate limiting | In memory, per container | AWS WAF at the edge; database-backed sign-in throttle kept |
| Database connections | Direct, IAM token per connection | RDS Proxy pools them |
| Database capacity | Pauses at zero | Minimum capacity above zero; one reader; autoscaling ceiling set from load tests |
| Deploys | Image assembled by hand | Pipeline with tests, staging, and the existing canary rollout |
| Environments | dev | dev, staging, production |
| Verification worker | One at a time | Scales on queue length |

Rules that keep this workable:

- The API holds no state in memory that matters (no sessions, no counters), so any container can be stopped at any time.
- Schema changes are additive first: migrate, deploy code that works with old and new, then remove the old in a later release.
- Every background job is safe to run twice.

## 15. Field operations at scale

About 2.4 million captures across 20 cities cannot be run by one administrator.

| Role | Can do | Scope |
| --- | --- | --- |
| Super admin | Everything; manages staff. | All |
| City manager | Creates markets and roads, assigns roads, manages collectors. | Their markets |
| Reviewer | Works the review queue; accepts or returns sessions. | Their markets |
| Collector | Surveys assigned roads; retakes flagged captures. | Their assignments |

- **Assignments.** A road side has at most one open assignment, with a due date. Coverage per market is visible at a glance.
- **Batch review.** A reviewer sees a whole session as a strip, exactly as a consumer would, and accepts it in one action or returns individual captures. Reviewing 60 captures should take about a minute.
- **Collector quality score.** Flag rate, retake rate and reviewer returns per collector. Reliable collectors' captures skip manual review unless a check is inconclusive; new or unreliable collectors are reviewed in full.
- **Review capacity.** If 5% of 2.4 million captures need a person, that is 120,000 reviews. At one minute per session of 60, it is manageable only with batch review and several reviewers per city.
- **Road setup.** Drawing 2,000 roads per city by hand is the slowest step. Importing road geometry from an open map source and letting a city manager correct it should be evaluated before the second city.

## 16. Keeping data fresh

A photo of a shop that closed last year is worse than no photo.

- **Re-survey interval.** Each road has `resurvey_after_days` (default 180). Overdue roads generate assignments automatically.
- **Consumer reports.** "Closed", "wrong name", "wrong photo", "wrong position". Several reports on one shop raise a targeted retake assignment.
- **Shop-owner claims (stage 3).** An owner claims a listing, is verified by the city manager, and can then correct the name, hours, phone and products. They cannot replace the verified shopfront photo; they can request a retake.
- **Detecting change.** When a re-survey capture's signboard text differs from the stored name, the capture goes to review instead of replacing the listing silently.

## 17. Privacy and legal

Required before a public launch, not after:

| Requirement | Design |
| --- | --- |
| Faces and number plates | Blurred in every public image (verification phase 2). Originals stay private. |
| Account deletion | `DELETE /me` removes profile, addresses, devices, favourites, saved places and tokens, and anonymises the user row. Required by app stores and expected under India's DPDP Act. |
| Takedown | A shop owner or a person in a photo can report it; a privacy report hides the image immediately pending review. |
| Consent | Terms and privacy acceptance is already recorded per version in `user_consents`. |
| Collector location data | GPS from captures is kept for the survey only; it is not a record of a collector's movements outside sessions. |
| Retention | Private originals of replaced captures are deleted after a fixed period (suggested 12 months). |

This is an engineering checklist, not legal advice. The policy wording and retention periods need a lawyer's review.

## 18. Cost drivers

Figures are rough, at list prices, and depend on the assumptions in section 1.1. They are here to show which costs matter, not to budget from.

| Driver | Rough size | Control |
| --- | --- | --- |
| Image delivery | A strip of 30 tiles at about 80 KB is 2.4 MB. 150,000 daily users opening five strips is about 1.8 TB a day, in the order of USD 5,000 a month. | Load 12 KB placeholders first and full tiles only for what is on screen; cache on the device; target under 600 KB per strip view, which cuts this by about four times. |
| Verification | 2.4 million captures for a first survey. Simple checks cost almost nothing; a cloud vision service charges per image. | Run cheap checks first and call the vision service only for captures that pass them. |
| Database | One writer and one reader, sized from load tests. | Caching keeps public reads off it entirely. |
| Storage | 2.4 million originals at about 3 MB is roughly 7 TB, plus variants. | Move originals of replaced captures to cheaper storage, then delete per the retention rule. |
| API containers | Small, because the CDN absorbs reads. | Autoscaling with a sensible maximum. |

A monthly budget alarm per service is part of stage 2.

## 19. Operations

| Area | Target |
| --- | --- |
| Availability | 99.9% for consumer reads. |
| Latency | Road strip under 300 ms and API under 500 ms at the 95th percentile. |
| Monitoring | Dashboards for request rate, errors, latency, queue depth and database load; alerts to a person on call. |
| Error tracking | Every unhandled error captured with request context, without personal data. |
| Backups | Aurora point-in-time recovery enabled; a restore is rehearsed every quarter. Current backup settings have not been checked and must be confirmed. |
| Recovery | Loss of one zone: automatic. Loss of the region: restore from backup, target under 4 hours with up to 5 minutes of data loss. |
| Load testing | Before each stage, at twice that stage's expected peak. |
| Security | Admin two-factor sign-in before staff accounts multiply; the existing audit log extended to reviewer and city-manager actions. |
| Releases | Automated tests, staging, then the existing canary rollout with automatic rollback. |

