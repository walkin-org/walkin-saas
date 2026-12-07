# Walkin SaaS API design

The [OpenAPI contract](05-openapi.json) and [integration guide](05-saas-api-guide.md) describe the planned SaaS API under `/api/v1`. The proposed API includes capabilities beyond the current product schema.

The implemented single-installation Android/admin API is documented at the running server's `/api/docs/` and `/api/openapi.json`, with setup in the [repository README](../../README.md#swagger-api-testing). It uses `/api/v1` for product features and differs from this future multi-tenant contract. Do not use this static design file to generate clients for the running API.

Use the [Aurora PostgreSQL design](../../docs/15_Unified_Database_Design.md) and [feature layers](../../docs/16_Feature_Database_Layers.md) for current table definitions and migration setup. Run `node --test test/saas-api-contract.test.mjs` to check the contract's references and operation metadata.

