import assert from 'node:assert/strict';
import test from 'node:test';
import { databaseOptions } from '../config/database.js';

const host = 'studio.cluster-example.ap-south-1.rds.amazonaws.com';
const url = 'postgresql://studio_app@' + host + ':5432/studio?sslmode=verify-full';
const iam = value => databaseOptions({ DATABASE_URL: value, DATABASE_IAM_AUTH: 'true' });

test('Aurora IAM uses a password callback and verified TLS', () => {
  const options = iam(url);
  assert.equal(options.host, host);
  assert.equal(options.port, 5432);
  assert.equal(options.user, 'studio_app');
  assert.equal(options.database, 'studio');
  assert.equal(typeof options.password, 'function');
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.equal(options.connectionString, undefined);
});

test('IAM rejects unsafe destinations, passwords and connection overrides', () => {
  for (const invalid of [
    url.replace(host, 'localhost'),
    url.replace(host, host + '.example.org'),
    url.replace('@', ':static@'),
    url.replace('verify-full', 'disable'),
    url + '&host=example.org',
    url.replace('studio_app@', ''),
  ]) assert.throws(() => iam(invalid), /IAM requires/);
});

test('local password authentication still uses the original connection string', () => {
  const local = 'postgresql://studio@localhost/studio';
  assert.equal(databaseOptions({ DATABASE_URL: local }).connectionString, local);
});
