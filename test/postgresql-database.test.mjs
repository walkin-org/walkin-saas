import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { migratePostgres } from '../database/postgresql/migrate.mjs';
import { hasTestEngine, openTestEngine } from '../test-support/postgres.mjs';

const options = { skip: !hasTestEngine && 'Set WALKIN_TEST_DATABASE_URL to a local PostgreSQL server' };
const revisions = [
  '001_core.sql', '002_validation_errors.sql', '003_discovery_and_street_view.sql',
  '004_shopping_and_saved.sql', '005_profiles_and_engagement.sql', '006_summary_cache.sql',
  '007_road_geometry.sql', '008_road_surveys.sql', '009_capture_attempts.sql',
  '010_image_review.sql', '011_strip_publication.sql', '012_strip_reports.sql', '013_strip_cache.sql', '014_adaptive_images.sql',
];

async function insert(client, table, fields) {
  const columns = Object.keys(fields);
  const placeholders = columns.map((_, index) => '$' + (index + 1));
  const { rows: [row] } = await client.query(
    `INSERT INTO walkin.${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
    Object.values(fields),
  );
  return row;
}

test('PostgreSQL migration runner installs all migrations and replays safely', options, async t => {
  const client = await openTestEngine(t);
  await client.query('CREATE TABLE public.users (legacy_id text)');
  assert.deepEqual(await migratePostgres(client), revisions);
  assert.deepEqual(await migratePostgres(client), []);
  const { rows: [tables] } = await client.query("SELECT count(*)::integer FROM pg_tables WHERE schemaname='walkin' AND tablename <> '_walkin_migrations'");
  assert.equal(tables.count, 40);
  const { rows: [legacy] } = await client.query("SELECT count(*)::integer FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='legacy_id'");
  assert.equal(legacy.count, 1);

  await client.query("UPDATE walkin._walkin_migrations SET sha256=repeat('0',64) WHERE id=$1", [revisions[0]]);
  await assert.rejects(migratePostgres(client), /Migration history differs/);
});

test('PostgreSQL migration rolls back a failing series and rejects untracked schemas', options, async t => {
  const client = await openTestEngine(t);
  const path = mkdtempSync(join(tmpdir(), 'walkin-postgres-test-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  const directory = pathToFileURL(path + sep);
  writeFileSync(new URL('001_probe.sql', directory), 'CREATE TABLE walkin.probe (id integer);');
  writeFileSync(new URL('002_broken.sql', directory), 'INSERT INTO walkin.missing VALUES (1);');
  await assert.rejects(migratePostgres(client, directory), { code: '42P01' });
  const { rows: [schema] } = await client.query("SELECT to_regnamespace('walkin') AS name");
  assert.equal(schema.name, null);

  await client.query('CREATE SCHEMA walkin');
  await client.query('CREATE TABLE walkin.external_table (id integer)');
  await assert.rejects(migratePostgres(client), /without a migration ledger/);
});

test('PostgreSQL roles, validation errors, and submitted evidence match the core contract', options, async t => {
  const client = await openTestEngine(t);
  await migratePostgres(client);
  const { rows: roles } = await client.query('SELECT id, tag FROM walkin.roles ORDER BY tag');
  assert.deepEqual(roles.map(row => row.tag), ['admin', 'business', 'super_admin', 'user', 'volunteer']);
  const { id: viewer, role_id } = await insert(client, 'users', { email: 'Viewer@example.test', display_name: 'Viewer' });
  assert.equal(role_id, roles.find(row => row.tag === 'user').id);
  await assert.rejects(insert(client, 'users', { email: 'viewer@example.test', display_name: 'Duplicate' }), { code: '23505' });
  const { id: volunteer } = await insert(client, 'users', {
    email: 'collector@example.test', display_name: 'Collector', role_id: roles.find(row => row.tag === 'volunteer').id,
  });
  const { id: shop } = await insert(client, 'shops', { name: 'Shop' });
  const { id: other } = await insert(client, 'shops', { name: 'Another shop' });
  const { id: image } = await insert(client, 'shop_images', { shop_id: shop, front_image_key: 'front.jpg' });
  const { id: product, discount_minor } = await insert(client, 'shop_products', {
    shop_id: shop, name: 'Tea', quantity_available: 10, price_minor: 500, sale_price_minor: 400, currency: 'INR',
  });
  assert.equal(Number(discount_minor), 100);
  assert.ok(product);
  const fields = { collector_user_id: volunteer, shop_id: shop, collection_type: 'image', shop_image_id: image };
  await assert.rejects(insert(client, 'data_collections', { ...fields, collector_user_id: viewer }), { code: '23514' });
  await assert.rejects(insert(client, 'data_collections', { ...fields, shop_id: other }), { code: '23503' });
  const { id, validation_data } = await insert(client, 'data_collections', fields);
  assert.equal(validation_data, null);
  await assert.rejects(client.query("UPDATE walkin.shop_images SET front_image_key='other.jpg' WHERE id=$1", [image]), { code: '23514' });
  const validate = 'UPDATE walkin.data_collections SET validation_data=false, validated_at=now(), error_logs_validation=$1 WHERE id=$2';
  await assert.rejects(client.query(validate, ['[]', id]), { code: '23514' });
  await assert.rejects(client.query(validate, ['["bad"]', id]), { code: '23514' });
  await client.query(validate, ['[{"code":"blurry","message":"Retake front photo"}]', id]);
  const { rows: errors } = await client.query('SELECT error_index::integer, code, message FROM walkin.collection_validation_errors WHERE submission_id=$1', [id]);
  assert.deepEqual(errors, [{ error_index: 0, code: 'blurry', message: 'Retake front photo' }]);
});

test('PostgreSQL feature layers preserve discovery, sharing, profile, and summary constraints', options, async t => {
  const client = await openTestEngine(t);
  await migratePostgres(client);
  const { id: user } = await insert(client, 'users', { email: 'user@example.test', display_name: 'User' });
  const { id: market } = await insert(client, 'markets', {
    name: 'Market', city: 'Chennai', latitude: 13, longitude: 80, timezone: 'Asia/Kolkata',
  });
  const { id: road } = await insert(client, 'roads', { market_id: market, name: 'North lane', location: 'North entrance' });
  const { id: shop } = await insert(client, 'shops', { road_id: road, name: 'Shop' });
  await assert.rejects(client.query('UPDATE walkin.shops SET latitude=10 WHERE id=$1', [shop]), { code: '23514' });
  await assert.rejects(client.query('UPDATE walkin.shops SET rating=4.0, rating_count=8 WHERE id=$1', [shop]), { code: '23514' });
  const rush = { level: 'low', source_kind: 'manual', source_label: 'Count', observed_at: '2026-11-26T10:00:00Z' };
  await assert.rejects(insert(client, 'rush_observations', { ...rush, shop_id: shop, market_id: market }), { code: '23514' });
  const { id: scene } = await insert(client, 'market_scenes', {
    market_id: market, revision: 1, render_mode: 'stylized', manifest_json: '{}',
  });
  await assert.rejects(client.query('UPDATE walkin.market_scenes SET revision=2 WHERE id=$1', [scene]), { code: '23514' });

  const { id: collection } = await insert(client, 'collections', { user_id: user, name: 'Weekend' });
  await assert.rejects(insert(client, 'collection_items', { collection_id: collection, market_id: market, shop_id: shop }), { code: '23514' });
  await assert.rejects(client.query("UPDATE walkin.collections SET visibility='shared' WHERE id=$1", [collection]), { code: '23514' });
  await assert.rejects(insert(client, 'user_profiles', { user_id: user, date_of_birth: '2026-02-30' }), { code: '22008' });
  const summary = {
    target_kind: 'shop', shop_id: shop, source_revision: 'v1', model_key: 'test',
    prompt_version: 'v1', locale: 'en', summary_text: 'A sample summary.',
  };
  await insert(client, 'ai_summaries', summary);
  await assert.rejects(insert(client, 'ai_summaries', { ...summary, shop_id: randomUUID() }), { code: '23503' });
  await assert.rejects(insert(client, 'ai_summaries', summary), { code: '23505' });
  await insert(client, 'ai_summaries', { ...summary, source_revision: 'v2' });
});

