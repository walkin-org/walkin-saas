import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectDatabase } from '../config/database.js';
import { migrateCatalog } from '../models/catalog.js';
import express from 'express';
import { accessController } from '../controllers/access.js';

test('local mode ignores remote URLs, migrates, rolls back and persists across reopen', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'walkin-local-'));
  const settings = {
    DATABASE_MODE: 'local', LOCAL_DATABASE_DIR: directory,
    DATABASE_URL: 'postgresql://unused:unused@invalid.example/walkin', NODE_ENV: 'test',
    SMTP_HOST: '', ADMIN_EMAIL: '', ADMIN_PASSWORD: '', APP_URL: 'http://127.0.0.1:3000',
  };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  let db;
  t.after(async () => {
    await db?.pool.end();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  db = await connectDatabase();
  await migrateCatalog(db);
  await db.run('CREATE TABLE local_probe (id integer PRIMARY KEY)');
  await db.run('INSERT INTO local_probe VALUES ($1)', [1]);
  await assert.rejects(db.transaction(async run => {
    await run('INSERT INTO local_probe VALUES ($1)', [2]);
    throw new Error('rollback probe');
  }), /rollback probe/);
  await Promise.all([
    db.transaction(async run => {
      await run('INSERT INTO local_probe VALUES (3)');
      await run('SELECT pg_sleep(0.02)');
      throw new Error('concurrent rollback');
    }).catch(error => assert.match(error.message, /concurrent rollback/)),
    db.run('INSERT INTO local_probe VALUES (4)'),
  ]);
  await db.pool.end();
  db = undefined;
  db = await connectDatabase();
  await migrateCatalog(db);
  assert.deepEqual(await db.run('SELECT id FROM local_probe ORDER BY id'), [{ id: 1 }, { id: 4 }]);

  const access = await accessController(db);
  const app = express();
  app.use(express.json());
  app.post('/login', access.login);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'collector@example.test', password: 'CollectorTest123!' }),
    });
    assert.equal(response.status, 200);
    const identity = await response.json();
    assert.equal(identity.role, 'collector');
    assert.equal(identity.temporary, false);
    await db.run("UPDATE users SET hash='changed-password' WHERE email='collector@example.test'");
    await accessController(db);
    assert.equal((await db.run("SELECT hash FROM users WHERE email='collector@example.test'"))[0].hash, 'changed-password');
    await db.run("DELETE FROM users WHERE email='collector@example.test'");
    process.env.DATABASE_MODE = 'postgres';
    await accessController(db);
    assert.deepEqual(await db.run("SELECT id FROM users WHERE role='collector'"), []);
    process.env.DATABASE_MODE = 'local';
    process.env.NODE_ENV = 'production';
    await accessController(db);
    assert.deepEqual(await db.run("SELECT id FROM users WHERE role='collector'"), []);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  process.env.NODE_ENV = 'production';
  await assert.rejects(connectDatabase(), /development only/);
});
