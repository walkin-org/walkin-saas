# 05 · API Requirements Document

**Project:** Bazaari · **Version:** 1.0 · **Date:** 2026-07-03
**Convention:** The React Native consumer app uses REST/JSON over HTTPS with an AWS-hosted base URL per environment. Protected mobile routes use `Authorization: Bearer <access token>` issued under the selected identity flow. The standard consumer error envelope is `{ "error": { "code", "message" } }`. This document describes consumer API requirements. The [unified SaaS API](../doc/unified/05-openapi.json) has its own contract.

> This lists the **application APIs TeamZ will build** plus the **external Google/third-party APIs** consumed. Requirement traceability to the FRD is shown in the last column.

---

## 1. Authentication

| Method | Endpoint | Purpose | FRD |
| --- | --- | --- | --- |
| POST | `/auth/phone/start` | Send OTP to mobile through the selected phone authentication provider | A3 |
| POST | `/auth/phone/verify` | Verify OTP → session | A4 |
| POST | `/auth/social` | Exchange Google/Apple token → session | A2 |
| POST | `/auth/register` | Create account (name, email, DOB) | A2 |
| GET | `/me` | Current user profile | E1 |
| PATCH | `/me` | Update profile | E2 |
| POST | `/auth/logout` | Invalidate session | E1 |

> The backend validates the selected identity provider's credentials, resolves the shared user ID and enforces the current session and resource scope.

## 2. Discovery & Search

| Method | Endpoint | Purpose | FRD |
| --- | --- | --- | --- |
| GET | `/markets/nearby?lat&lng&radius` | Nearby markets ranked by distance + rush level | B1-03 |
| GET | `/markets/low-rush?lat&lng` | Low-rush markets | B1-06 |
| GET | `/categories` | Category list (Produce/Textiles/Food/Spices) | B1-04 |
| GET | `/shops/popular?lat&lng` | Popular shops tiles | B1-05 |
| GET | `/search?q=&filters=open,under3km,toprated` | Unified search (markets/shops/items) | B2-01..04 |

## 3. Market & Street View

| Method | Endpoint | Purpose | FRD |
| --- | --- | --- | --- |
| GET | `/markets/{id}` | Market detail: stats, shop count, rush | C1-01/02 |
| GET | `/markets/{id}/map` | Bird's-eye layout (geojson: roads, stalls by category, route, POIs) | C1-03 |
| GET | `/markets/{id}/streetview` | Street-view nodes: panorama/scene refs, headings, adjacency, shop anchors | C2 |
| GET | `/markets/{id}/shops` | Shops within a market ("Popular here") | C1-05 |

## 4. Shop & Products (E-commerce)

| Method | Endpoint | Purpose | FRD |
| --- | --- | --- | --- |
| GET | `/shops/{id}` | Shop header, pills (rating/price/open/distance) | C3-01/02 |
| GET | `/shops/{id}/products?segment=` | Product grid, filtered by segment | C3-04/05 |
| GET | `/shops/{id}/building3d` | 3D building assets/façade refs | C4 |
| POST | `/shops/{id}/follow` · DELETE | Follow/unfollow shop | C3-01 |
| GET | `/products/{id}` | Product detail | C3 |
| GET/POST/PATCH/DELETE | `/basket` · `/basket/items` | Basket CRUD (subtotal, qty) | C3-06/07 |

> Checkout/payment endpoints are **deferred to Phase 2** unless change-requested. The backend saves the basket in PostgreSQL; fulfilment may redirect (see §7).

## 5. Saved & Collections

| Method | Endpoint | Purpose | FRD |
| --- | --- | --- | --- |
| GET | `/collections` | User collections | D1-01 |
| POST | `/collections` | Create collection | D1-03 |
| PATCH/DELETE | `/collections/{id}` | Rename/visibility/delete | D1-02 |
| POST/DELETE | `/collections/{id}/places` | Add/remove place | D1-03 |
| POST/DELETE | `/saved` | Save/unsave a shop or market | D1-04 |

## 6. Profile, Referrals, AI

| Method | Endpoint | Purpose | FRD |
| --- | --- | --- | --- |
| GET | `/me/stats` | Streak, points, refers | E1-02 |
| GET | `/me/referral` | Referral code + share text | E1-03 |
| POST | `/referral/redeem` | Redeem a code | E1-03 |
| GET | `/orders` | Order history | E1-04 |
| POST | `/ai/summarise` | Body `{ targetType, targetId }` → AI summary (cached). Target per Clarification A | F-01..04 |

## 7. Third-Party Integrations (server-proxied)

| Method | Endpoint | Purpose | FRD |
| --- | --- | --- | --- |
| GET | `/instamart/search?q=` | Swiggy Instamart product discovery *(scope per Clarification D)* | H-01 |
| GET | `/instamart/availability/{sku}` | Live inventory *(if in scope)* | H-01 |
| POST | `/instamart/checkout-link` | Return deep link for checkout redirection *(recommended MVP scope)* | H-02 |

## 8. Notifications

| Method | Endpoint | Purpose | FRD |
| --- | --- | --- | --- |
| POST | `/devices/register` | Register FCM token | G-07 |
| — | (FCM push) | Nearby-market / order / marketing pushes | G-07 |

---

## 9. External Google APIs Consumed (client must enable — see checklist §2)

| API | Used by |
| --- | --- |
| Maps SDK (Android/iOS) | Bird's-eye market map (C1-03) |
| Places API | Search & place metadata (B2) |
| Geocoding API | Address ↔ lat/long (data ingest) |
| Directions API | Route/"walk" path on map (C1-03) |
| Street View Tiles/Static API | Street view (C2) — *only if Google Street View chosen (Clarification C)* |
| **Map Tiles API (Photorealistic 3D Tiles)** | Real 3D map fly-in (C1) & 3D building (C4) via Unity + Cesium — *if the game-engine 3D option is chosen* |
| Selected AI provider API through the AWS backend | AI Summariser (F) |

---

## 10. Cross-cutting API Requirements

- **Pagination:** cursor-based (`?cursor=&limit=`) on all list endpoints.
- **Distances:** server computes from supplied `lat/lng`; returns km + optional walking ETA.
- **Rush level:** returned as enum `LOW | MILD | BUSY` (source per Clarification B).
- **Caching:** ETag/`Cache-Control` on read-heavy market/shop/product endpoints; AI summaries cached server-side.
- **Rate limiting & keys:** per-user throttling; external keys restricted and never exposed to the client.
- **Versioning:** prefix `/v1`. Backward-compatible changes only within a major version.
- **Contract:** OpenAPI/Swagger spec maintained in `bazaari-backend`; Postman collection shared with client Technical PoC.
- **Search backend:** `/search` and nearby/autocomplete queries are served by **OpenSearch/Elasticsearch** (geo + full-text) rather than naive DB scans (per v2 stack, doc `12`).
- **Real-time:** live presence/tracking/chat and live business updates are delivered over **WebSockets (Socket.IO + Redis Pub/Sub)**, not REST polling — a Phase-2+ capability; MVP endpoints above remain REST.
