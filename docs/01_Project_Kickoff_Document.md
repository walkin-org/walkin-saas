# 01 · Project Kickoff Document

**Project:** Bazaari — Virtual Market & Street-Navigation Marketplace
**Client:** [Client Name]
**Delivery Partner:** TeamZ
**Document Owner:** TeamZ Project Manager
**Version:** 1.0 · **Date:** 2026-07-03
**Status:** Draft — pending client sign-off

---

## 1. Project Overview

Bazaari is a React Native mobile application that lets shoppers **discover real, physical local markets around them and virtually "walk in" using a street-view experience** before deciding to visit or buy. It blends a location-based discovery layer (nearby markets, live footfall/rush levels, categories) with an immersive navigation layer (bird's-eye market map → first-person street view → 3D shopfronts) and a lightweight e-commerce layer (shop pages, product catalogue, basket).

The MVP is scoped to a **3-month build** culminating in a store-ready Android build (and iOS if the Apple Developer account is provided), populated with a seed dataset of markets, shops and products for at least one pilot market cluster (e.g. Pondi Bazaar, T. Nagar, Chennai — as depicted in the wireframe).

### Product Positioning
> "Visit anywhere. Shop everywhere. Discover the real markets around you, not another mall."

---

## 2. Objectives & Success Criteria

| # | Objective | Success Criterion (MVP) |
| --- | --- | --- |
| O1 | Frictionless onboarding | Phone/OTP + social sign-in working end-to-end; < 60s to first Home screen |
| O2 | Market discovery | User sees nearby markets ranked by distance with live rush indicator |
| O3 | Immersive navigation | User can open a market's bird's-eye map and walk into street view |
| O4 | Shop & product browsing | User can open a shop, browse categorised products, add to basket |
| O5 | Personalisation | User can save places into collections and refer friends |
| O6 | AI assistance | AI Summariser produces a readable summary for the agreed target (see FRD §AI) |
| O7 | Quality & release | App passes UAT and is submitted to at least Google Play (internal/closed track) |

---

## 3. Scope Summary (MVP)

**In scope:** Onboarding & auth · Discover/Home · Search & filters · Market detail + bird's-eye map · Street view (approach per Clarification C) · Shop e-commerce (catalogue + basket) · 3D building view · Saved collections · Profile, settings, referrals · AI Summariser · Notifications · Seed data for pilot market(s).

**Out of scope for MVP (candidate for Phase 2):** Full payment/checkout & order fulfilment, shop-owner self-service portal, multi-city rollout at scale, advanced admin/analytics dashboards, and any Swiggy Instamart capability beyond the agreed clarification (see `07_Scope_&_Assumptions.md`).

Full detail lives in `07_Scope_&_Assumptions.md` and `02_Functional_Requirements_Document_(FRD).md`.

---

## 4. Team & Roles

| Role | Responsibility | Owner |
| --- | --- | --- |
| Business Point of Contact (Client) | Decisions, approvals, data delivery | [TBD] |
| Technical Point of Contact (Client) | Access, credentials, API clarifications | [TBD] |
| Project Manager (TeamZ) | Delivery, timeline, comms, risk | [TBD] |
| Mobile Lead (TeamZ) | App architecture & implementation | [TBD] |
| Backend Engineer (TeamZ) | APIs, data model, integrations | [TBD] |
| UI/UX Designer (TeamZ) | Design system, screen finalisation | [TBD] |
| QA Engineer (TeamZ) | Test plan, UAT, release validation | [TBD] |

---

## 5. Ways of Working

- **Cadence:** Weekly sprint (Mon–Fri). Sprint review + demo every Friday.
- **Standups:** Async daily update on the agreed channel.
- **Primary channel:** [Slack / WhatsApp / MS Teams — to be nominated].
- **Tracking:** GitHub Projects (issues → PRs → review → merge to `develop`).
- **Demo environment:** Staging build shared via TestFlight (iOS) / Firebase App Distribution (Android).
- **Decisions:** Logged in this repo; any scope change follows `10_Change_Request_Process.md`.

---

## 6. Milestones (3-Month MVP — high level)

| Milestone | Target | Outcome |
| --- | --- | --- |
| M0 · Kickoff & Onboarding complete | End of Week 1 | Access, accounts, data plan confirmed |
| M1 · Foundations | End of Month 1 (Wk 4) | Auth + Discover working on real data model |
| M2 · Immersive core | End of Month 2 (Wk 8) | Map, street view, shop e-commerce, saved |
| M3 · MVP release candidate | End of Month 3 (Wk 12) | AI summariser, polish, UAT, store submission |

Detailed week-by-week plan in `06_Project_Timeline_&_Milestones.md`.

---

## 7. Assumptions & Dependencies (top-level)

- Client provides all onboarding deliverables (see `08_Client_Deliverables_Checklist.md`) by **end of Week 1**; slippage moves the timeline day-for-day.
- AWS hosts the backend and Amazon Aurora PostgreSQL stores application data. See the [production stack](12_Production_Tech_Stack_(v2)_&_Roadmap.md).
- Pilot dataset (shops/products/coordinates) available for at least one market cluster.
- Four functional clarifications (AI Summariser, Shop Focus, Virtual Street Experience, Swiggy Instamart) answered before the relevant sprint starts.

---

## 8. Key Risks (summary)

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Delayed access/credentials | Blocks start | Onboarding checklist gated at Week 1; TeamZ can provision AWS resources if delegated |
| Street-view approach undecided | Blocks M2 | Decision required by end of Week 4 (Clarification C) |
| Sparse/low-quality shop data | Weak demo | Agree seed dataset scope; TeamZ provides data template |
| Google Maps API cost | Budget | Enable billing alerts; cache tiles/panoramas where allowed |
| Payments/Swiggy scope creep | Timeline | Kept out of MVP unless explicitly change-requested |

---

## 9. Sign-off

| Party | Name | Signature | Date |
| --- | --- | --- | --- |
| Client — Business PoC | | | |
| Client — Technical PoC | | | |
| TeamZ — Project Manager | | | |
