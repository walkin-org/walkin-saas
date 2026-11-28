# 13 · Build Milestones & Workflow

**Project:** Walkin (called Bazaari / Street View in the product documents)

**Original planning baseline:** 25 October 2026 · **Stack updated:** 26 November 2026

**Status:** Execution plan; estimates and unresolved product choices require scheduling decisions.

**Current stack:** React Native mobile app · AWS-hosted REST backend · Aurora PostgreSQL.

**Next milestone:** BM0 — reproducible mobile and database foundation.

## 1. How to use this plan

Use this plan for implementation, verification and handoff. Documents 00–12 and the HTML prototype define the product requirements and earlier planning assumptions. Document 12 defines the current stack. Use the existing design and prototype flows for product behavior.

Use React Native for the mobile client, AWS-hosted HTTPS REST APIs, Aurora PostgreSQL for application data, and private S3 for media. Keep provider selection for sign-in, AI, push and telemetry tied to the feature requirements.

Workflow:

1. Select the earliest milestone whose prerequisites are satisfied.
2. Turn its tasks into issues using the template in section 8; assign one accountable owner per issue.
3. Deliver a complete slice: schema/policies → repository/service → UI → verification → evidence.
4. Demonstrate the exit gate before changing milestone status to Done.
5. Record decisions and blockers here. Follow [the change process](10_Change_Request_Process.md) for changes to agreed scope, budget, or delivery commitments.

## 2. Evidence and current state

| Area | Observed in the current repo | Next verification |
| --- | --- | --- |
| Existing catalog application | React web dashboard and Express server with staff and consumer catalog routes | Map the existing behavior and data to the mobile build before cutover |
| React Native mobile app | Product requirements and prototype | Verify Android and iOS setup, navigation, device integrations and a reproducible build |
| Authentication | Existing staff cookie and consumer bearer flows, with separate unified identity design | Confirm consumer sign-in providers and the relevant mobile API contract |
| Discovery | Existing storefront and directed-road catalog | Validate pilot market data, target search behavior and real-device maps |
| Database | Executable [PostgreSQL core](15_Unified_Database_Design.md), [feature layers](16_Feature_Database_Layers.md), and local verification tests | Approve pilot data and the legacy catalog mapping |
| AWS | Target deployment topology documented | Confirm environment ownership, AWS access, staging deployment and restore evidence |

**Status definitions:** Not started = no accepted milestone evidence; In progress = implementation exists but exit gate is incomplete; Blocked = named dependency prevents the next required step; Done = all exit criteria have evidence. A partial implementation is never a completed milestone.

## 3. Documentation reconciliation and decision gates

| Source | Planning implication |
| --- | --- |
| [00 · Source brief](00_Technical_Onboarding_Requirements.md), [01 · Kickoff](01_Project_Kickoff_Document.md) | Keep access ownership, pilot data, contacts and sign-off responsibilities. Use the AWS environment map for backend provisioning |
| [02 · FRD](02_Functional_Requirements_Document_(FRD).md) | Preserve A–F and global requirements as the product acceptance inventory; map every requirement to a milestone or an explicit decision |
| [03 · Onboarding](03_Technical_Onboarding_Checklist.md), [08 · Deliverables](08_Client_Deliverables_Checklist.md) | Track required access/data by the milestone it blocks. Google cloud services are needed only for chosen integrations |
| [04 · Architecture](04_System_Architecture_Document.md), [05 · APIs](05_API_Requirements_Document.md) | Map business capabilities to AWS-hosted REST routes and PostgreSQL tables. The consumer route list describes planned behavior |
| [06 · Timeline](06_Project_Timeline_&_Milestones.md) | Retain M0–M3 as reporting checkpoints. Rebaseline future work from present evidence; no automatic restart of the July calendar |
| [07 · Scope](07_Scope_&_Assumptions.md), [10 · Changes](10_Change_Request_Process.md) | Payments, fulfilment, owner portal and broad platform expansion stay outside the consumer MVP unless approved |
| [09 · UX](09_UX_Wireframes_(Current_HTML_Figma).md), [HTML prototype](bazaari-full-app_16.html) | Follow A1–E2 flow IDs. Actual HTML is inside `docs/`, despite older root-relative references |
| [11 · TRD](11_Technical_Requirements_Document_(TRD).md) | Carry forward measurable quality/security goals. Translate provider-specific requirements; don't add duplicate auth or token issuers |
| [12 · v2 roadmap](12_Production_Tech_Stack_(v2)_&_Roadmap.md) | Use the React Native, AWS and Aurora PostgreSQL stack. Unity, global 3D and real-time features follow their existing decision gates |

### Decision register

React Native, AWS and Aurora PostgreSQL are confirmed. The remaining choices below are working recommendations. Resolve a decision before starting its dependent work; independent milestones can continue.

| ID | Decision | Working recommendation | Accountable role / deadline |
| --- | --- | --- | --- |
| DEC-01 | Pilot city, market, dataset size and image rights | One bounded cluster; current Patna rows are demo fixtures, not validated production content | Product + data owner / BM2 |
| DEC-02 | Brand name and visual reconciliation | Walkin + current green/off-white; retain Bazaari IDs for traceability | Product + design / BM1 |
| DEC-03 | Required auth methods | Email and Google first; preserve FRD phone/Apple obligations until explicitly accepted or changed | Product + mobile/backend / BM1; provider access before implementation |
| DEC-04 | Rush/footfall source | Manual timestamped data with an Unknown/stale state until a real source exists; never present synthetic data as live | Product + data owner / BM3 |
| DEC-05 | Virtual walk rendering and capture ownership | Prototype one lane using stylized/photo or 360° nodes; confirm coverage/assets and device performance before committing | Product + rendering owner / before BM4 |
| DEC-06 | AI summary target and provider | One source-backed shop or market summary via a server function; provider selected after requirements/cost check | Product + backend / before BM7 |
| DEC-07 | Swiggy scope and authorized access | Hold integration until access and scope exist; propose redirect as the smallest option | Product + integration owner / before BM7 |
| DEC-08 | Optional features and platform commitments | Explicit Include/Defer decision for C4/Unity, shared collections, referrals, gamification, push and iOS | Product + delivery lead / before scheduling affected milestone |
| DEC-09 | React Native state, navigation and telemetry tools | Decide during app setup for the online API client | Mobile lead / BM1 |
| DEC-10 | Delivery capacity, owners and dates | Confirm named owners and estimates after BM0 and a street-view spike | Delivery lead + product / BM0 exit |

OTP length in the wireframe is a design assumption. Validate the selected SMS provider's actual contract before implementing the input. DOB, background tracking and precise location retention each need a product purpose; do not collect them simply because an old diagram contains them.

## 4. Milestone sequence and schedule

The 12-week sequence below is a proposed allocation of remaining work, not a delivery promise. Weeks begin after BM0 is accepted and delivery capacity, content supply, and rendering scope are agreed. BM0 has no fixed duration while environment and local build setup remain open. Re-estimate after BM4's rendering prototype; full custom 3D can materially change the schedule.

| Milestone | Proposed window | Depends on | Primary accountable role | Current status | Reporting checkpoint |
| --- | --- | --- | --- | --- | --- |
| BM0 · Reproducible foundation | Before W1 | Project access | Delivery + backend lead | Foundation work available; AWS staging and mobile build gates open | M0 |
| BM1 · App shell and identity | W1–2 | BM0 | Mobile lead | Planned for React Native | M1 |
| BM2 · Pilot data and domain model | W2–3 | BM0; auth identity contract from BM1 | Backend + data lead | Core PostgreSQL foundation available | M1 |
| BM3 · Discover, search and market map | W3–4 | BM1, BM2 | Mobile lead | Planned for React Native | M1 exit |
| BM4 · Virtual walk | W5–6 | BM3, DEC-05, usable scene assets | Rendering + mobile lead | Not started | M2 |
| BM5 · Shop, catalogue and basket | W6–7 | BM2; BM1 user identity | Mobile + backend lead | Not started | M2 |
| BM6 · Saved, profile and settings | W7–8 | BM1, BM2, BM5 entity contracts | Mobile + backend lead | Not started | M2 exit |
| BM7 · Summaries and selected integrations | W9 | BM3/BM5 content, DEC-06/07/08 | Backend/integration lead | Not started | M3 |
| BM8 · Hardening and release candidate | W10–11 | BM1–BM7 accepted or explicitly dispositioned | QA + engineering lead | Not started | M3 |
| BM9 · UAT, distribution and handover | W12 | BM8, accounts, signing, product acceptance | Delivery/release lead | Not started | M3 exit |

```mermaid
flowchart LR
  B0[BM0 Foundation] --> B1[BM1 Shell and auth]
  B0 --> B2[BM2 Data model]
  B1 --> B3[BM3 Discovery]
  B2 --> B3
  B3 --> B4[BM4 Virtual walk]
  B2 --> B5[BM5 Shop and basket]
  B1 --> B5
  B5 --> B6[BM6 Saved and account]
  B3 --> B7[BM7 AI and integrations]
  B5 --> B7
  B4 --> B8[BM8 Hardening]
  B6 --> B8
  B7 --> B8
  B8 --> B9[BM9 Release]
```

BM2 modeling may overlap BM1 once identity contracts are stable. BM5 can progress while the walk-through is built. Overlap requires available owners and agreed contracts; this document does not launch parallel agents or jobs.

## 5. Milestone work packages and exit gates

### BM0 — Make the foundation reproducible

**Outcome:** another developer can run the React Native app and run the PostgreSQL migrations on a local PostgreSQL server.

- [ ] BM0-01: Confirm AWS ownership and development/staging/production environments. Use the Aurora PostgreSQL writer endpoint in doc 12.
- [ ] BM0-02: Configure Node.js and the React Native Android/iOS toolchain. Record the package manager, pinned versions, dependency install and device build commands.
- [ ] BM0-03: Verify a clean PostgreSQL migration, a repeat run and the migration ledger. Define the legacy catalog import mapping before cutover.
- [ ] BM0-04: Verify Aurora backup and restore, writer endpoint access, and restricted S3 access in staging.
- [ ] BM0-05: Set up minimum mobile CI and environment configuration. Keep backend credentials in server-side secret storage.
- [ ] BM0-06: Assign owners and dates for the stack-specific product decisions.

**Exit evidence:** clean frontend dependency install, green checks, installable debug build, repeatable PostgreSQL setup and a documented AWS staging and recovery path.

### BM1 — App shell and complete identity flow

**Outcome:** a customer can create/sign into an account, return to a session, and navigate consistently.

- [ ] BM1-01: Build React Native theme, identity, data and location modules and the Home/Explore/Saved/Profile shell against the approved navigation flows.
- [ ] BM1-02: Complete email registration, confirmation, sign-in, password recovery, sign-out and expired-session handling against the selected backend-managed identity flow. Capture required terms/privacy acceptance and validate profile fields.
- [ ] BM1-03: Verify Google provider configuration and native callback on a device; implement/test Apple and phone OTP when required by DEC-03. Cover resend throttling, invalid/expired OTP, cancel and provider failures.
- [ ] BM1-04: Define user-scoped profile/preferences access and verify safe session persistence. Do not introduce separate application JWT issuance without a demonstrated need.

**Exit evidence:** real staging accounts complete each selected auth flow; restart restores expected session; sign-out clears private state; recovery link works; two-user profile isolation tests pass; tabs/back/deep links work. Stub tests alone do not close this milestone.

### BM2 — Pilot data and PostgreSQL domain model

**Outcome:** the pilot market has a coherent, repeatably importable dataset behind documented contracts.

- [ ] BM2-01: Approve a schema mapping from the existing catalog and approved pilot source data to markets and canonical shops. Recommended: preserve place IDs/coordinates, add explicit place type and market membership, and attach shop-specific details without a second conflicting location store. Final schema requires review before migration.
- [ ] BM2-02: Add market layout, categories, shop details/hours, products/images/prices, and timestamped rush records as needed; specify timezone, currency/minor-unit handling, uniqueness and foreign keys.
- [ ] BM2-03: Enforce tenant, ownership and role checks in the API for each protected resource. Index filter, join and ownership keys. Bound spatial search using validated coordinates, radii and result limits.
- [ ] BM2-04: Set up private Amazon S3 for approved media with bucket policies, file type and size controls, and signed URLs where required.
- [ ] BM2-05: Build idempotent CSV/Sheet import with dry-run validation, stable external IDs, duplicate/error report and image-rights inventory. Separate demo fixtures from validated pilot content.

**Exit evidence:** approved pilot counts recorded, import rerun creates no duplicates, coordinate and price samples verified, schema/contract examples documented, unauthorized writes rejected, media access follows policy. Fresh setup and upgraded baseline produce equivalent structures.

### BM3 — Discovery, search and market detail

**Outcome:** customers discover real markets/shops and enter a market map.

- [ ] BM3-01: Deliver Home greeting/location, nearby markets, categories, popular shops and agreed low-rush content; show source timestamp/Unknown for stale or unavailable rush data.
- [ ] BM3-02: Replace list-only filtering with bounded server-side search across agreed market/shop/product fields; add Open now, Under 3 km and Top rated filters backed by real data. Define pagination, tie-breaking and radius behavior.
- [ ] BM3-03: Build C1 market detail, shop count/distance/rush, MapLibre layout overlays, selected shop and walk entry. Map panning/search-area behavior must be explicit; current refresh uses the stored location center.
- [ ] BM3-04: Test permission denied/disabled/permanently denied, fallback location, empty data, network failure/retry, map tile failure and attribution. Select a production tile source and verify permitted usage before release.

**Exit evidence:** staging search/filter contract tests pass; map/list agree; changing location changes results; no full-table place fetch; real-device map renders and exposes the walk entry. **M1 checkpoint:** identity + real pilot discovery accepted.

### BM4 — Virtual market walk

**Outcome:** a customer moves through a pilot lane and enters the correct shop.

- [ ] BM4-01: Time-box a rendering prototype and decide DEC-05 using pilot coverage, licensed media, device memory, loading time and capture effort. Record go/no-go before full integration.
- [ ] BM4-02: Model scene nodes, heading, forward/left/right adjacency and shop anchors; keep scene manifests in PostgreSQL and owned assets in Amazon S3. Reject broken references and inaccessible scenes during import.
- [ ] BM4-03: Build heading/movement/context shop card, map → walk → shop → back navigation, loading/retry and unsupported/missing-scene fallback behind a renderer interface.
- [ ] BM4-04: If C4/Unity is included, track it as a separate bounded package: typed bridge, engine lifecycle/disposal, device/size budget, asset permissions and fallback. No implicit commitment to photorealistic global tiles.

**Exit evidence:** recorded device demo traverses agreed pilot nodes, opens correct shop IDs, returns to the same context, handles gaps and repeated entry without leaked resources. Capture scene-load timing against TRD targets. A static illustration does not satisfy movement acceptance.

### BM5 — Shop, product catalogue and basket

**Outcome:** customers browse a shop, add products, and review quantities/subtotal.

- [ ] BM5-01: Implement shop header/media, follow, categories, rating provenance, hours/open state, distance and catalogue segments. Display only sourced ratings and meaningful values.
- [ ] BM5-02: Build product grid/detail, images, prices/sale prices, badges and favorites with real backend fields.
- [ ] BM5-03: Deliver basket add/update/remove, sticky count/subtotal and basket screen; define multi-shop rules, unavailable items and price changes. Store server-synced user baskets with tested ownership and a selected local persistence strategy.
- [ ] BM5-04: Calculate basket amounts server-side from product data and scope the basket to the authenticated account.

**Exit evidence:** quantity/subtotal tests, persistence/restart tests and two-user basket isolation pass; changed/deleted products recover cleanly. Full checkout, payments, order creation and fulfilment remain outside MVP scope.

### BM6 — Saved places and account surfaces

**Outcome:** customers can save the journey and manage their account.

- [ ] BM6-01: Create/rename/delete collections; save/unsave places from market/shop views; persist item counts and restore on login. Use normalized membership records with uniqueness constraints.
- [ ] BM6-02: Private collections are owner-only. Add shared visibility and share links only if selected, with explicit read permissions and link revocation behavior.
- [ ] BM6-03: Deliver profile, settings, privacy/sharing preferences, help/about and sign-out; connect collection shortcuts. Provide account deletion/export workflow with server-side privilege checks and defined media/data cleanup.
- [ ] BM6-04: Resolve referrals/points/streaks/QR, addresses, order-history and payment-method entry points explicitly. Build agreed non-payment features or record approved deferrals; do not show invented orders, rewards or functional-looking dead ends.

**Exit evidence:** user A cannot access user B's private collections, profile, basket or media; account switch does not show previous cached data; save/un-save is consistent across screens; deletion/recovery scenarios are documented. **M2 checkpoint:** discover → map → walk → shop → basket → save demonstrated end to end.

### BM7 — AI and selected integrations

**Outcome:** source-backed summaries and approved external capabilities work without exposing credentials.

- [ ] BM7-01: Implement one AI summary target through the AWS-hosted backend; validate user, target and source access, constrain inputs/output, cache by target + source revision + prompt/model version, and apply quotas/timeouts/cost controls.
- [ ] BM7-02: Add contextual summary UI with loading, cached/fresh timestamps, unavailable/no-source fallback and clear generated-content labeling. Source text cannot grant tools or override server authorization.
- [ ] BM7-03: Implement Swiggy only after DEC-07: permitted API/deep-link flow, server-held credentials where required, error handling and fallback. No assumed inventory or ordering access.
- [ ] BM7-04: If push is selected, integrate FCM/APNs transport with PostgreSQL-backed per-user device registrations and preferences; test token rotation, sign-out cleanup, opt-out and notification deep links. Never include private content in broadly visible payloads.

**Exit evidence:** summary cache hit/miss and provider failure tests; inaccessible targets rejected; provider secrets absent from client/logs; budgets configured; selected integrations demonstrated using authorized access. Unselected items carry a documented disposition rather than being marked implemented.

### BM8 — Hardening and release candidate

**Outcome:** the integrated build is reliable, secure and measurable on representative devices.

- [ ] BM8-01: Run full A–F regression: empty states and network errors, loading timeouts, session expiry, reconnect, permissions, slow networks, app resume and back/deep-link navigation.
- [ ] BM8-02: Add repository/domain tests, React Native component coverage and signature-journey integration tests. Test API access as an anonymous request and as two users with distinct permissions.
- [ ] BM8-03: Measure agreed TRD goals: cold start ≤3 s; warm start ≤1.2 s; transition ≤300 ms; list ≥55 fps; read p95 ≤500 ms server-side; map ready ≤2 s on defined 4G profile; scene ready ≤3 s; uncached summary ≤5 s. Record device/network/sample size and deviations. Android install size ≤40 MB is a target requiring a separate budget if Unity is selected.
- [ ] BM8-04: Verify telemetry/crash reporting, symbol upload and alerts; target ≥99% crash-free sessions using an agreed beta observation window/sample size. Do not infer reliability from a small local test sample.
- [ ] BM8-05: Accessibility, text scaling, contrast, tap targets, reduced motion, externalized strings; security advisor review, dependency review, storage, API authorization and rate-limit tests, backup/restore drill and privacy/store disclosures.
- [ ] BM8-06: Verify final application IDs, release signing, per-environment endpoints, provider redirects and restricted external API keys. Audit location collection and remove unnecessary background permissions.

**Exit evidence:** release candidate artifact + test reports + performance/security disposition + restore evidence; no unresolved blocker/critical defects. Any unmet mandatory requirement needs an explicit acceptance/scope decision.

### BM9 — UAT, release and handover

**Outcome:** the accepted pilot build reaches the agreed store test track with an operable handover.

- [ ] BM9-01: Execute product UAT on staging against the FRD/TRD disposition matrix; record reviewer, build, case results, defects and acceptance.
- [ ] BM9-02: Produce signed Android App Bundle, store assets/listing/privacy disclosures and internal/closed-track release; iOS requires macOS/Xcode, signing/account access and its own device evidence.
- [ ] BM9-03: Record target environment, migrations/functions/storage changes and rollback plan; retain previous signed artifact. Rehearse backward-compatible database rollout and feature disablement; destructive rollback is never the default.
- [ ] BM9-04: Handover repository/docs, access ownership, deployment/runbook, monitoring, backup/restore, content import, billing limits and known issues; transfer secrets through approved secret storage.

**Exit evidence:** UAT sign-off, signed artifact identifier and store-track submission evidence, handover checklist and named operational owner. Store submission and public approval are separate outcomes. **M3 checkpoint:** accepted release candidate and completed handover.

## 6. AWS backend and PostgreSQL implementation map

These mappings capture the consumer roadmap. The [feature database layers](16_Feature_Database_Layers.md) describe the PostgreSQL persistence available for each feature. The [expanded SaaS API contract](../doc/unified/05-openapi.json) describes the separate SaaS surface.

| Capability | Delivery | Milestone |
| --- | --- | --- |
| Account, sign-in and settings | AWS-hosted identity endpoints, shared identity model and scoped consumer profile extensions | BM1 |
| Nearby discovery and search | Indexed PostgreSQL queries behind validated REST pagination and geographic bounds | BM2–BM3 |
| Market layouts and street scenes | PostgreSQL manifests, canonical shop links and S3 assets | BM2/BM4 |
| Shop products and baskets | Consumer extensions that reference canonical shops. Ownership, prices and sync validated by the backend | BM5 |
| Saved places and collections | PostgreSQL ownership and normalized junctions, enforced through the REST API | BM6 |
| AI, third-party and notifications | AWS-hosted backend handlers with server-side credentials, cached results, user preferences and quotas | BM7 |

## 7. How to deliver a build slice

### Application verification

Use the React Native project's locked dependencies and documented scripts for type checks, lint, tests and a reproducible Android or iOS build. Verify maps, permission prompts, authentication callbacks and network error recovery on a supported device.

### Database delivery and promotion

1. Verify local setup and rerun the PostgreSQL migrations with the [core migration command](15_Unified_Database_Design.md#migration).
2. Test clean setup, upgrade, tenant boundaries and current API behavior against PostgreSQL. Reconcile source data and stable identifiers before importing a legacy catalog.
3. Verify the AWS target, backup and migration ledger before applying the same migration bytes to staging and production under the deployment workflow. Apply migrations through the cluster writer endpoint with verified TLS.
4. Recheck integrity, access controls, idempotent retries and media links. Record version and restore evidence.

## 8. Work tracking and handoff contract

Use statuses **Backlog → Ready → In progress → Review → Verify → Done**; move to **Blocked** with a reason/owner and return to Ready when cleared. Keep one active milestone per implementation owner. A downstream issue becomes Ready only when its required contracts, data and decisions are available.

### Issue template

```text
ID/title: BMx-yy — observable outcome
Milestone / FRD / TRD IDs:
Accountable owner / reviewer:
Status:
Depends on (issue IDs / decisions / content):
Scope and affected app/database surfaces:
Acceptance criteria (including errors and denied access):
PostgreSQL migration / API authorization / S3 impact:
Verification commands and device scenarios:
Evidence (commit/PR, report, artifact, environment):
Remote approval required / approval evidence:
Rollout, compatibility and recovery:
Blocker / next action / owner:
```

### Definition of Ready

An issue has an owner, bounded scope, source requirement IDs, explicit dependencies, acceptance criteria, data/asset availability, and a reviewable contract. Unresolved integration access or rendering choices block only the dependent issues.

### Definition of Done

Implementation is reviewed; applicable checks and negative-access tests pass; device evidence exists for native behavior; migrations and code agree; no new undispositioned security findings; docs/contracts updated; target environment and artifact recorded. Remote changes require recorded approval and post-apply verification. Mock UI alone is not a completed integration.

### Milestone acceptance record

```text
Milestone / date / accepted build:
Owner / reviewer / product approver:
FRD and TRD items accepted:
Deferred items and explicit decision references:
Database project + migration versions:
Test / device / security / performance evidence:
Open defects and accepted limitations:
Rollback / recovery reference:
Decision: Accepted / Rework / Blocked
Next ready work item:
```

At each weekly review, update milestone status, evidence, unresolved decisions and dependencies. Report the next demonstrable user outcome rather than lines of code or estimated completion percentages.

## 9. Requirements coverage and release boundaries

| Requirement family | Delivery milestone | Acceptance disposition |
| --- | --- | --- |
| FRD G-01..07, G-10; TR-01..18 | BM0/BM1/BM3/BM7/BM8 | Preserve functional goals; provider/design/tooling replacements documented; rush and push gated |
| A1–A4 onboarding | BM1 | Full selected provider journeys; omitted FRD must-haves require explicit scope decision |
| B1/B2 discover/search | BM2/BM3 | Real dataset, bounded server queries, sourced rush/rating/hours |
| C1 market/map | BM2/BM3 | Real market membership and map entry |
| C2 virtual walk | BM4 | Navigable lane with correct shop anchors |
| C3 shop/catalogue/basket | BM5 | Browse → quantity/subtotal → persistent basket; no full checkout |
| C4 building / TR-09a, TR-85..88 | BM4 optional package | Explicit Include/Defer; Unity/global tiles are not automatic release blockers |
| D1 collections | BM6 | Private saved collections; shared capability explicitly dispositioned |
| E1/E2 profile/settings | BM6 | Working account/privacy/support; referrals/rewards/payment/order affordances resolved explicitly |
| F-01..04 AI | BM7 | One accepted source-backed summary target and failure behavior |
| H integrations | BM7 conditional | Authorized scope or documented deferral |
| I roles | BM2/BM8 | Customer access + controlled admin ingestion; owner/admin self-service remains Phase 2 |
| J NFR; TR-20..77, TR-90..123 | BM0 through BM9 | Platform, data, reliability, privacy, security, test and release evidence; provider-specific contracts translated to the AWS-hosted API and Aurora PostgreSQL |
| TR-80..84, TR-130..138 | BM3/BM4/BM7/BM8 | Integration decisions, cost controls, coverage/fallback and platform risks explicitly tested/dispositioned |

At BM8, expand this family-level map into a per-requirement checklist covering **every FRD/TRD M item** with Pass / Fail / Approved change and an evidence link. This document is not a waiver of legacy mandatory requirements.

**Full MVP acceptance:** real selected onboarding → discover → market map → navigable walk → shop → basket → save; profile/settings and agreed AI summary; security/quality evidence; UAT acceptance; signed store-track submission. A map-only demo is an earlier checkpoint.

**Separate future work:** payments/fulfilment, owner/admin portals, review authoring beyond agreed scope, multi-city scaling, background social tracking/chat, AR, digital twins, custom modeled worlds and global 3D streaming. Any promotion into MVP follows the existing change process.

## 10. Immediate ready queue

1. BM0-02: restore reproducible Android tooling and local database seed/setup path.
2. BM0-03: verify the local PostgreSQL migration ledger and review legacy import inputs.
3. BM0-04: verify AWS staging storage, Aurora backup and restore and API authorization.
4. BM0-01/05: designate environments and establish minimum CI; document backup/restore responsibilities.
5. Resolve DEC-01/02/03/09/10; create BM1/BM2 issues with named owners and accepted contracts.
6. Resolve DEC-05 and obtain pilot scene assets before committing to the walk-through delivery estimate.

These are planned tasks. Creating this document does not authorize or execute remote schema, hosting, account, billing or release changes.
