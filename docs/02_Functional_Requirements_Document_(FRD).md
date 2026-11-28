# 02 · Functional Requirements Document (FRD)

**Project:** Bazaari · **Platform:** React Native (Android + iOS) · **Version:** 1.0 · **Date:** 2026-07-03
**Basis:** Approved wireframe `bazaari-full-app_16.html` (screen groups A–E) + client technical onboarding doc.

Requirement IDs are grouped by screen. Priority: **M** = MVP must-have, **S** = should-have (MVP if time allows), **C** = could/Phase-2.

---

## 0. Global / Cross-cutting

| ID | Requirement | Priority |
| --- | --- | --- |
| G-01 | App uses a single design system: palette (Blood-Red action, Marigold accent, Indigo depth, Leaf fresh) on paper background; Fraunces (display), Schibsted Grotesk (UI), JetBrains Mono (data). | M |
| G-02 | Bottom navigation with 4 tabs: **Home, Explore, Saved, Profile**, persistent across main screens. | M |
| G-03 | Location services: request permission, resolve current city/area (e.g. "IN CHENNAI"), use lat/long for distance calculations. | M |
| G-04 | Loading, empty, and network error states for every list and network call. | S |
| G-05 | Accessibility: focus states, reduced-motion support, minimum tap targets (reflected in wireframe CSS). | S |
| G-06 | Analytics + crash reporting on all key events (Firebase Analytics + Crashlytics). | M |
| G-07 | Push notifications via FCM (order/marketing/nearby-market prompts). | S |

---

## A. Onboarding (Group A)

### A1 · Welcome
| ID | Requirement | Priority |
| --- | --- | --- |
| A1-01 | Branded welcome screen with hero collage and tagline "Visit anywhere. Shop everywhere." | M |
| A1-02 | Primary CTA **Get started** → Register; secondary **I already have an account** → sign-in. | M |

### A2 · Register
| ID | Requirement | Priority |
| --- | --- | --- |
| A2-01 | Email registration form: Name, Email, Date of birth. | M |
| A2-02 | Social sign-in: **Continue with Google**, **Continue with Apple**, **Continue with phone**. | M |
| A2-03 | Terms & privacy acceptance required before account creation. | M |
| A2-04 | Field validation (email format, DOB, required fields). | M |

### A3 · Phone
| ID | Requirement | Priority |
| --- | --- | --- |
| A3-01 | Mobile-number entry with country prefix (+91 default). | M |
| A3-02 | "Get the OTP" triggers OTP send through the selected phone identity or SMS provider. | M |

### A4 · OTP
| ID | Requirement | Priority |
| --- | --- | --- |
| A4-01 | 5-digit OTP entry with auto-advance boxes. | M |
| A4-02 | Masked destination display + resend countdown (e.g. "Resend in 0:24"). | M |
| A4-03 | Verify & continue → authenticated session; route to Home. | M |

---

## B. Discover (Group B)

### B1 · Home
| ID | Requirement | Priority |
| --- | --- | --- |
| B1-01 | Personalised greeting ("Good afternoon, Daniel") + current location label. | M |
| B1-02 | Global search bar: "Search markets, shops or items". | M |
| B1-03 | **Nearby markets** ranked list with name, area, distance, and **live rush indicator** (LOW / MILD / BUSY). | M |
| B1-04 | **Categories** row (Produce, Textiles, Food, Spices) → category-filtered results. | M |
| B1-05 | **Popular shops** horizontal tiles (image, name, rating). | M |
| B1-06 | **Low-rush markets** tiles (image, name, distance, status). | S |

### B2 · Explore / Search
| ID | Requirement | Priority |
| --- | --- | --- |
| B2-01 | Search results screen with query echo (e.g. "silk saree"). | M |
| B2-02 | Filter chips: **Open now**, **Under 3 km**, **Top rated** (toggleable). | M |
| B2-03 | Result rows: thumbnail, name, market · category, distance, busy indicator. | M |
| B2-04 | Tapping a result opens the relevant shop or market detail. | M |

---

## C. Market & Shop (Group C) — the differentiating core

### C1 · Market Detail
| ID | Requirement | Priority |
| --- | --- | --- |
| C1-01 | Market header (name, area) + favourite toggle + distance. | M |
| C1-02 | Stat strip: **# shops**, **km away**, **rush level**. | M |
| C1-03 | **Bird's-eye view** map of the market: roads, labelled stalls/zones by category, a highlighted route, a "YOU" marker, compass and scale. (Google Maps + custom overlay, or rendered map.) | M |
| C1-04 | "Tap to walk in · street view" affordance opens the street-view experience (C2). | M |
| C1-05 | "Popular here" shop tiles + **Start walking here** CTA. | M |

### C2 · Street View (Virtual Walk-through)
| ID | Requirement | Priority |
| --- | --- | --- |
| C2-01 | First-person street-view experience of the market lane showing labelled shopfronts. **Implementation per Clarification C** (Google Street View / 360° photos / stylized / custom 3D). | M |
| C2-02 | Heading/orientation label (e.g. "Textile lane · looking north"). | M |
| C2-03 | Movement controls: **forward**, **turn left**, **turn right**; opened from and returns to the map. | M |
| C2-04 | Contextual shop card ("Saravana Stores · 20 m ahead · on your left") with **Enter** → Shop (C3). | M |

### C3 · Shop (E-commerce)
| ID | Requirement | Priority |
| --- | --- | --- |
| C3-01 | Shop header: cover, avatar, name, category tags, **Follow**. | M |
| C3-02 | Info pills: rating & review count, price level (₹₹), open status + hours, distance. | M |
| C3-03 | **View in 3D** button → 3D building view (C4). | M |
| C3-04 | Category segment tabs (All items / Sarees / Cotton / Silk / Offers). | M |
| C3-05 | Product grid: image, name, subtitle, price (with strikethrough sale price), fav, **add-to-basket**, badges (Bestseller/New). | M |
| C3-06 | Sticky basket bar: item count + subtotal + "View basket". | M |
| C3-07 | Basket screen (add/remove/quantity, subtotal). Checkout is **redirect/deferred** for MVP unless CR (see Clarification D / payments scope). | S |

### C4 · 3D Building View
| ID | Requirement | Priority |
| --- | --- | --- |
| C4-01 | Interactive 3D building/shopfront: **drag to rotate**, **auto-rotate** toggle. | S |
| C4-02 | Returns to Shop (C3). Rendered from façade imagery / stylized model. | S |
| C4-03 | **Real 3D option:** where the game-engine path is chosen, C1 (market fly-in) and C4 (3D building) are rendered with **Unity + Cesium streaming Google Photorealistic 3D Tiles** (Map Tiles API), embedded in React Native via Unity as a Library. Delivered behind the same 3D interface, so this is an isolated, swappable module with a 2D/stylized fallback. See Architecture §5A / TRD TR-85. | S |

---

## D. Saved (Group D)

### D1 · Collections
| ID | Requirement | Priority |
| --- | --- | --- |
| D1-01 | List of user **collections** with cover mosaic, title, item count, owner. | M |
| D1-02 | Collection visibility: **Private / Shared**; share action. | S |
| D1-03 | **New collection** creation; add/remove saved places & shops. | M |
| D1-04 | Save/unsave shops and markets from anywhere (heart toggle). | M |

---

## E. Profile & Settings (Group E)

### E1 · Profile
| ID | Requirement | Priority |
| --- | --- | --- |
| E1-01 | User header: avatar, name, email, location, QR code. | M |
| E1-02 | Gamification stats: **Streak**, **Points**, **Refers**. | S |
| E1-03 | **Referral / invite** banner with shareable code (e.g. "DANIEL5", copy button). | S |
| E1-04 | Account shortcuts: Your collections, Order history, Settings, Help & support. | M |
| E1-05 | Log out. | M |

### E2 · Settings
| ID | Requirement | Priority |
| --- | --- | --- |
| E2-01 | Account: Account & profile, Security & login, Payment methods, Addresses. | M (payments = S) |
| E2-02 | Preferences: Notifications, Privacy & sharing, Language & region. | M |
| E2-03 | Support: Help center, About Bazaari. | M |

---

## F. AI Summariser (Clarification A)

| ID | Requirement | Priority |
| --- | --- | --- |
| F-01 | Generate a concise AI summary for the agreed target — **one of**: individual shop, an entire street/market, product listings, or customer reviews. **Target confirmed in Clarification A.** | M |
| F-02 | Summary surfaced contextually (e.g. on Shop C3 or Market C1) with a "Summarise" affordance and cached result. | M |
| F-03 | The AWS-hosted backend assembles the prompt and source data, calls the selected AI provider, and caches the result to avoid repeat cost. | M |
| F-04 | Graceful fallback when the model is unavailable. | S |

---

## G. Shop-Focus Behaviour (Clarification B)

| ID | Requirement | Priority |
| --- | --- | --- |
| G-10 | The rush/footfall indicators (LOW/MILD/BUSY) represent **Shop Focus = live footfall/occupancy**, **category/specialty**, or **both**, per Clarification B. Data source (manual, heuristic, or sensor/API) confirmed at that decision. | M |

---

## H. Swiggy Instamart Integration (Clarification D)

| ID | Requirement | Priority |
| --- | --- | --- |
| H-01 | Integrate Swiggy Instamart per agreed scope: **product discovery**, **live inventory**, **ordering**, or **checkout redirection**. Scope confirmed in Clarification D. | S/C |
| H-02 | If "checkout redirection", Bazaari deep-links out to Swiggy for fulfilment (lowest MVP complexity). | S |

---

## I. Roles & Permissions (from onboarding §11)

| Role | MVP capability |
| --- | --- |
| Customer | All consumer features above. |
| Shop Owner | (Phase 2) manage own shop/products — not in MVP UI; data managed by admin ingestion for MVP. |
| Admin | Data ingestion & content management (internal tooling / scripts for MVP). |
| Super Admin | Full access (Phase 2). |

> MVP ships the **Customer** experience end-to-end. Shop-owner and admin self-service portals are Phase 2 unless change-requested.

---

## J. Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-01 | Cold start < 3s on mid-range Android; screen transitions < 300ms. |
| NFR-02 | Map/street-view assets lazy-loaded and cached; graceful on 3G. |
| NFR-03 | Secure token storage; HTTPS only; API keys restricted per platform. |
| NFR-04 | Crash-free sessions > 99% at release. |
| NFR-05 | GDPR/India DPDP-aware data handling; user data deletable. |
| NFR-06 | Localisation-ready (English at MVP; strings externalised). |

---

## Traceability
Every requirement above maps to a wireframe caption (A1–E2) and, where relevant, to an API in `05_API_Requirements_Document.md` and a build week in `06_Project_Timeline_&_Milestones.md`.
