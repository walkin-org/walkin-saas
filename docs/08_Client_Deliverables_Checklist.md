# 08 · Client Deliverables Checklist

**Project:** Bazaari · **Version:** 1.0 · **Date:** 2026-07-03
**Purpose:** The single list the **client** works through. Everything here is required from the client side (TeamZ handles setup once access/data is provided). Target completion: **end of Week 1** (data can trail to Week 4 by agreement).

Status: ☐ Pending · ◐ Partial · ✅ Delivered. Owner column = client role responsible.

---

## A. Accounts & Access (blocking — needed Week 1)

| ✅ | Item | Owner | Notes |
| --- | --- | --- | --- |
| ☐ | Dedicated project email (e.g. tech@yourcompany.com) | Business | Owner of all assets |
| ☐ | GitHub Organization access **or** new org created | Technical | Add TeamZ members |
| ☐ | AWS account access + **billing enabled** | Technical | Backend environments |
| ☐ | AWS IAM roles for TeamZ | Technical | Scoped per environment |
| ☐ | Selected identity provider access | Technical | Phone, email and social sign-in as agreed |
| ☐ | Google Maps APIs enabled + billing | Technical | Maps, Places, Geocoding, Directions, Street View |
| ☐ | Map Tiles API (Photorealistic 3D Tiles) enabled + billing | Technical | For real 3D map (Unity 3D-engine option) |
| ☐ | Selected AI provider access | Technical | For AI summariser |

## B. Store Accounts (needed by release / Week 12)

| ✅ | Item | Owner |
| --- | --- | --- |
| ◐ | Google Play Console access | Business |
| ◐ | Apple Developer account (if iOS in scope) | Business |

## C. Brand & Design

| ✅ | Item | Owner |
| --- | --- | --- |
| ☐ | Logo (SVG/PNG) | Business |
| ☐ | App icon + splash assets | Business |
| ☐ | Brand guidelines, colour palette, typography | Business |
| ☐ | Figma design files (if available) | Business |

> Until provided, the approved wireframe `bazaari-full-app_16.html` is the working design baseline.

## D. Product & Shop Data (needed by Week 4)

| ✅ | Item | Owner | Format |
| --- | --- | --- | --- |
| ☐ | Shop list (pilot market) | Business | CSV/Excel/Sheet/API |
| ☐ | Shop categories | Business | |
| ☐ | Product catalogue | Business | |
| ☐ | Product images | Business | rights cleared |
| ☐ | Business descriptions | Business | feeds AI summariser if that target |
| ☐ | Contact details & operating hours | Business | |
| ☐ | Addresses | Business | |
| ☐ | Latitude & longitude per shop/stall | Business | TeamZ can geocode if missing |

> TeamZ provides a data-intake template to standardise this.

## E. Third-Party Credentials / Docs

| ✅ | Item | Owner | When |
| --- | --- | --- | --- |
| ☐ | Swiggy Instamart MCP/API docs + credentials | Technical | Before Week 9 |
| ☐ | Selected phone identity or SMS provider | Technical | Week 3 |
| ☐ | Email service credentials | Technical | Week 3 |
| ☐ | Payment gateway (only if payments change-requested) | Technical | N/A for MVP |
| ☐ | WhatsApp Business API (optional) | Technical | Optional |
| ☐ | Additional analytics tools (optional) | Technical | Optional |

## F. Existing Backend (if any)

| ✅ | Item | Owner |
| --- | --- | --- |
| ☐ | API documentation | Technical |
| ☐ | Base URL + auth method | Technical |
| ☐ | Staging & production details | Technical |
| ☐ | Database details | Technical |

> If no backend exists, TeamZ builds it — no action needed here.

## G. Functional Clarifications (decisions — blocking their sprint)

| ✅ | Clarification | Decision needed | Answer |
| --- | --- | --- | --- |
| ☐ | **A. AI Summariser** target | Shop / Street / Products / Reviews / Other | |
| ☐ | **B. Shop Focus** | Category / Live footfall / Both | |
| ☐ | **C. Virtual Street Experience** | Google Street View / 360° / Stylized / Custom 3D | |
| ☐ | **D. Swiggy Instamart** scope | Discovery / Inventory / Ordering / Redirect / Other | |

## H. Governance & Contacts

| ✅ | Item | Owner |
| --- | --- | --- |
| ☐ | Business Point of Contact nominated | Business |
| ☐ | Technical Point of Contact nominated | Technical |
| ☐ | Preferred comms channel (Email/WhatsApp/Slack/Teams) | Both |
| ☐ | User roles & permissions confirmed | Business |
| ☐ | Kickoff document signed | Both |

---

### Gate
Sections **A** and **G** must be ✅ before Month 1 development begins. Section **D** must be ✅ before Week 4. Section **E (Swiggy)** before Week 9. Section **B (store accounts)** before Week 12.
