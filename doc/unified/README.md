# Walkin SaaS API design

The [OpenAPI contract](05-openapi.json) and [integration guide](05-saas-api-guide.md) describe the planned SaaS API under `/api/v1`. The proposed API includes capabilities beyond the current product schema.

Use the [Aurora PostgreSQL design](../../docs/15_Unified_Database_Design.md) and [feature layers](../../docs/16_Feature_Database_Layers.md) for current table definitions and migration setup. Run `node --test test/saas-api-contract.test.mjs` to check the contract's references and operation metadata.

