# Road strip pilot review

**Decision:** Keep the one-market pilot. Split the proposed migration and keep real captures private until the publication and withdrawal tests below pass.

This review covers revision 2 of the [capture plan](17_Road_Strip_Capture_and_Verification_Plan.pdf) against backend commit `440f31d`. Page numbers refer to that revision. Findings concern the proposed design. The proposed tables are not deployed by this review.

## What the database allowed

I applied migrations 001–006 to an empty, disposable PGlite database. I then ran the SQL blocks from the companion Markdown through the statement preceding `CREATE EXTENSION`. The following inserts and updates **succeeded** at the database layer. No production data was used. These are missing invariants in the proposal, not findings about the availability of HTTP endpoints.

| Counterexample | Why it matters | Required behavior |
|---|---|---|
| A consumer with no assignment owned a collector session. | An assignment can be cancelled or moved while a device is offline. | Bind the session to an assignment and its revision. Check collector identity, side, road and assignment state at start, sync and finish. Quarantine conflicting offline work for review. |
| A gap and a shop occupied the same session sequence as independent originals. | The server cannot distinguish a duplicate, a retake and a real second shop. | Give each observation a stable slot unique within the session. Keep retries and retakes as separate attempts under the slot. |
| Shop B on the right linked to shop A’s pending left-side capture. B was a draft marked live at 120 m on a 30 m road. | Reading only the live flag could show the wrong shop, side and image. | Check the relationship and publication conditions in one transaction. Reject invalid positions. |
| A verified gap became a frontage’s current capture. A different verified capture had no image, no checks and replaced itself. | A verified label alone cannot prove a photo exists or that a retake is valid. | Exclude gaps from photo states. Require an immutable original, decisions and ready derivatives before publication. Only allow a retake to reference an earlier attempt on the same slot. |

**Migration compatibility (pp. 9–13, 17, 22).** The default local engine stopped at `pg_trgm`. With that extension registered, PostGIS was unavailable. In a separate run with `pg_trgm` installed in `public`, the proposed unqualified `gin_trgm_ops` failed with PostgreSQL error 42704 under the runner’s `pg_catalog` search path. The same index using `public.gin_trgm_ops` succeeded. Check the actual extension schemas in staging and qualify extension types, functions and operator classes. Keep optional search DDL outside the mandatory pilot path. Test it on PostgreSQL with the target extensions. This local result makes no claim about which extensions are installed on Aurora.

## Four conditions for publishing a strip

### 1. Bind the decision to the exact bytes (pp. 4, 8, 15–17)

The current storefront API decodes and re-encodes uploads. A direct upload bypasses that step. Existing storage uses `storefronts/<uuid>`, while this plan introduces a separate `captures/` namespace. Grant access separately. Preserve the old route’s authorization and avoid exposing originals through the CDN.

- Bind a server-issued object key to one collector, assignment, capture and attempt. Record expected byte length and checksum. Use a conditional first write or freeze a specific S3 version, then verify the actual checksum and size. A retry with different content must create a new attempt. [S3 presigned URLs can be reused before expiry](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html).
- A worker must decode bounded input, validate dimensions and actual format, normalize rotation, strip metadata and redact private content before generating any publishable size. Apply the same policy to thumbnails. Keep a record of the input version, processing version, rule configuration and reviewer.
- Separate quality approval from permission to publish. An administrator may correct a quality decision. A quality override must never skip privacy review. Until safe derivatives exist, use synthetic examples or an authenticated private pilot. A hard-to-guess public URL is insufficient.

### 2. Make offline sync recoverable (pp. 5–8, 10–11, 15)

Create client IDs for sessions as well as captures. Bind each ID to its owner and request contents. Return the original result on an identical retry and a conflict when the same ID carries different data. Permit a fresh URL for an expired upload without duplicating the observation.

A finish request should declare the expected slots and their kinds. Return missing attempts if finish arrives before photos. Gaps need no S3 upload. Freeze the submitted revision before measuring order. Reordering creates a new revision and invalidates position checks that used the old sequence.

Commit the pending state and a durable queue event in the same database transaction. Send the event from an outbox, retry delivery, and deduplicate worker results and notifications by attempt and processing revision. A stale worker must never undo a withdrawal or a newer human decision. Distinguish transient processing failures from photos that actually need a retake. [AWS transactional outbox guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

### 3. Publish one consistent survey (pp. 5–7, 9–10, 15, 20)

- Keep permanent shop and frontage IDs separate from display rank. A new shop inserted between L1 and L2 must not inherit the previous L2’s history. Use a revision-specific list of slots so the live and proposed surveys can coexist. A corner shop can have multiple frontages.
- Match each observation to a frontage or request a human match. Explicitly classify missing, closed, moved and newly opened shops. A gap is not proof of closure. Never replace a complete side with a partially synced survey.
- Use a versioned, directed road path from day one. Resolve bends and parallel lanes using sequence and anchors. Flag ambiguous positions. The distance between photo locations includes gaps and may span multiple shops. Store this spacing separately from measured frontage width. Leave width unknown when it cannot be established, particularly for the last shop.
- Enforce that a current capture belongs to the same frontage, for example with a composite foreign key to a unique pair of frontage and capture IDs. Validate the shop, market, side, survey revision, capture kind, decision and privacy clearance before switching the live pointer. Never rely on a separately writable `is_live` alone.
- Build all immutable pages and image variants first. Store the expected previous revision and switch one manifest pointer per road transactionally. Use the same revision type in SQL and JSON. Reject stale workers and pin both sides and every page to the same manifest. Keep the last good manifest on any partial failure.

### 4. Prove withdrawal works (pp. 16, 20, 23)

Reports currently identify a road or shop. Also identify the offending capture and derivative revision. A privacy hold must prevent republication by a queued job. Remove affected derivatives at the origin, rebuild the manifest, invalidate affected CDN paths, and test previously issued URLs. Keep originals outside the distribution. [CloudFront invalidation guidance](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Invalidation.html).

A one-year device cache conflicts with an immediate takedown promise. Define separate limits for CDN and device caching, including revalidation on reconnect. State the time in which online clients must stop seeing withdrawn content. Previously downloaded copies cannot be recalled by the server. Track GPS and original-photo deletion independently, including retained object versions.

## Migration and release sequence

1. **Baseline.** Inventory actual identities, photos, storage keys, roads, assignments and existing API clients. Page 2 assumes no backfill, but page 11 calls for moving a storefront. Reconcile counts and owners on a staging copy. Archive the reconciliation results before retiring anything.
2. **Additive capture migration.** Add road geometry, assignments, sessions, observations, immutable attempts and review records. Keep existing identity, session and storefront paths working. Do not modify the checksummed migrations 001–006. Separate the privileges of collectors, reviewers, publishers and workers. Test that every operation checks market scope, including bulk decisions.
3. **Private pilot.** Walk both sides of a bent road with an adjacent lane, identical shutters, a corner shop, a gap, an upstairs unit and a retake. Record ground truth independently. Test offline start, app restart, expired uploads, finish-before-upload, cancellation, duplicate queue deliveries and a worker crash after commit. Do not make duplicate hash similarity alone a hard rejection for repeated storefronts.
4. **Controlled release.** Require zero unapproved or unredacted images in the test corpus, including old mobile routes and direct image URLs. Confirm the last good strip survives a failed publish. Verify a privacy report against an already cached image. Measure ordering errors, false accepts, false flags, retake success and reviewer time before fixing automation thresholds.
5. **Separate identity and search projects.** Existing staff and mobile sessions, ownership, invitations and reset tokens depend on the current account model. Map identities by stable ID and resolve conflicts rather than linking by email. Preserve the existing tests for immediate revocation or explicitly agree on a changed policy. Add reviewer roles and test them. A role check constraint alone creates no role rows. Update discovery queries using `shops.road_id` and `order_in_map` before removing either field. Retain rollback compatibility through a full release.

## Numbers to measure before scaling

- **Review workload (p. 22).** At 5% flags, 2.4 million photos produce 120,000 flagged photos. If flags were independent across 60-photo sessions, about 95.4% of the 40,000 sessions would have a flag. At one minute per affected session that is about 636 hours, before retakes or detailed review. Measure the actual distribution and minutes per flagged photo.
- **Transfer budget (pp. 18, 23).** Thirty 12 KB placeholders consume 360 KB. Three additional 80 KB tiles reach 600 KB before JSON and headers. At 60 placeholders per side, the placeholders alone cost 720 KB per side. Fetch only the visible window and measure cold and warm views separately.
- **Load and recovery (pp. 1, 18, 20–24).** Getting from 1,500 to under 200 origin requests per second requires more than 86.7% of requests to avoid the origin. Measure by route and test cold caches and busy write periods. Treat the four-hour regional recovery and five-minute data-loss limits as unproven until a second-region restore includes PostgreSQL, image versions and publication manifests.

