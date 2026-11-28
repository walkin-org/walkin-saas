# TeamZ × Client — Technical Onboarding & Project Setup Requirements

### Flutter Mobile Application (MVP) — Project "Bazaari"

> This is the provided technical onboarding document, preserved verbatim as the
> source of record. All other documents in this folder are derived from it and from the
> approved UI wireframe (`bazaari-full-app_16.html`).

---

## Purpose

This document outlines the technical requirements, access, and project assets required from the client before development begins. Providing these deliverables upfront ensures a smooth onboarding process, minimizes setup delays, and enables the TeamZ development team to commence implementation efficiently.

---

# 1. Dedicated Project Email (Mandatory)

Please create a dedicated email address exclusively for this project. This email will act as the primary owner of all technical assets and third-party services.

### Suggested Format

* tech@yourcompany.com
* app@yourcompany.com
* project@yourcompany.com

### This email will be used for:

* GitHub Organization
* Firebase
* Google Cloud Platform
* AWS (if selected)
* Google Maps APIs
* Google Play Console
* Apple Developer Account (if applicable)
* Third-party API integrations
* Future ownership transfer within your organization

---

# 2. GitHub Setup

Please provide one of the following:

* Access to your existing GitHub Organization, **OR**
* Create a new GitHub Organization using the project email.

### Repository Structure

* Flutter Mobile Application
* Backend API (if applicable)
* Documentation Repository (optional)

### Recommended Configuration

* Main Branch
* Development Branch
* Branch Protection Rules
* GitHub Issues
* GitHub Projects
* Pull Request Reviews
* GitHub Actions (Optional CI/CD)

---

# 3. Cloud Infrastructure

The application backend and related services can be hosted on either **Amazon Web Services (AWS)** or **Google Cloud Platform (GCP)**. If your organization already has cloud infrastructure, please provide the required access. Otherwise, TeamZ can assist in provisioning and configuring the environment.

## Option A — Amazon Web Services (AWS)

AWS is recommended for organizations planning to build a highly scalable, enterprise-grade platform with advanced infrastructure requirements.

**Advantages:** Highly scalable architecture · Extensive global infrastructure · Mature cloud ecosystem · Strong security and compliance features · Excellent for large backend systems · Supports microservices architecture · Suitable for long-term enterprise applications.

| Service | Purpose |
| --- | --- |
| EC2 | Application Servers |
| Elastic Beanstalk / ECS | Application Deployment |
| RDS | Managed Database |
| S3 | Image & File Storage |
| CloudFront | Content Delivery Network |
| Route 53 | DNS Management |
| IAM | User & Access Management |
| CloudWatch | Monitoring & Logs |

## Option B — Google Cloud Platform (GCP)

GCP is particularly suitable for Flutter-based mobile applications and products that integrate with Google's ecosystem.

**Advantages:** Native integration with Firebase · Excellent support for Flutter applications · Seamless Google Maps integration · Optimized for location-based applications · Faster MVP deployment · Cost-effective for startups · Easy integration with AI services like Gemini and Vertex AI.

| Service | Purpose |
| --- | --- |
| Cloud Run | Backend Hosting |
| App Engine | Application Hosting |
| Compute Engine | Virtual Machines |
| Cloud SQL | Managed Database |
| Cloud Storage | Media Storage |
| Firebase | Authentication, Notifications & Analytics |
| Cloud Functions | Serverless Functions |
| IAM | Identity & Access Management |
| Cloud Monitoring | Logs & Monitoring |

## TeamZ Recommendation

Considering the proposed MVP includes a Flutter mobile application, Google Maps integration, virtual street navigation, street-view experience, location services, potential Firebase integration, and AI-powered summarisation — **Google Cloud Platform (GCP)** is recommended as the preferred cloud platform for the MVP due to its seamless integration with Google's ecosystem, simplified deployment, and strong support for mobile-first applications.

Should the platform evolve into a larger enterprise solution with extensive backend services and high traffic, AWS can be adopted in future phases or selected from the outset based on business requirements.

## Cloud Access Required

Once the cloud platform has been finalized, please provide: Project/Account Access · Billing Enabled · IAM/User Permissions · Environment Details (Development, Staging, Production) · Database Access (if applicable) · Storage Bucket Access · Service Account Credentials · DNS Access (if applicable).

---

# 4. Firebase (Recommended)

Please create or provide access to an existing Firebase project.

**Services Required:** Firebase Authentication · Cloud Firestore (if applicable) · Cloud Storage · Firebase Cloud Messaging (Push Notifications) · Crashlytics · Analytics · Remote Config (Optional) · Cloud Functions (Optional).

---

# 5. Google Cloud APIs

As this application relies on location-based experiences, please enable the following APIs.

**Required APIs:** Maps SDK · Places API · Geocoding API · Directions API · Street View API.

Ensure billing is enabled for API usage.

---

# 6. Backend Information

If backend services already exist, kindly provide: API Documentation · Base URL · Authentication Method · Staging Environment · Production Environment · Database Details.

If backend development is included within the agreed scope, TeamZ will design and implement the required APIs.

---

# 7. Brand Assets

Please share: Logo (SVG/PNG) · Brand Guidelines · Color Palette · Typography · App Icon · Splash Screen Assets · Figma Design Files (if available).

---

# 8. Product & Shop Data

Please provide available business data including: Shop List · Shop Categories · Product Catalogue · Product Images · Business Description · Contact Details · Operating Hours · Address · Latitude & Longitude (if available).

**Preferred Formats:** Excel · CSV · Google Sheets · API.

---

# 9. Third-Party Integrations

Please share documentation or credentials for planned integrations. Examples: Swiggy Instamart MCP/API · Authentication Provider · Payment Gateway · SMS Provider · Email Service · WhatsApp Business API · Analytics Tools.

---

# 10. Mobile Application Accounts

**Android:** Google Play Console Access.
**iOS (If Applicable):** Apple Developer Account Access.

Publishing can also be performed during the release phase if preferred.

---

# 11. User Roles

Please define expected application users. Examples: Customer · Shop Owner · Admin · Super Admin. Please include expected permissions for each role.

---

# 12. Functional Clarifications Required

**A. AI Summariser** — what should be summarised? (Individual Shop · Entire Street · Product Listings · Customer Reviews · Other)

**B. Shop Focus** — Shop Category / Specialty · Live Footfall / Occupancy · Both.

**C. Virtual Street Experience** — Google Street View · 360° Photography · Stylized Experience · Custom 3D Environment.

**D. Swiggy Instamart MCP Integration** — Product Discovery · Live Inventory · Ordering · Checkout Redirection · Other.

---

# 13. Communication

Please nominate a Business Point of Contact and a Technical Point of Contact. Preferred channels: Email · WhatsApp · Slack · Microsoft Teams.

---

# 14. Deliverables Required Before Project Kickoff

✅ Dedicated Project Email · ✅ GitHub Organization / Repository Access · ✅ Cloud Platform Access (AWS or GCP) · ✅ Firebase Project Access · ✅ Google Maps API Access · ✅ Backend/API Documentation (if available) · ✅ Brand Assets · ✅ Product & Shop Data · ✅ Design Files (if available) · ✅ Third-Party API Credentials · ✅ Google Play Console Access (when applicable) · ✅ Functional Clarifications · ✅ Business & Technical Point of Contact.

---

# Next Steps

Upon receiving the above deliverables, TeamZ will:

1. Configure the complete development environment.
2. Set up source code repositories and project structure.
3. Configure cloud infrastructure and required services.
4. Establish CI/CD (if applicable).
5. Initialize the Flutter application architecture.
6. Begin development of the approved MVP features in accordance with the agreed project scope and milestones.
