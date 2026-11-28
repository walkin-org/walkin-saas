# 09 · UX Wireframes (Current HTML / Figma)

**Project:** Bazaari · **Version:** 1.0 · **Date:** 2026-07-03
**Source of truth:** `bazaari-full-app_16.html` (interactive HTML prototype in the project root). Figma, when supplied by the client, supersedes this for visual detail but must preserve the flows below.

---

## 1. How to view
Open `../bazaari-full-app_16.html` in any modern browser. It renders all screens as phone mock-ups, grouped A–E, with an on-page theme customiser (dev tool only — not an app feature). Each mock-up is captioned with its screen ID (e.g. `C2 · STREET VIEW`).

---

## 2. Design System (extracted from the prototype)

| Token | Value / Role |
| --- | --- |
| Paper / surface | `#F4F2EC` / `#FFFFFF` background |
| Ink | `#1B1714` primary text |
| **Blood-Red** (Vermilion) | `rgb(164,22,26)` — primary action |
| **Marigold** | `rgb(255,180,0)` — accent/highlight |
| **Indigo** | `rgb(35,38,107)` — depth/secondary |
| **Leaf** | `rgb(30,122,75)` — fresh/positive (e.g. LOW rush) |
| Display font | Fraunces (headlines) |
| UI font | Schibsted Grotesk (body/controls) |
| Mono font | JetBrains Mono (data/labels/meta) |
| Radius | 10 / 16 / 24 px |
| Nav | Pill bottom nav: Home · Explore · Saved · Profile |

Shared components in the prototype: buttons (primary/ink/ghost), form fields & prefix inputs, OTP boxes, search bar, ranked rows, category discs, stat cards, image tiles, posters/banners, shop cards, product grid, bird's-eye SVG map, first-person street-view scene, 3D building stage, account/settings rows.

---

## 3. Screen Inventory & Flows

### Group A — Onboarding
| ID | Screen | Key elements |
| --- | --- | --- |
| A1 | Welcome | Hero collage, tagline, Get started / I have an account |
| A2 | Register | Name, Email, DOB; Google/Apple/Phone; terms |
| A3 | Phone | +91 prefix mobile entry; Get the OTP |
| A4 | OTP | 5-digit boxes, masked number, resend timer, Verify |

**Flow:** A1 → A2 → (phone path) A3 → A4 → Home (B1).

### Group B — Discover
| ID | Screen | Key elements |
| --- | --- | --- |
| B1 | Home | Greeting + location, search, nearby markets + rush (LOW/MILD/BUSY), categories, popular shops, low-rush markets |
| B2 | Explore | Query echo, filter chips (Open now / Under 3 km / Top rated), result rows |

**Flow:** B1 search / B1 tab → B2 → shop (C3) or market (C1).

### Group C — Market & Shop (core)
| ID | Screen | Key elements |
| --- | --- | --- |
| C1 | Market detail | Header, stats (shops/km/rush), **bird's-eye map** (roads, stalls by category, route, YOU, compass, scale), "Tap to walk in", popular here, Start walking here |
| C2 | Street view | First-person lane with labelled shopfronts, heading label, forward/left/right controls, contextual shop card → Enter |
| C3 | Shop | Cover/avatar/follow, pills (rating/price/open/distance), View in 3D, segment tabs, product grid (price/sale/badges/add), basket bar |
| C4 | 3D building | Rotatable building/façade, auto-rotate |

**Flow (the signature journey):** B1/B2 → **C1 map → tap → C2 street view → Enter → C3 shop → View in 3D → C4**, with back paths to the map. Basket bar on C3 → basket.

### Group D — Saved
| ID | Screen | Key elements |
| --- | --- | --- |
| D1 | Collections | Collection cards (cover mosaic, title, count, owner), private/shared, share, New collection |

### Group E — Profile & Settings
| ID | Screen | Key elements |
| --- | --- | --- |
| E1 | Profile | Avatar/name/email/location, QR, stats (streak/points/refers), referral banner + code, account shortcuts, log out |
| E2 | Settings | Account (profile/security/payment/addresses), Preferences (notifications/privacy/language), Support (help/about) |

**Flow:** Profile tab → E1 → Settings (E2) / Collections (D1) / Order history.

---

## 4. Prototype interactivity (already wired in HTML)
- Bottom-nav tab highlighting.
- Map "Tap to walk in" (`data-open="fpv-screen"`) → street view; street-view back → market.
- Shop "View in 3D" (`data-open="b3d-screen"`) → 3D building; 3D drag/auto-rotate.
- Profile rows deep-link to Saved / Settings; referral copy button.

These `data-open` links define the required navigation graph for the React Native navigation configuration.

---

## 5. Notes for build & Figma hand-off
- **Street view (C2/C4)** in the prototype is a stylized CSS/3D approximation using real shopfront photos. Final rendering approach is pending **Clarification C** — the *layout and controls* are fixed even if the rendering tech changes. One option for the real-3D map (C1 fly-in + C4 building) is a **Unity + Cesium engine streaming Google Photorealistic 3D Tiles**, embedded via Unity-as-a-Library behind the same controls (Architecture §5A, TRD TR-85).
- **Rush indicators** (LOW/MILD/BUSY colours) depend on **Clarification B** data source.
- Imagery in the prototype uses placeholder services (loremflickr/picsum); production uses client-provided, rights-cleared media in Amazon S3.
- Where Figma and this prototype differ, log the delta; substantive visual changes follow `10_Change_Request_Process.md`.

---

## 6. Wireframe → FRD → API traceability
Screen IDs (A1–E2) here are the anchor used throughout `02_Functional_Requirements_Document_(FRD).md` and `05_API_Requirements_Document.md`, so any requirement or endpoint can be traced back to a visible screen.
