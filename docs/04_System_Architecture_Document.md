# 04 · System Architecture Document

**Project:** Bazaari · **Version:** 1.0 · **Date:** 2026-07-03
**Current stack:** React Native mobile app · AWS-hosted REST backend · Aurora PostgreSQL. See the [production stack](12_Production_Tech_Stack_(v2)_&_Roadmap.md).

---

## 1. Architecture Overview

Bazaari is a mobile-first market discovery application. The React Native app calls an HTTPS REST backend hosted on AWS for data, identity, media access, AI summaries and third-party integrations. Google Maps Platform powers the selected maps and street-view capabilities.

```text
React Native mobile app ── HTTPS/REST ── AWS backend API
                                               ├── Amazon Aurora PostgreSQL
                                               ├── Private Amazon S3 media
                                               └── Approved maps, AI and external APIs
```

## 2. Client Architecture (React Native)

Keep presentation, domain and data modules separate. Use the API for application state and platform-backed secure storage for credentials.

| Concern | Design |
| --- | --- |
| Navigation | Maintain named routes and deep links for market, street-view and shop entry. |
| Networking | Typed REST requests with timeouts, authentication and bounded retries. |
| Maps and street view | Use the selected React Native mapping integration and the rendering decision in §5. |
| Media | Load and cache rights-cleared images and scenes from approved media URLs. |

**Module map:** `onboarding/` (A), `discover/` (B), `market/`, `streetview/`, `shop/`, and `building3d/` (C), `saved/` (D), `profile/` and `settings/` (E), with shared `core/` and `ai/` modules.

---

## 3. Backend Architecture

**Hosting:** The AWS backend connects to the Aurora PostgreSQL cluster writer endpoint over verified TLS. Use private Amazon S3 for images, 360° scenes and other media. [Aurora writer endpoint](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Aurora.Endpoints.Cluster.html), [Aurora PostgreSQL TLS](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/AuroraPostgreSQL.Security.html).

**Responsibilities:**
- Provide REST endpoints for markets, shops, products, categories, collections, search and referrals.
- Authenticate protected requests and enforce customer ownership, tenant membership and project permissions where applicable.
- Keep AI summary assembly, caching, Swiggy integration and provider credentials on the server.
- Validate and import approved shop, product, map and media data.

The unified design keeps independent SaaS and mobile Node.js APIs on AWS with a common canonical shop model. The consumer-facing API can expose a published catalog projection of those shops under the access controls specified for the consumer app.

---

## 4. Data Model (logical)

The central database is **Amazon Aurora PostgreSQL**. Use the [unified database foundation](15_Unified_Database_Design.md) and its [feature database layers](16_Feature_Database_Layers.md). The table below captures the broader logical product requirements.

| Table | Key fields |
| --- | --- |
| `users` | id, name, email, phone, dob, city, avatar, points, streak, referralCode |
| `markets` | id, name, area, city, lat, lng, shopCount, rushLevel, geojson (bird's-eye layout) |
| `shops` | id, marketId, name, category[], stallNo, rating, reviewCount, priceLevel, hours, lat, lng, coverUrl, avatarUrl, followers |
| `products` | id, shopId, name, subtitle, category, price, salePrice, images[], badges[] |
| `categories` | id, name, icon, color |
| `collections` | id, userId, title, visibility(private/shared), placeIds[] |
| `saved` | userId, placeId, type(shop/market) |
| `reviews` | id, shopId, userId, rating, text (feeds AI summariser if that target chosen) |
| `basket` | userId, items[{productId, qty}] |
| `summaries` | targetType, targetId, text, generatedAt (AI cache) |
| `footfall` | marketId/shopId, level, updatedAt (Clarification B source) |

---

## 5. Street-View / Virtual Experience (Clarification C)

The wireframe renders a **stylized first-person walk-through** (C2) and a **3D building** (C4). Final approach is a client decision with different infra:

| Option | Client impl. | Infra impact |
| --- | --- | --- |
| **Google Street View** | Street View Tiles/Static API, panorama IDs per location | Requires Street View API + billing; least content effort |
| **360° Photography** | Custom-shot panoramas rendered in a pano viewer | Amazon S3 buckets + capture pipeline; content ops |
| **Stylized experience** | CSS/3D-style scene as in wireframe with real shopfront images | Storage for façade images; lightest infra |
| **Custom 3D environment** | 3D models (glTF) rendered on device | Highest effort; likely Phase 2 |
| **Real 3D map (game engine)** | **Unity / Unreal** streaming **Google Photorealistic 3D Tiles** (Map Tiles API) via Cesium, embedded in React Native | Highest fidelity; requires Map Tiles API + engine module (see §5A) |

**MVP recommendation (unless client directs otherwise):** stylized/360° hybrid using real shopfront imagery per shop (matches wireframe fidelity, avoids Street View coverage gaps for indoor bazaars). Confirmed at Clarification C. If the client wants a **true photorealistic 3D map/city fly-in and 3D building** (as hinted by the wireframe's C1 bird's-eye and C4 3D building), the recommended path is the **game-engine module in §5A** — delivered as a focused, optional module so it does not block the 2D-first MVP flow.

---

## 5A. 3D Map Engine (Unity / Unreal + Google Photorealistic 3D Tiles)

To render a **real 3D version of the map** — a photorealistic city/market fly-over and rotatable 3D buildings — Bazaari adds an optional **game-engine rendering module** that streams Google's **Photorealistic 3D Tiles** (glTF 3D tiles served by the **Map Tiles API**, part of Google Maps Platform) and embeds the rendered view inside the React Native app.

### Engine choice — Unity (recommended) vs Unreal

| Factor | **Unity (recommended)** | Unreal Engine |
| --- | --- | --- |
| React Native embedding | Evaluate **Unity as a Library (UaaL)** with a native React Native bridge | Evaluate a separate native integration if required |
| Google 3D Tiles | **Cesium for Unity** streams Photorealistic 3D Tiles (official path) | **Cesium for Unreal** (also supported) |
| Mobile footprint | Moderate runtime add (~tens of MB); tuneable | Large binaries; heavier on mid-range phones |
| Team/tooling | Broader mobile talent, faster iteration | Best for high-end/standalone, not embedded mobile |
| Verdict | **Candidate for the React Native app** | Reserve for a future high-fidelity/standalone build |

> **Decision:** Use **Unity + Cesium for Unity + Google Photorealistic 3D Tiles**, embedded into React Native through **Unity as a Library** and a native bridge. Unreal + Cesium for Unreal is documented as a fallback for a future, higher-fidelity or standalone experience but is **not** recommended for the embedded mobile MVP.
>
> Note: Google's legacy "Maps SDK for Unity" (Semantic/gaming tiles) is **deprecated** — do **not** use it. The current, supported route is **Photorealistic 3D Tiles via the Map Tiles API rendered through Cesium**.

### How it fits the architecture

```
React Native app (screens A–E)
   │  native Unity view  ── typed React Native bridge (camera pose, tap, shop focus)
   ▼
Unity module (Unity as a Library)
   │  Cesium for Unity  →  Google Map Tiles API (Photorealistic 3D Tiles, glTF)
   │  overlays: shop pins/labels, route line, "YOU" marker (from /markets/{id}/map)
   ▼
Rendered 3D scene  →  C1 (3D bird's-eye/fly-in)  &  C4 (3D building)
```

- The Unity view is opened only for the **3D map (C1 fly-in)** and **3D building (C4)** surfaces; the other screens use React Native.
- The typed React Native bridge sends the target coordinates, camera pose and selected shop to Unity and returns tap and selection events.
- Bazaari's own overlays (shop anchors, route, labels) are drawn in Unity from the existing `/markets/{id}/map` and `/markets/{id}/streetview` data, positioned onto the 3D tiles by geo-coordinate.
- The 3D-tiles API key is **restricted** and the tile session is brokered so quota/cost is controlled.

### Integration approach behind the abstraction

The engine sits **behind the same street-view/3D interface** used by the stylized and Street-View options (see TRD `TR-81`), so the UI, controls and navigation graph are unchanged regardless of which rendering backend is active. This keeps the game engine an **isolated, swappable module** and protects the MVP timeline: the 2D-first journey ships even if the 3D module is descoped or deferred.

### Cost, size & performance notes
- **App size:** the Unity runtime increases install size materially; mitigate with split ABIs, IL2CPP stripping, and shipping the engine as an on-demand/feature module where possible.
- **Cost:** Map Tiles API (Photorealistic 3D Tiles) is billed per tile session/usage — enable **billing alerts** and cache/limit sessions.
- **Devices:** photorealistic 3D needs a capable GPU + good network; provide a **2D/stylized fallback** on low-end devices or poor connectivity.
- **Build:** Unity module is built and versioned separately, then integrated into the React Native Android/iOS builds in CI.

---

## 6. Environments & CI/CD

| Environment | AWS environment | API base | Purpose |
| --- | --- | --- | --- |
| Development | bazaari-dev | dev.api… | Engineering |
| Staging | bazaari-stg | stg.api… | Demos / UAT |
| Production | bazaari-prod | api… | Store release |

- **CI:** GitHub Actions — lint, unit tests, build on PR to `develop`.
- **CD:** Tagged build → Firebase App Distribution (Android) / TestFlight (iOS) for staging; manual promotion to store tracks for prod.
- **Secrets:** AWS Secrets Manager / GitHub Actions secrets; API keys restricted per platform + per environment.

---

## 7. Security

- Protected mobile calls use the credentials defined by the selected sign-in integration and API contract. Enforce ownership and permissions on the backend.
- API keys restricted (Android package + SHA, iOS bundle id, HTTP referrer for backend).
- All traffic HTTPS/TLS. Secrets never in client code.
- PII minimised; user data deletable (DPDP/GDPR-aware). Basket/collections scoped per user.
- Third-party credentials (Swiggy, SMS) held server-side only.

---

## 8. Observability

- **Crashlytics** for crashes; **Firebase Analytics** for funnels (onboarding, market open, walk-in, add-to-basket, summarise).
- **Amazon CloudWatch** for backend + API latency and error alerts.
- **Billing alerts** on Maps Platform, AWS and the selected AI provider to control cost.

---

## 9. Scalability Notes

Measure PostgreSQL query latency, connection pool usage and recovery time on representative pilot data. The API uses the Aurora writer endpoint for mutations.
