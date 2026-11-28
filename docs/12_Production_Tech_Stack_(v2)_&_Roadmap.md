# 12 · Production Technology Stack & Roadmap

**Project:** Walkin / Bazaari / Street View  
**Stack decision:** 26 November 2026

## 1. Current stack

| Layer | Choice |
| --- | --- |
| Mobile app | React Native for Android and iOS. Expo is the mobile tooling planned in the unified design. Native rendering modules follow the selected React Native build workflow. |
| Backend | HTTPS REST services on AWS. The unified design retains the independent Node.js SaaS and mobile APIs described in the earlier brief. |
| Central business database | Amazon Aurora PostgreSQL, using the [unified core design](15_Unified_Database_Design.md) and [feature layers](16_Feature_Database_Layers.md). |
| Media | Private Amazon S3 objects, with metadata and access rules in the backend. |
| Maps and 3D | Google Maps Platform remains a mapping integration. The earlier optional Unity/Cesium work follows the rendering decision in the build plan. |

The SaaS web dashboard in the current repository uses React. React Native applies to the mobile application. The consumer requirements and field collection requirements describe separate audiences and permission scopes. Use the existing canonical shop identity when exposing a consumer view. The consumer API requirements and the planned [SaaS OpenAPI contract](../doc/unified/05-openapi.json) cover their respective surfaces.

## 2. AWS deployment baseline

Use the Aurora PostgreSQL cluster writer endpoint for the API and migrations. The backend connects over verified TLS from a network authorized for the cluster. Store media in private S3. Plan application-role grants and test backup recovery during staging. [Aurora writer endpoint](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Aurora.Endpoints.Cluster.html), [Aurora PostgreSQL TLS](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/AuroraPostgreSQL.Security.html).

## 3. Product integrations and platform choices

- The mobile app gets application state through the HTTPS API. Keep session credentials in platform-backed secure storage.
- Keep phone, social and email sign-in requirements in the FRD. Finalize the AWS-compatible identity integration against those flows and the shared identity model. Keep media URLs and access decisions server-side.
- Unity as a Library and a React Native native bridge remain a candidate for immersive views. Validate Android and iOS embedding, lifecycle, device performance and the 2D fallback if the product selects that path. Google Photorealistic 3D Tiles remain a separate coverage and licensing decision.
- Keep Google Maps, push, telemetry and AI integrations subject to their existing product and provider decisions. Operate the AI summariser through the backend with server-held credentials and usage controls.

## 4. Relationship to prior plans

The Flutter/GCP and Flutter/Supabase plans record earlier stack choices. This document specifies the current implementation stack. The original onboarding brief and the prototype retain their role as product references. Use the [system architecture](04_System_Architecture_Document.md) and [build plan](13_Build_Milestones_and_Workflow.md) to apply the stack to the approved features.

---

## 5. Phased Roadmap

| Phase | Focus | Stack activated |
| --- | --- | --- |
| **Phase 1 — MVP (3 months)** | The Bazaari consumer journey (FRD A–F): onboarding, discover, market map, street view, shop, saved, profile, AI summariser | React Native + Google Maps integration + AWS-hosted REST + Aurora PostgreSQL + private S3 |
| **Phase 2 — Immersive 3D** | Unity modules: 3D scenes, virtual tours, venues/campuses/events, interactive POIs | + Unity (Unity-as-a-Library) + JSON bridge |
| **Phase 3 — Global geospatial** | City-scale / global streamed 3D | + Cesium for Unity + Google Photorealistic 3D Tiles (Map Tiles API) |
| **Phase 4 — Real-time & AI** | Live tracking/presence/chat, AR (AR Foundation / ARKit / ARCore), AI assistants & avatars, spatial audio, voice, live streaming, multiplayer/collaborative, digital-twin simulations | + real-time transport, search and AI providers selected for the requirements, plus AR SDKs |

This avoids the cost and complexity of building everything in 3D from day one, while giving a clear path to a much more immersive platform as the product matures.

---

## 6. Future Integrations (backlog)
AR Foundation (Unity) · Apple ARKit · Google ARCore · AI-powered avatars · spatial audio · voice assistant · live streaming · multiplayer collaborative experiences · digital-twin simulations.


