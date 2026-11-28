# 10 · Change Request Process

**Project:** Bazaari · **Version:** 1.0 · **Date:** 2026-07-03
**Purpose:** A lightweight, fair process for handling any change to agreed MVP scope, so the 3-month timeline and budget stay predictable. It protects both sides: the client gets a clear cost/impact before committing; TeamZ avoids uncontrolled scope creep.

---

## 1. What counts as a Change Request (CR)?

A CR is required when a request would alter agreed **scope, timeline, cost, or architecture**. Examples:
- New features or screens not in the FRD (`02_...`) or Scope doc (`07_...`).
- Substantive redesign beyond the approved wireframe/Figma baseline.
- Adding out-of-scope items: full payments/checkout, shop-owner portal, admin dashboards, multi-city rollout, custom 3D street view, review authoring, etc.
- Expanding a functional clarification beyond its agreed answer (e.g. Swiggy "redirect" → full in-app ordering).
- Switching cloud provider, database, or street-view approach after it's locked.
- Adding a new integration, language, or platform.

### What is NOT a CR (handled within normal delivery)
- Bug fixes for in-scope features.
- Minor copy/colour/spacing tweaks within the existing design system.
- Clarifying (not expanding) an agreed requirement.
- Reasonable reprioritisation within the same scope and effort.

---

## 2. Roles
| Role | Responsibility |
| --- | --- |
| Requester (either side) | Raises the CR with a clear description & rationale |
| Client Business PoC | Approves cost/timeline impact, commercial sign-off |
| Client Technical PoC | Confirms technical detail & provides any new access/data |
| TeamZ PM | Logs, coordinates impact assessment, tracks decision |
| TeamZ Tech Lead | Estimates effort, flags architecture/risk impact |

---

## 3. Workflow

```
1. RAISE      → Requester submits CR (template §5) via the agreed channel + logged as a GitHub issue (label: change-request)
2. ACKNOWLEDGE→ TeamZ PM acknowledges within 1 business day
3. ASSESS     → Tech Lead estimates effort, cost, timeline & risk impact (within 2–3 business days)
4. DECIDE     → Client Business PoC approves / rejects / defers (written approval required)
5. SCHEDULE   → If approved, work is scheduled; timeline/budget baselines updated; docs amended
6. IMPLEMENT  → Built, tested, demoed like any other feature
7. CLOSE      → CR marked done; changelog (§6) updated
```

No approved CR is started before **written** client sign-off on its cost/timeline impact.

---

## 4. Impact classification

| Class | Effort | Typical handling |
| --- | --- | --- |
| **Minor** | ≤ 0.5 day | May be absorbed at PM discretion; logged, no timeline change |
| **Moderate** | 0.5–3 days | Costed; scheduled; may consume scope-flex buffer (`06_...`) |
| **Major** | > 3 days | Costed; requires explicit timeline extension or a de-scope trade |

For **Major** CRs during the fixed 3-month window, the default options offered are: (a) extend timeline/budget, or (b) swap in for an equivalent-effort in-scope item (a "scope trade"), keeping the release date fixed.

---

## 5. Change Request Template

```
CR-ID:            CR-00X
Date raised:
Raised by:
Title:
Description:      (what change, and why)
Affected areas:   (screens / FRD IDs / APIs / architecture)
Business value:   (why it matters now)
--- TeamZ assessment (to complete) ---
Effort estimate:  (dev + QA days)
Cost impact:
Timeline impact:  (days added / scope traded)
Risk / dependencies:
Recommended option:
--- Decision ---
Approved by:      (Business PoC)          Date:
Decision:         Approved / Rejected / Deferred
Notes:
```

---

## 6. Change Log (running record)

| CR-ID | Title | Class | Status | Timeline impact | Decided |
| --- | --- | --- | --- | --- | --- |
| — | (none yet) | | | | |

---

## 7. Guiding principle
The 3-month MVP is delivered against the **agreed scope** in `07_Scope_&_Assumptions.md`. This process exists to say *"yes, and here's the impact"* — not to block change, but to keep every change visible, costed, and jointly agreed so the release stays on track.
