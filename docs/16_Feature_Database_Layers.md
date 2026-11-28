# Feature database layers

The [seven-table core](15_Unified_Database_Design.md) holds roles, users, roads, shops, images, products, and collector submissions. The layers below add **18 business tables** to the same Aurora PostgreSQL database. Existing shop IDs, collector evidence, and validation errors still use the core tables. See the [functional requirements](02_Functional_Requirements_Document_(FRD).md) and [MVP scope](07_Scope_&_Assumptions.md) for the source requirements.

## Discovery, maps, and street view

[Migration 003](../database/postgresql/migrations/003_discovery_and_street_view.sql) supports Home, Explore, market detail, virtual walks, and the 3D entry points in FRD B and C.

| Purpose | Storage |
| --- | --- |
| Nearby markets and market detail | `markets` holds name, city, area, location, timezone, cover image, and publication state. `roads.market_id` groups existing roads. A market's shops come from its roads. |
| Search, categories, and shop filters | `categories` supplies display labels. `shop_categories` lets one shop have multiple tags. Shops gain address, contact phone, coordinates, descriptions, price level, media references, rating/count/source, and publication state. Product rows gain category, subtitle, image, badges, and active status. |
| Market and shop rush | `rush_observations` records a timestamped level and source for exactly one market or shop, with optional expiration. Results use the latest authorized observation. Show an unknown state when the reading exceeds its expiration or configured freshness window, or when its source is unavailable. Identify estimates in the UI. |
| Map, walking, and 3D assets | `market_scenes` stores an immutable revision with a renderer mode, optional S3 layout key, and a scene manifest. A shop can reference an S3 building model. |

Before publishing a scene, validate unique node keys, the entry node, movement targets, shop anchors within the same market, and authorized asset references. Keep the manifest as one JSON document so a cached walk-through can load a consistent revision. For example:

```json
{
  "entryNodeId": "north-entrance",
  "nodes": [
    {
      "id": "north-entrance",
      "headingDegrees": 90,
      "assetKey": "markets/pilot/scenes/north.jpg",
      "links": {"forward": "textile-lane"},
      "shopIds": []
    },
    {
      "id": "textile-lane",
      "headingDegrees": 90,
      "assetKey": "markets/pilot/scenes/textile.jpg",
      "links": {"left": "north-entrance"},
      "shopIds": ["28f5b9d5-29fb-4cdd-b30e-0e06243ed964"]
    }
  ]
}
```

For consumer reads, filter the publication state, bind query parameters, and use geographic bounds before exact distance calculations. Calculate open status from the shop's opening hours and its market timezone. Import ratings with their source and display them only when the source supplied valid counts and scores.

## Basket, follows, and saved collections

[Migration 004](../database/postgresql/migrations/004_shopping_and_saved.sql) supports FRD C3 and D1.

| Table | Purpose |
| --- | --- |
| `basket_items` | Stores one quantity per user and product. Use the authenticated user from the session. Set the requested absolute quantity for a retryable write and remove the row when a user removes the item. Recalculate prices and check current availability server-side. |
| `shop_follows` | A user follows a shop once. |
| `product_favorites` | A user favorites a product once. |
| `collections` | Named lists and one private Saved list per user. Shared named lists use a random share secret. Store its hash and clear it on revocation. |
| `collection_items` | One market or shop per item, unique within the collection. An item's owner is the parent collection owner. |

A Saved toggle changes the private Saved list. Named collections keep independent membership. A share link grants read access to currently published items for its active collection. User-owned reads and writes must still check the collection owner on the backend.

## Profile, identity, and engagement

[Migration 005](../database/postgresql/migrations/005_profiles_and_engagement.sql) supports onboarding, profile and settings, push, and the optional referral and rewards features in FRD A, E, and G-07.

| Table | Purpose |
| --- | --- |
| `user_profiles` | Birth date, avatar, location label, locale, timezone, privacy preferences, push opt-in, and a unique referral code. |
| `user_identities` | Stable provider, issuer, and subject mapped to one canonical core user. The selected identity provider handles credential and OTP verification. |
| `user_consents` | Each user's accepted terms and privacy versions, with timestamps. |
| `user_addresses` | Private addresses and at most one default address per user. |
| `push_devices` | Provider token and installation identity for a user, with token rotation and revocation support. Sending requires current user opt-in and a current registration. |
| `user_referrals` | Referrer attribution for a referred user and the time it qualifies under the product rules. |
| `user_reward_events` | Idempotent reward and activity events. Sum points and derive streaks from distinct local activity days. Enable earning according to the agreed product rules. |

Link identities after verifying the provider assertion and intended account. Keep address and profile access scoped to the user. Treat push tokens as restricted backend data. The UI derives the profile QR code from the approved profile or invite link. App authentication still uses the core session record.

## AI summary cache

[Migration 006](../database/postgresql/migrations/006_summary_cache.sql) supports FRD F. A summary belongs to exactly one market, shop, or product. When the selected feature summarizes reviews, it uses the shop reference with the separate `shop_reviews` target kind.

The cache identity includes the target kind and ID, source revision, model, prompt version, and locale. Generate only from authorized source content. Use a cached summary for the same inputs within its validity period. Changing source data changes the cache key. The API handles generation and provider failure.

## Integration boundaries

The feature layers provide persistence for the documented MVP and conditional features. The React Native app and AWS APIs still own the feature flows. Use the selected provider for OTP, analytics, crash reporting, map tiles, rendering, AI generation, and notification delivery. Swiggy discovery, inventory, ordering, or redirect follows the existing product decision gate. The scope document places checkout, payment credentials, order fulfillment, review authoring, and wider platform work in later phases.

## Apply and verify

```powershell
npm run db:migrate
node --test test/postgresql-database.test.mjs
```

Set `DATABASE_URL` for migrations and use a disposable local PostgreSQL server through `WALKIN_TEST_DATABASE_URL` for integration tests. The runner applies each PostgreSQL migration once to the `walkin` schema. Roads acquire a nullable market reference. Shops default to draft until published through the consumer catalog workflow.

