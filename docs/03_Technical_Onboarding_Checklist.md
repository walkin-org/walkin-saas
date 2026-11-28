# 03 · Technical Onboarding Checklist

**Project:** Bazaari · **Owner:** TeamZ (tracked with Client Technical PoC)
**Version:** 1.0 · **Date:** 2026-07-03

Use this as the live tracker during Week 1. Every item must be **Received & Verified** before its dependent sprint begins. Status: ☐ Not started · ◐ In progress · ✅ Done · ⛔ Blocked.

---

## 1. Access & Accounts

| # | Item | Owner | Blocks | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| 1.1 | Dedicated project email created (e.g. tech@…) | Client | Everything | ☐ | Primary owner of all assets |
| 1.2 | GitHub Org access / new org created | Client | Repo setup | ☐ | Invite TeamZ as members |
| 1.3 | AWS account access and billing confirmed | Client | Backend | ☐ | Confirm environment ownership |
| 1.4 | AWS IAM roles granted to TeamZ | Client | Backend | ☐ | Scope roles per environment |
| 1.5 | Selected identity provider access shared | Client | Auth | ☐ | Confirm required sign-in methods |
| 1.6 | Google Play Console access | Client | Release | ◐ | Can be provided by release phase |
| 1.7 | Apple Developer account (if iOS) | Client | iOS release | ◐ | Optional for MVP |

## 2. Maps and AI Integrations

| # | API | Used by (screen) | Status |
| --- | --- | --- | --- |
| 2.1 | Maps SDK (Android/iOS) | Market bird's-eye map (C1) | ☐ |
| 2.2 | Places API | Search, market/shop lookup (B1/B2) | ☐ |
| 2.3 | Geocoding API | Address ↔ lat/long for shop data | ☐ |
| 2.4 | Directions API | Route to market / "walk" path | ☐ |
| 2.5 | Street View Static / Tiles API | Street view walk-through (C2) *if Google Street View chosen* | ☐ |
| 2.6 | Map Tiles API (Photorealistic 3D Tiles) | Real 3D map (C1) + 3D building (C4) *if Unity 3D-engine option chosen* | ☐ |
| 2.7 | Selected AI provider API | AI Summariser | ☐ |

> **Decision gate (Clarification C):** if the Virtual Street Experience is delivered as *360° photography / stylized / custom 3D* rather than Google Street View, item 2.5 is replaced by a media pipeline and Amazon S3 buckets.

## 3. AWS Backend and Supporting Services

| # | Service | Purpose | Status |
| --- | --- | --- | --- |
| 3.1 | Authentication | Phone OTP, Google, Apple, email | ☐ |
| 3.2 | Aurora PostgreSQL writer endpoint and RDS CA bundle | Central application database | ☐ |
| 3.3 | Private Amazon S3 | Shop/product images, media | ☐ |
| 3.4 | Cloud Messaging (FCM) | Push notifications | ☐ |
| 3.5 | Crashlytics | Crash reporting | ☐ |
| 3.6 | Analytics | Usage & funnel analytics | ☐ |
| 3.7 | Remote Config | Feature flags (optional) | ☐ |

## 4. Repository & CI/CD

| # | Item | Status |
| --- | --- | --- |
| 4.1 | `bazaari-mobile` (React Native) repo created | ☐ |
| 4.2 | `bazaari-backend` (API) repo created (if backend in scope) | ☐ |
| 4.3 | `bazaari-docs` repo (optional) | ☐ |
| 4.4 | Branches: `main` (protected) + `develop` | ☐ |
| 4.5 | Branch protection + required PR reviews | ☐ |
| 4.6 | GitHub Projects board + issue templates | ☐ |
| 4.7 | GitHub Actions: lint, test, build (optional CI/CD) | ☐ |
| 4.8 | Firebase App Distribution / TestFlight wired for demo builds | ☐ |

## 5. Environments

| Environment | Purpose | Provisioned |
| --- | --- | --- |
| Development | Day-to-day engineering | ☐ |
| Staging | Client demos / UAT | ☐ |
| Production | Store release | ☐ |

Each environment needs its own AWS API base URL, database file, S3 bucket, restricted keys and selected provider configuration.

## 6. Brand & Design Assets

| # | Item | Status |
| --- | --- | --- |
| 6.1 | Logo (SVG/PNG) | ☐ |
| 6.2 | App icon + splash assets | ☐ |
| 6.3 | Brand guidelines, colour palette, typography | ☐ |
| 6.4 | Figma design files (if available) | ☐ |

> Interim baseline: the approved wireframe `bazaari-full-app_16.html` defines the working design system — palette (Blood-Red / Marigold / Indigo / Leaf on paper), Fraunces display + Schibsted Grotesk UI + JetBrains Mono typography, and all screen layouts.

## 7. Product & Shop Data

| # | Item | Status |
| --- | --- | --- |
| 7.1 | Shop list (pilot market) | ☐ |
| 7.2 | Shop categories | ☐ |
| 7.3 | Product catalogue + images | ☐ |
| 7.4 | Operating hours, contact, address | ☐ |
| 7.5 | Latitude/longitude per shop/stall | ☐ |
| 7.6 | Preferred format confirmed (Excel/CSV/Sheets/API) | ☐ |

TeamZ will supply a data-intake template (CSV/Sheet) to standardise this.

## 8. Third-Party Integrations (credentials/docs)

| # | Integration | Needed for | Status |
| --- | --- | --- | --- |
| 8.1 | Swiggy Instamart MCP/API | Per Clarification D | ☐ |
| 8.2 | Selected phone identity or SMS provider (OTP) | Onboarding | ☐ |
| 8.3 | Email service | Transactional email | ☐ |
| 8.4 | Payment gateway | Deferred (Phase 2 unless CR) | ☐ |
| 8.5 | WhatsApp Business API | Optional | ☐ |
| 8.6 | Analytics tools (beyond Firebase) | Optional | ☐ |

## 9. Functional Clarifications (must be answered)

| # | Clarification | Decision | Status |
| --- | --- | --- | --- |
| 9.1 | AI Summariser target (shop/street/products/reviews) | | ☐ |
| 9.2 | Shop Focus (category / live footfall / both) | | ☐ |
| 9.3 | Virtual Street Experience (Google SV / 360° / stylized / custom 3D) | | ☐ |
| 9.4 | Swiggy Instamart scope (discovery / inventory / ordering / redirect) | | ☐ |

## 10. Communication & Governance

| # | Item | Status |
| --- | --- | --- |
| 10.1 | Business PoC nominated | ☐ |
| 10.2 | Technical PoC nominated | ☐ |
| 10.3 | Primary comms channel agreed | ☐ |
| 10.4 | Kickoff document signed (`01_...`) | ☐ |

---

### Onboarding "Definition of Done"
All Section 1–5 and Section 9 items are ✅, brand baseline (§6) is available, and a pilot data plan (§7) is agreed. Only then does Month 1 development formally begin.
