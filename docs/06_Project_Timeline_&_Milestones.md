# 06 · Project Timeline & Milestones

**Project:** Bazaari MVP · **Duration:** 3 months (12 working weeks) · **Version:** 1.0 · **Date:** 2026-07-03
**Assumed start:** Week 1 begins once the kickoff document is signed. All dates are **relative weeks**; slippage in client onboarding deliverables (Week 1) shifts subsequent weeks day-for-day.

---

## Milestone Summary

| Milestone | Week | Payment/Gate (suggested) | Outcome |
| --- | --- | --- | --- |
| **M0** — Kickoff & Onboarding complete | Wk 1 | Mobilisation | Access, accounts, data plan, clarifications answered |
| **M1** — Foundations | Wk 4 | 25% | Auth + Discover on real data model, design system |
| **M2** — Immersive Core | Wk 8 | 35% | Map, street view, shop e-commerce, saved collections |
| **M3** — MVP Release Candidate | Wk 12 | 40% | AI summariser, profile/settings, QA, UAT, store submission |

---

## MONTH 1 — Foundations (Weeks 1–4)
**Goal:** Environment ready; users can register, log in, and discover markets on real data.

### Week 1 — Onboarding & Setup
- Finalise all items in `03_Technical_Onboarding_Checklist.md`.
- Answer the 4 functional clarifications (AI target, Shop focus, Street-view approach, Swiggy scope).
- Create repos, branches, GitHub Projects; prepare AWS environments (dev/stg/prod).
- Enable Google Maps APIs + billing; confirm data-intake template with client.
- **Deliverable:** signed kickoff, working environments, agreed data plan.

### Week 2 — Architecture & Design System
- React Native project scaffolding, folder/module structure, state mgmt, navigation.
- Implement design system from wireframe (palette, typography, shared components: buttons, fields, cards, nav, OTP, tiles).
- AWS-hosted backend foundation, PostgreSQL schema, and authentication and authorization checks.
- **Deliverable:** app shell with theme + navigation; API skeleton deployed to dev.

### Week 3 — Authentication (Group A)
- A1 Welcome, A2 Register (email + Google/Apple/phone), A3 Phone, A4 OTP.
- Selected sign-in provider integration, shared user record, session handling and secure storage.
- **Deliverable:** full onboarding flow end-to-end on staging.

### Week 4 — Discover (Group B) + Data ingestion
- B1 Home (greeting, location, nearby markets + rush, categories, popular shops, low-rush).
- B2 Explore (search + filter chips + results).
- Ingest pilot dataset (shops/products/coordinates) via admin scripts.
- **M1 demo & review.**
- **Deliverable:** Discover working on real seed data; distances & rush indicators live.

---

## MONTH 2 — Immersive Core (Weeks 5–8)
**Goal:** The differentiating experience — walk into a market, browse a shop, save places.

### Week 5 — Market Detail + Bird's-eye Map (C1)
- Market header, stat strip (shops/km/rush), Google Maps integration.
- Bird's-eye layout overlay (roads, stalls by category, route, YOU marker).
- "Popular here" + "Start walking here" entry point.
- **Deliverable:** market detail with interactive map.

### Week 6 — Street View / Virtual Walk-through (C2)
- Implement per **Clarification C** (Google Street View / 360° / stylized / custom 3D).
- First-person scene, heading label, forward/left/right controls, contextual shop card → Enter.
- Map ↔ street-view transitions and deep links.
- **Deliverable:** walk-in street-view experience for the pilot market.

### Week 7 — Shop E-commerce (C3)
- Shop page: cover/avatar/follow, info pills, category segments.
- Product grid (price/sale/badges/fav), add-to-basket, sticky basket bar, basket screen.
- **Deliverable:** browse a shop and build a basket end-to-end.

### Week 8 — 3D Building (C4) + Saved (D1) + polish
- C4 3D building view (drag/auto-rotate). **If the real-3D game-engine option is chosen**, this is the Unity + Cesium + Photorealistic 3D Tiles module (C1 fly-in + C4) — treated as a **focused optional module** (see below).
- D1 Saved collections (create, add/remove, private/shared, share).
- Category & filter refinements; footfall indicator data source wired (Clarification B).
- **M2 demo & review.**
- **Deliverable:** immersive core + saved feature complete on staging.

> **3D-engine effort note:** embedding Unity (Unity-as-a-Library + Cesium for Unity + Google Photorealistic 3D Tiles) is a **significant, higher-risk workstream** — it adds engine setup, a React Native–Unity bridge, app-size/GPU tuning and separate CI integration. Within the fixed 3-month MVP it is scoped as an **isolated module behind the 3D interface** with a 2D/stylized fallback, so it can start in parallel from ~Week 6 and, if pressured, ship in a fast-follow without blocking the 2D-first journey. If the client wants full photorealistic 3D as a **core** MVP acceptance item, budget an added ~2–3 weeks (or a scope trade) via `10_Change_Request_Process.md`.

---

## MONTH 3 — Intelligence, Polish & Release (Weeks 9–12)
**Goal:** Add AI, finish account features, harden quality, ship a release candidate.

### Week 9 — AI Summariser (F) + Swiggy Instamart (H)
- AWS-hosted AI summariser backend for the agreed target (Clarification A); cached results; in-app "Summarise" affordance + fallback.
- Swiggy Instamart integration per agreed scope (Clarification D) — recommended MVP: product discovery / checkout redirection.
- **Deliverable:** AI summaries live; Instamart integration per scope.

### Week 10 — Profile, Settings, Referrals, Notifications
- E1 Profile (stats, referral/invite code, account shortcuts, log out).
- E2 Settings (account/security/payment-methods*/addresses; notifications; privacy; language; support).
- Referral flow + gamification (points/streak); FCM push notifications.
- **Deliverable:** full account & personalisation surface (*payments stubbed unless CR).

### Week 11 — QA, Hardening & Integration Testing
- Full regression across A–F; edge cases, empty states and network errors.
- Performance (cold start, map/street-view asset caching), crash-free tuning, security review, API contract check.
- Bug triage & fixes; analytics/Crashlytics verification.
- **Deliverable:** stabilised release-candidate build.

### Week 12 — UAT, Store Submission & Handover
- Client UAT on staging; fix critical/blocker findings.
- Prepare store assets (icon, screenshots, listing); build signed release.
- Submit to Google Play (internal/closed track) and TestFlight if iOS account provided.
- Handover: source, docs, credentials transfer plan, walkthrough session.
- **M3 sign-off.**
- **Deliverable:** MVP release candidate submitted + project handover.

---

## Timeline-at-a-glance

| Wk | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Theme | Setup | Arch/DS | Auth | Discover | Map | StreetView | Shop | 3D/Saved | AI/Swiggy | Profile/Settings | QA | UAT/Release |
| Milestone | M0 | | | **M1** | | | | **M2** | | | | **M3** |

---

## Scope-flex levers (if timeline is at risk)
Ranked order in which features simplify/defer to protect the release date:
1. **Real 3D map / Unity engine (C1 fly-in + C4)** → fall back to the stylized/façade 3D building; ship the Unity + Photorealistic 3D Tiles module as a fast-follow.
2. **C4 3D building** → simplify to a single rotating façade or static hero.
3. **Swiggy Instamart** → reduce to checkout redirection only.
4. **Gamification (points/streak)** → static display, logic in Phase 2.
5. **iOS release** → Android-first, iOS to follow if account/time allows.
6. **Payments** → already out of MVP; remains deferred.

Any change follows `10_Change_Request_Process.md`.

## Dependencies & critical path
- **Critical path:** Onboarding (Wk1) → Data model (Wk2) → Auth (Wk3) → Discover data (Wk4) → **Street-view approach decision** (needed by Wk5) → M2 → AI (Wk9).
- The single biggest schedule risk is the **Clarification C** decision and **pilot data quality** — both must be locked by end of Month 1.
