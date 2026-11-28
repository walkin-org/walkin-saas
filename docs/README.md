# Walkin / Bazaari — Project Documentation

**Current stack** — React Native for mobile, AWS for backend hosting, and Amazon Aurora PostgreSQL for the database.

Start with the [unified database foundation](15_Unified_Database_Design.md), the [feature database layers](16_Feature_Database_Layers.md), the [production stack](12_Production_Tech_Stack_(v2)_&_Roadmap.md), and the [build plan](13_Build_Milestones_and_Workflow.md).

Use `npm run db:migrate` with `DATABASE_URL` set to the PostgreSQL writer endpoint. The [migration instructions](15_Unified_Database_Design.md#migration) cover Aurora TLS and local verification.

The requirements and [HTML prototype](bazaari-full-app_16.html) describe the Bazaari consumer journey. The initial onboarding brief preserves the client's original requirements.

| # | Document | What it's for |
| --- | --- | --- |
| 00 | [Technical Onboarding Requirements](00_Technical_Onboarding_Requirements.md) | Client-provided brief, preserved as source of record |
| 01 | [Project Kickoff Document](01_Project_Kickoff_Document.md) | Overview, objectives, team, milestones, sign-off |
| 02 | [Functional Requirements (FRD)](02_Functional_Requirements_Document_(FRD).md) | Screen-by-screen requirements (A–E + AI/Swiggy) |
| 03 | [Technical Onboarding Checklist](03_Technical_Onboarding_Checklist.md) | TeamZ-side Week-1 setup tracker |
| 04 | [System Architecture](04_System_Architecture_Document.md) | Client/backend/infra design, data model, security |
| 05 | [API Requirements](05_API_Requirements_Document.md) | App + external APIs, traced to the FRD |
| 06 | [Project Timeline & Milestones](06_Project_Timeline_&_Milestones.md) | 12-week plan across 3 months (M0–M3) |
| 07 | [Scope & Assumptions](07_Scope_&_Assumptions.md) | In/out of scope, assumptions, acceptance criteria |
| 08 | [Client Deliverables Checklist](08_Client_Deliverables_Checklist.md) | The single list the client works through |
| 09 | [UX Wireframes (HTML/Figma)](09_UX_Wireframes_(Current_HTML_Figma).md) | Design system, screen inventory, flows |
| 10 | [Change Request Process](10_Change_Request_Process.md) | How scope changes are raised, costed, approved |
| 11 | [Technical Requirements (TRD)](11_Technical_Requirements_Document_(TRD).md) | Stack, NFR targets, security, testing, release engineering |
| 12 | [Production Tech Stack (v2) & Roadmap](12_Production_Tech_Stack_(v2)_&_Roadmap.md) | Current stack decision, AWS deployment baseline and phased product roadmap |
| 13 | [Build Milestones & Workflow](13_Build_Milestones_and_Workflow.md) | Current React Native, AWS and PostgreSQL delivery plan |
| 15 | [Unified Database Design](15_Unified_Database_Design.md) | Seven core entities, ERD, and Aurora PostgreSQL migration command |
| 16 | [Feature Database Layers](16_Feature_Database_Layers.md) | Additive data models for discovery, shopping, profile, engagement, and summaries |

## The 4 decisions that unblock the build
1. **AI Summariser** target — shop / street / products / reviews?
2. **Shop Focus** — category / live footfall / both?
3. **Virtual Street Experience** — Google Street View / 360° / stylized / custom 3D? *(critical, needed by end of Month 1)*
4. **Swiggy Instamart** scope — discovery / inventory / ordering / redirect?

## The signature user journey
`Onboard → Home (nearby markets + live rush) → Market bird's-eye map → tap to walk in → Street view → Enter shop → Browse & basket → View in 3D → Save to a collection`
