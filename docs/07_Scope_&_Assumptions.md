# 07 · Scope & Assumptions

**Project:** Bazaari MVP · **Version:** 1.0 · **Date:** 2026-07-03

This document draws the line around the 3-month MVP: what is being built, what is explicitly not, and the assumptions the plan and price depend on. Anything not listed as **In Scope** is out of scope unless added via `10_Change_Request_Process.md`.

---

## 1. In Scope (MVP)

### Platform
- Single React Native mobile codebase targeting **Android (primary)** and **iOS (if Apple Developer account provided)**.
- English language; strings externalised for later localisation.

### Features (mapped to wireframe A–E + clarifications)
1. **Onboarding & Auth (A):** welcome, email register, Google/Apple/phone sign-in, phone + 5-digit OTP.
2. **Discover (B):** home with greeting/location, nearby markets with live rush indicator, categories, popular shops, low-rush markets, search with filter chips.
3. **Market & Street View (C):** market detail + stats, bird's-eye map, virtual street-view walk-through (approach per Clarification C), shop e-commerce (catalogue, segments, basket), 3D building view. *Optional (should-have) real-3D module:* a **Unity + Cesium + Google Photorealistic 3D Tiles** engine for a photorealistic 3D map fly-in (C1) and 3D building (C4), delivered behind the 3D interface with a 2D/stylized fallback (see Architecture §5A, TRD TR-85).
4. **Saved (D):** collections (create, add/remove, private/shared, share), save/unsave.
5. **Profile & Settings (E):** profile, gamification stats, referral code, account shortcuts, settings groups, log out.
6. **AI Summariser (F):** one agreed target (Clarification A) via the approved AI provider, cached.
7. **Notifications:** FCM push.
8. **Seed data:** one pilot market cluster (e.g. Pondi Bazaar, T. Nagar) populated with real shop/product data.

### Backend & Infra
- AWS-hosted API, Amazon Aurora PostgreSQL for server-side data, and private S3 for media.
- Three environments (dev/staging/prod); CI on GitHub Actions; demo distribution via Firebase App Distribution / TestFlight.

---

## 2. Out of Scope (MVP) — Phase 2 candidates

- **Full payments & checkout / order fulfilment** (only basket + optional redirect in MVP).
- **Shop-owner self-service portal** (create/manage shop & products in-app). MVP shop/product data is admin-ingested.
- **Admin & Super-Admin web dashboards / analytics consoles.**
- **Multi-city / nationwide rollout at scale** (MVP = one pilot cluster; architecture supports growth).
- **Live sensor-based footfall** unless a data source is provided (MVP rush level may be heuristic/manual per Clarification B).
- **Swiggy Instamart** capability beyond the single agreed scope (Clarification D).
- **Fully hand-modelled custom 3D environments** (bespoke 3D art of each lane/shop interior) — Phase 2. Note this is distinct from the **optional Unity + Photorealistic 3D Tiles module** above, which streams Google's existing 3D map data rather than modelling it by hand.
- **Unreal Engine** rendering path — documented as a fallback for a future high-fidelity/standalone build; **not** in the MVP (Unity is the embedded-mobile choice).
- **Reviews & ratings authoring** (display only in MVP unless reviews are the AI-summariser target).
- **WhatsApp Business / advanced marketing automation.**
- **Web / desktop clients.**

---

## 3. Key Assumptions

### Access & timing
- A1. All onboarding deliverables (`08_...`) are provided by **end of Week 1**. Delays shift the timeline day-for-day.
- A2. AWS is the backend hosting platform. The client enables billing and grants scoped IAM access.
- A3. The **4 functional clarifications** are answered before their dependent sprint (Street-view by end of Month 1 is critical).

### Data
- A4. Client provides a usable pilot dataset (shops, categories, products, images, hours, addresses, lat/long) in an agreed format, or delegates capture to TeamZ within a bounded effort.
- A5. Product/shop imagery rights are cleared by the client for in-app use.

### Design
- A6. The approved wireframe (`bazaari-full-app_16.html`) is the design baseline; Figma, if provided, refines but does not fundamentally re-scope it. Major redesigns are change requests.

### Technical
- A7. The selected identity or SMS provider supports the OTP flow.
- A8. Street-view coverage: if Google Street View is chosen, indoor/narrow bazaar lanes may lack panoramas; gaps are filled with the stylized/photo approach or accepted as-is.
- A9. AI summariser cost is controlled via caching and a single agreed target; the selected AI provider has sufficient quota for the agreed target.
- A10. Payment integration is **not** required for MVP acceptance.

### Commercial / process
- A11. One business PoC and one technical PoC are available for timely decisions.
- A12. Weekly review cadence; feedback within 2 business days to avoid blocking.
- A13. Store review times (Google/Apple) are outside TeamZ control and may extend the final go-live beyond Week 12.

---

## 4. Acceptance Criteria (MVP "done")
The MVP is accepted when: all **M (must-have)** requirements in the FRD are demonstrable on the staging build, the pilot market is fully navigable (discover → map → street view → shop → basket → save), the AI summariser produces valid output for the agreed target, UAT blocker/critical defects are resolved, and a signed release build is submitted to at least Google Play.

---

## 5. Dependencies Recap
| Dependency | Owner | Needed by |
| --- | --- | --- |
| Onboarding deliverables | Client | Week 1 |
| Clarification C (street view) | Client | End of Month 1 |
| Pilot data | Client / TeamZ | Week 4 |
| Clarifications A, B, D | Client | Before Weeks 9 / 5 / 9 respectively |
| Play/Apple accounts | Client | By Week 12 |
