# 11 · Technical Requirements Document (TRD)

**Project:** Bazaari · **Platform:** React Native (Android + iOS) · **Version:** 1.0 · **Date:** 2026-07-03
**Relationship to other docs:** The **FRD (`02`)** defines *what* the app does; the **Architecture doc (`04`)** defines the *structure*; this **TRD defines the technical requirements, standards, constraints and acceptance thresholds** the build must meet. Requirement IDs are prefixed `TR-`.

Priority: **M** = MVP mandatory · **S** = should-have · **C** = could/Phase-2.

---

## 1. Technology Stack (mandated)

| Layer | Requirement | ID | Pri |
| --- | --- | --- | --- |
| Client framework | React Native for Android and iOS | TR-01 | M |
| Toolchain versions | Pin Node.js and the supported React Native/Expo versions. Commit the package manager lockfile. | TR-02 | M |
| State management | Use one state management pattern selected during app setup | TR-03 | M |
| Navigation | React Native navigation with named routes and deep links for street-view/shop entry | TR-04 | M |
| Networking | REST client with auth, bounded retries, redacted logging and timeouts | TR-05 | M |
| Serialization | Typed data contracts and runtime validation of API payloads | TR-06 | M |
| Data persistence | Server-side PostgreSQL for basket and saved data | TR-07 | M |
| Secure storage | Platform-backed secure storage for tokens and keys | TR-08 | M |
| Maps (2D) | React Native mapping integration for the selected Maps features | TR-09 | M |
| 3D map engine | **Unity** (Unity-as-a-Library) + **Cesium for Unity** streaming **Google Photorealistic 3D Tiles**, embedded through a native React Native bridge. Unreal + Cesium for Unreal = documented fallback only | TR-09a | S |
| Media | React Native-compatible image loading and disk caching | TR-10 | M |
| Backend | **AWS-hosted REST API**. Keep API and domain logic modular. | TR-11 | M |
| Database | **Amazon Aurora PostgreSQL** through the cluster writer endpoint. | TR-12 | M |
| Cache / presence | Backend-managed sessions, rate limiting and cached queries. Evaluate a Redis-backed cache or presence layer when required. | TR-12a | M |
| Search | Indexed PostgreSQL queries for pilot geo and text search. Evaluate OpenSearch for measured search needs. | TR-12b | S |
| Real-time | WebSockets and Socket.IO are candidates for approved real-time features, with Redis Pub/Sub when needed | TR-12c | S |
| Object storage | Private Amazon S3 for images, 360° scenes and other media | TR-13 | M |
| Auth | Backend-managed identity and selected provider integrations for phone/OTP, Google, Apple and email | TR-14 | M |
| AI | Selected AI provider through an AWS-hosted server-side proxy. Gemini remains a candidate. | TR-15 | M |
| Push | Firebase Cloud Messaging (FCM) + APNs | TR-16 | S |
| Analytics/Crash | Firebase Analytics + Crashlytics + **Sentry** | TR-17 | M |
| CI/CD tooling | GitHub Actions + **Fastlane** + **Docker** (Terraform IaC = future) | TR-18 | M |

> No new third-party dependency is added without lead approval; each must be licence-checked (permissive only) and actively maintained.

---

## 2. Platform & Device Support

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-20 | **Android:** min SDK 24 (Android 7.0), target latest stable SDK. | M |
| TR-21 | **iOS:** min iOS 14, target latest stable (only if Apple account provided). | S |
| TR-22 | Phone form factor, portrait-first; graceful on 360–430 dp widths (wireframe baseline 320–430). | M |
| TR-23 | Support both light rendering and the app's paper theme; respect OS reduced-motion. | S |
| TR-24 | Reference test devices: 1 low-end (2–3 GB RAM) + 1 mid + 1 recent iOS device. | M |

---

## 3. Performance Requirements (measurable)

| ID | Metric | Target | Pri |
| --- | --- | --- | --- |
| TR-30 | Cold start to first frame (mid-range Android) | ≤ 3.0 s | M |
| TR-31 | Warm start | ≤ 1.2 s | M |
| TR-32 | Screen transition | ≤ 300 ms | M |
| TR-33 | List scroll (Home, products) | ≥ 55 fps, jank-free | M |
| TR-34 | API p95 latency (read endpoints) | ≤ 500 ms server-side | M |
| TR-35 | Bird's-eye map interactive | ≤ 2 s to interactive on 4G | M |
| TR-36 | Street-view scene ready | ≤ 3 s (assets lazy-loaded/cached) | M |
| TR-37 | AI summary (cache miss) | ≤ 5 s, with loading state; cache hit instant | M |
| TR-38 | App install size (Android, split ABIs) | ≤ 40 MB target | S |
| TR-39 | Image payloads | Served resized/compressed (WebP where possible) via CDN | M |

---

## 4. Reliability & Error Handling

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-40 | Crash-free sessions ≥ 99% at release (Crashlytics). | M |
| TR-41 | Every network call has timeout, retry-with-backoff (idempotent GETs), and a typed failure. | M |
| TR-42 | Every list/detail screen defines **loading / empty / network error** states. | M |
| TR-43 | The online API preserves the basket and saved items across sessions. Retry failed requests after connectivity returns. | S |
| TR-44 | No unhandled exceptions surface raw to the user; friendly messages + retry. | M |
| TR-45 | Global error boundary + structured logging (no PII in logs). | M |

---

## 5. Security Requirements

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-50 | All traffic HTTPS/TLS 1.2+; no cleartext. | M |
| TR-51 | Validate the service's authenticated session or token on protected calls. Preserve OAuth provider flows and enforce RBAC and resource ownership in the AWS-hosted API. | M |
| TR-51a | Encryption in transit (TLS) **and at rest** (Aurora storage and S3); manage secrets through AWS Secrets Manager. | M |
| TR-52 | Tokens/secrets only in secure storage; never in source, logs, or analytics. | M |
| TR-53 | Google Maps/API keys restricted (Android package+SHA, iOS bundle id, backend referrer/IP) and per-environment. | M |
| TR-54 | Third-party credentials (Swiggy, SMS, AI provider) held server-side only; never shipped in the client. | M |
| TR-55 | Input validation & output encoding on all API boundaries; parameterised queries. | M |
| TR-56 | Rate limiting + per-user throttling on public endpoints. | S |
| TR-57 | Dependency & container vulnerability scanning in CI. | S |
| TR-58 | Certificate/root-integrity checks considered for release builds (optional pinning). | C |

---

## 6. Privacy & Compliance

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-60 | Collect minimum PII (name, email, phone, DOB, coarse location). | M |
| TR-61 | Consent captured at registration (terms/privacy); records retained. | M |
| TR-62 | Location permission requested with rationale; app functions (degraded) if denied. | M |
| TR-63 | Account deletion + data export path (DPDP/GDPR-aware). | S |
| TR-64 | Store-listing data-safety / privacy declarations prepared for Play/App Store. | M |

---

## 7. Data & API Technical Requirements

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-70 | REST/JSON, versioned `/v1`; contract published as OpenAPI + Postman. | M |
| TR-71 | Cursor pagination (`cursor`,`limit`) on all list endpoints. | M |
| TR-72 | `rushLevel` enum `LOW|MILD|BUSY`; distances server-computed (km + optional ETA). | M |
| TR-73 | ETag / `Cache-Control` on read-heavy endpoints; AI summaries cached in `summaries`. | M |
| TR-74 | Standard error envelope `{ error: { code, message } }`; documented codes. | M |
| TR-75 | Data ingestion: idempotent import of shops/products/coordinates from client CSV/Sheet template; geocoding fallback via Geocoding API. | M |
| TR-76 | Media stored in GCS with deterministic paths; served via CDN with cache headers. | M |
| TR-77 | Backward-compatible changes only within a major API version. | M |

---

## 8. Third-Party / Integration Requirements

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-80 | Google Maps Platform APIs enabled + billing: Maps SDK, Places, Geocoding, Directions, Street View (Street View only if Clarification C = Google SV). | M |
| TR-81 | Street-view/3D implementation abstracted behind an interface so the rendering approach (Google SV / 360° / stylized / custom 3D / **game-engine 3D map**) can change without touching UI/controls. | M |
| TR-85 | **3D map engine:** render the real 3D map (C1 fly-in) and 3D building (C4) with **Unity + Cesium for Unity streaming Google Photorealistic 3D Tiles (Map Tiles API)**, embedded in React Native via **Unity as a Library** and a native bridge. Legacy Google "Maps SDK for Unity" is deprecated and must not be used. | S |
| TR-86 | React Native and Unity communicate over a typed native bridge (camera pose, target lat/lng, selected shop out; tap/selection events back). Unity view is instantiated only for 3D surfaces and disposed on exit to free GPU/memory. | S |
| TR-87 | Bazaari overlays (shop pins, route, YOU marker, labels) are positioned onto the 3D tiles by geo-coordinate from `/markets/{id}/map`. | S |
| TR-88 | The Unity module is built, versioned and tested independently, then integrated into the React Native Android/iOS builds in CI. | S |
| TR-82 | Swiggy Instamart calls proxied server-side; scope per Clarification D (recommended MVP: discovery / checkout redirect). | S |
| TR-83 | OTP via the selected identity or SMS provider behind a common interface. | M |
| TR-84 | Billing alerts configured on Maps Platform, AWS and the selected AI provider to cap runaway cost. | M |

---

## 9. Code Quality & Engineering Standards

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-90 | React Native type checks, lint and formatting checks run in CI. | M |
| TR-91 | Layered architecture (presentation → domain → data); keep business logic outside UI components. | M |
| TR-92 | Feature-first module layout mirroring wireframe groups (onboarding/discover/market/streetview/shop/building3d/saved/profile/settings + core). | M |
| TR-93 | All UI built from the shared design-system components (theme tokens from wireframe). | M |
| TR-94 | Use React Native build profiles for dev/stg/prod and inject environment-specific endpoints and public configuration. | M |
| TR-95 | Conventional commits; PRs require green CI + ≥1 review before merge to `develop`. | M |
| TR-96 | Strings externalised (l10n-ready), English at MVP. | S |

---

## 10. Testing & Quality Assurance

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-100 | Unit tests for domain/use-cases & repositories; target ≥ 60% coverage on business logic. | M |
| TR-101 | Component tests for key screens (onboarding, home, shop, basket). | S |
| TR-102 | Integration/E2E test of the signature journey (onboard → map → street view → shop → basket → save). | S |
| TR-103 | Manual regression pack across A–F before each milestone build. | M |
| TR-104 | Backend contract tests against the OpenAPI spec. | S |
| TR-105 | Performance smoke test against §3 targets before release. | M |
| TR-106 | Accessibility pass: focus states, tap-target sizes, contrast, reduced-motion. | S |

---

## 11. Build, Release & CI/CD

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-110 | GitHub Actions CI: analyze → test → build on every PR to `develop`. | M |
| TR-111 | Three build profiles (dev/stg/prod) with distinct app IDs, API bases and selected provider configuration. | M |
| TR-112 | Staging builds auto-distributed via Firebase App Distribution (Android) / TestFlight (iOS). | M |
| TR-113 | Release build: Android App Bundle (signed, R8/ProGuard shrinking); iOS signed archive. | M |
| TR-114 | Version scheme `MAJOR.MINOR.PATCH+build`; changelog per release. | M |
| TR-115 | Use AWS Secrets Manager and GitHub Actions secrets for credentials. | M |
| TR-116 | Rollback plan: keep previous signed artifact; staged rollout on Play track. | S |

---

## 12. Observability

| ID | Requirement | Pri |
| --- | --- | --- |
| TR-120 | Analytics events on key funnels: onboarding steps, market open, walk-in, shop open, add-to-basket, summarise, save, refer. | M |
| TR-121 | Crashlytics + **Sentry** with symbol/dSYM upload in CI for readable stack traces. | M |
| TR-122 | Backend: Cloud Monitoring dashboards + alerts on error rate, p95 latency, quota. | M |
| TR-123 | Correlation/request IDs propagated client → API for traceable debugging. | S |

---

## 13. Technical Constraints & Risks

| ID | Constraint / Risk | Handling |
| --- | --- | --- |
| TR-130 | Street-view approach (Clarification C) is undecided and materially changes effort/infra. | Interface abstraction (TR-81); decision locked by end of Month 1. |
| TR-131 | Google Street View may lack coverage for indoor/narrow bazaar lanes. | Fallback to stylized/360° imagery per shop. |
| TR-132 | Maps, AWS and AI provider usage cost. | Caching (TR-73), billing alerts (TR-84), single AI target. |
| TR-133 | Pilot data quality/completeness. | Ingestion template + geocoding fallback (TR-75). |
| TR-134 | Payments/checkout excluded from MVP. | Basket + optional redirect only; full payments = Phase 2 CR. |
| TR-135 | iOS delivery depends on client Apple account. | Android-first; iOS follows if account/time allow. |
| TR-136 | **Unity 3D engine adds install size, build complexity and GPU/network demand.** | Ship as isolated/on-demand module behind the abstraction (TR-81/85); split ABIs + IL2CPP stripping; **2D/stylized fallback** on low-end devices or poor connectivity; deferrable without blocking the 2D-first MVP. |
| TR-137 | **Photorealistic 3D Tiles (Map Tiles API) usage cost** billed per session. | Billing alerts, session caching/limits, restricted API key. |
| TR-138 | Photorealistic 3D coverage varies by area and is city/building-level (not indoor bazaar lanes). | Use engine for city/market fly-in + 3D buildings; keep stylized/360° for indoor lane walk-through. |

---

## 14. Technical Acceptance Criteria (release gate)
A build is technically acceptable when: all **M** requirements above are met; §3 performance targets and §4 crash-free ≥99% are demonstrated on the reference devices; §5 security items pass review; CI is green with lint/tests; the signature journey passes E2E on staging; and the OpenAPI contract matches the deployed API. Traceability: every `TR-` links to an FRD requirement and/or an architecture component in `04_System_Architecture_Document.md`.
