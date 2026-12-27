// Storefront photos in S3, exercised with an in-memory stand-in for the S3 client.
// No AWS request is made.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { photoSizes, storefrontPhotos } from '../config/photos.js';
import { resizeStoredPhotos } from '../database/resize-photos.mjs';
import { storefrontController } from '../controllers/storefront.js';

function fakeS3() {
  const objects = new Map();
  return {
    objects,
    async send(command) {
      const { Bucket, Key, Body, ContentType, ServerSideEncryption } = command.input;
      assert.equal(Bucket, 'test-bucket');
      switch (command.constructor.name) {
        case 'PutObjectCommand':
          assert.equal(ServerSideEncryption, 'AES256');
          objects.set(Key, { Body, ContentType });
          return {};
        case 'GetObjectCommand': {
          const object = objects.get(Key);
          if (!object) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
          return { Body: { transformToByteArray: async () => new Uint8Array(object.Body) } };
        }
        case 'DeleteObjectCommand':
          objects.delete(Key);
          return {};
        default: throw new Error('Unexpected command ' + command.constructor.name);
      }
    },
  };
}
function response() {
  const res = { statusCode: 200, headers: {} };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; return res; };
  res.type = mime => { res.headers.type = mime; return res; };
  res.send = body => { res.body = body; return res; };
  res.set = (name, value) => { res.headers[name] = value; return res; };
  res.end = () => res;
  res.sendStatus = code => { res.statusCode = code; return res; };
  return res;
}

const request = (id, size, tag) => ({ params: { id }, query: size === undefined ? {} : { size }, get: () => tag });
const copiesOf = key => [key, ...Object.keys(photoSizes).map(size => key + '-' + size)];

test('storage is off without a bucket and in local database mode', () => {
  assert.equal(storefrontPhotos({}), null);
  assert.equal(storefrontPhotos({ STOREFRONT_PHOTO_BUCKET: 'test-bucket', DATABASE_MODE: 'local' }), null);
});

test('only storefront photo keys are accepted', async () => {
  const photos = storefrontPhotos({ STOREFRONT_PHOTO_BUCKET: 'test-bucket' }, fakeS3());
  for (const key of ['../secrets', 'storefronts/../x', 'other/3b241101-e2bb-4255-8caf-4136c566a962', '']) {
    await assert.rejects(photos.get(key), /Invalid storefront photo key/);
    await assert.rejects(photos.remove(key), /Invalid storefront photo key/);
  }
});

test('create, read and replace keep bytes in the bucket and only the key in the row', async () => {
  const s3 = fakeS3();
  const photos = storefrontPhotos({ STOREFRONT_PHOTO_BUCKET: 'test-bucket' }, s3);
  const rows = new Map();
  const catalog = {
    add: async (row, bytes, key) => { rows.set(row.id, { ...row, photo_bytes: bytes, photo_key: key }); },
    photo: async id => rows.get(id),
    run: async (sql, args) => {
      if (sql.startsWith('SELECT count')) return [{ recent: 0 }];
      if (sql.startsWith('SELECT photo_key')) return [{ photo_key: rows.get(args[0])?.photo_key }];
      assert.match(sql, /^UPDATE storefronts SET name=\$1,market=\$2,landmark=\$3,mime=\$4,photo_key=\$5,photo_bytes=NULL/);
      const row = rows.get(args.at(-1));
      if (!row) return [];
      Object.assign(row, { name: args[0], mime: args[3], photo_key: args[4], photo_bytes: null });
      return [row];
    },
  };
  const controller = storefrontController(catalog, photos);
  const image = async color => (await sharp({ create: { width: 4, height: 4, channels: 3, background: color } }).png().toBuffer()).toString('base64');
  const user = { id: 'u1', email: 'collector@example.test', role: 'collector' };

  const created = response();
  await controller.create({ user, details: { name: 'Shop', market: 'Market', landmark: '' }, body: { photo: await image('#ff0000') } }, created);
  assert.equal(created.statusCode, 201);
  const row = rows.get(created.body.id);
  assert.equal(row.photo_bytes, null);
  assert.match(row.photo_key, /^storefronts\/[0-9a-f-]{36}$/);
  assert.deepEqual([...s3.objects.keys()].sort(), copiesOf(row.photo_key).sort());
  assert.equal(s3.objects.get(row.photo_key).ContentType, 'image/png');
  assert.equal(s3.objects.get(row.photo_key + '-small').ContentType, 'image/webp');
  assert.equal(JSON.stringify(created.body).includes('photo_key'), false);

  const read = response();
  await controller.photo(request(row.id), read);
  assert.equal(read.headers.type, 'image/png');
  assert.equal((await sharp(read.body).metadata()).width, 4);

  const firstKey = row.photo_key;
  const updated = response();
  await controller.update({ user, params: { id: row.id }, details: { name: 'Shop 2', market: 'Market', landmark: '' }, body: { photo: await image('#00ff00') } }, updated);
  assert.equal(updated.statusCode, 200);
  assert.notEqual(row.photo_key, firstKey);
  assert.deepEqual([...s3.objects.keys()].sort(), copiesOf(row.photo_key).sort());

  // Permanent delete removes the row and its object. Unknown or malformed ids change nothing.
  const query = catalog.run;
  catalog.run = async (sql, args) => {
    assert.equal(sql, 'DELETE FROM storefronts WHERE id=$1 RETURNING photo_key');
    const found = rows.get(args[0]);
    if (!found) return [];
    rows.delete(args[0]);
    return [{ photo_key: found.photo_key }];
  };
  for (const storefront of ['not-an-id', '3b241101-e2bb-4255-8caf-4136c566a962']) {
    const missing = response();
    await controller.remove({ params: { storefront } }, missing);
    assert.equal(missing.statusCode, 404);
  }
  assert.equal(s3.objects.size, 3);
  const removed = response();
  await controller.remove({ params: { storefront: row.id } }, removed);
  assert.equal(removed.statusCode, 204);
  assert.equal(rows.size, 0);
  assert.equal(s3.objects.size, 0);
  rows.set(row.id, row);
  s3.objects.set(row.photo_key, { Body: Buffer.alloc(1), ContentType: 'image/png' });
  catalog.run = query;

  // A failed insert must not leave an orphaned object.
  catalog.add = async () => { throw new Error('insert failed'); };
  await assert.rejects(controller.create({ user, details: { name: 'X', market: 'Y', landmark: '' }, body: { photo: await image('#0000ff') } }, response()), /insert failed/);
  assert.equal(s3.objects.size, 1);
});

test('older photos get smaller copies on first use, once, and unchanged photos are not sent again', async () => {
  const s3 = fakeS3(), photos = storefrontPhotos({ STOREFRONT_PHOTO_BUCKET: 'test-bucket' }, s3);
  const key = 'storefronts/3b241101-e2bb-4255-8caf-4136c566a962';
  const original = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: '#336699' } }).jpeg().toBuffer();
  s3.objects.set(key, { Body: original, ContentType: 'image/jpeg' });
  let current = key;
  const controller = storefrontController({
    photo: async () => ({ mime: 'image/jpeg', photo_key: key }),
    run: async () => [{ photo_key: current }],
  }, photos);
  const load = async (...args) => { const res = response(); await controller.photo(request('a', ...args), res); return res; };

  // Ten people opening the same photo at once store one copy.
  const send = s3.send;
  let written = 0;
  s3.send = command => { if (command.constructor.name === 'PutObjectCommand') written++; return send(command); };
  const opened = await Promise.all(Array.from({ length: 10 }, () => load('small')));
  assert.equal(written, 1);
  for (const res of opened) {
    const { width, format } = await sharp(res.body).metadata();
    assert.deepEqual([res.headers.type, width, format], ['image/webp', 720, 'webp']);
  }
  assert.equal((await sharp((await load('medium')).body).metadata()).width, 1280);
  const full = await load();
  assert.equal(full.headers.type, 'image/jpeg');
  assert.deepEqual(full.body, original);
  assert.equal(full.headers['Cache-Control'], 'private, no-cache');

  const again = await load('small', opened[0].headers.ETag);
  assert.deepEqual([again.statusCode, again.body], [304, undefined]);
  assert.equal((await load('medium', opened[0].headers.ETag)).statusCode, 200);
  for (const size of ['huge', 'constructor', '', ['small']]) assert.equal((await load(size)).statusCode, 400);

  // A photo deleted while its copy is being made leaves nothing behind.
  s3.objects.delete(key + '-small');
  current = undefined;
  assert.equal((await load('small')).statusCode, 200);
  assert.equal(s3.objects.size, 0);
});

test('an upload succeeds when a copy cannot be stored, and storage outages are not hidden', async () => {
  const s3 = fakeS3(), send = s3.send;
  const photos = storefrontPhotos({ STOREFRONT_PHOTO_BUCKET: 'test-bucket' }, s3);
  s3.send = async command => {
    if (command.constructor.name === 'PutObjectCommand' && command.input.Key.endsWith('-small')) throw new Error('slow down');
    return send(command);
  };
  const key = await photos.put(await sharp({ create: { width: 9, height: 9, channels: 3, background: '#fff' } }).png().toBuffer(), 'image/png');
  assert.deepEqual([...s3.objects.keys()].sort(), [key, key + '-medium']);
  // A photo is never enlarged.
  assert.equal((await sharp(await photos.copy(key, 'medium')).metadata()).width, 9);
  s3.send = async () => { throw new Error('storage down'); };
  await assert.rejects(photos.copy(key, 'small'), /storage down/);
});

test('the one-time job makes missing copies, skips broken photos and can run again', async () => {
  const s3 = fakeS3(), photos = storefrontPhotos({ STOREFRONT_PHOTO_BUCKET: 'test-bucket' }, s3);
  const image = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#aa0' } }).png().toBuffer();
  const rows = Array.from({ length: 60 }, (_, i) => ({ id: 's' + String(i).padStart(2, '0'), photo_key: 'storefronts/3b241101-e2bb-4255-8caf-4136c566a9' + String(i).padStart(2, '0') }));
  for (const row of rows) s3.objects.set(row.photo_key, { Body: row.id === 's07' ? Buffer.from('broken') : image });
  const run = async (sql, [value]) => sql.includes('LIMIT') ? rows.filter(row => row.id > value).slice(0, 50) : rows.filter(row => row.id === value);
  for (let i = 0; i < 2; i++) assert.deepEqual(await resizeStoredPhotos(run, photos), { done: 59, failed: 1 });
  assert.equal(s3.objects.size, 60 + 59 * 2);
});
