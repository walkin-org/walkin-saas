import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const env = process.env;
const directory = path.resolve(env.DATA_DIR || 'data');
const photoDirectory = path.join(directory, 'photos');

// Keep live uploads separate from the legacy import source below.
export function storefrontPhotos(settings = env, client) {
  const Bucket = settings.STOREFRONT_PHOTO_BUCKET;
  if (!Bucket || settings.DATABASE_MODE === 'local') return null;
  client ??= new S3Client({ region: settings.AWS_REGION });
  const object = Key => {
    if (!/^storefronts\/[0-9a-f-]{36}$/.test(Key)) throw new Error('Invalid storefront photo key.');
    return { Bucket, Key };
  };
  return {
    async put(bytes, mime) {
      const key = 'storefronts/' + randomUUID();
      await client.send(new PutObjectCommand({
        ...object(key), Body: bytes, ContentType: mime, ServerSideEncryption: 'AES256', IfNoneMatch: '*',
      }));
      return key;
    },
    async get(key) {
      const response = await client.send(new GetObjectCommand(object(key)));
      return Buffer.from(await response.Body.transformToByteArray());
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand(object(key)));
    },
  };
}

export function legacyPhotoReader() {
  if (env.S3_ENDPOINT && !env.S3_BUCKET) throw new Error('S3_BUCKET is required with S3_ENDPOINT');
  if (env.S3_BUCKET) {
    const client = new S3Client({ region: env.AWS_REGION || (env.S3_ENDPOINT ? 'auto' : 'us-east-1'), endpoint: env.S3_ENDPOINT || undefined });
    const object = id => ({ Bucket: env.S3_BUCKET, Key: 'storefronts/' + id });
    return async id => {
      if (typeof id !== 'string' || !/^[\w.-]+$/.test(id)) throw new Error('Unsafe legacy photo id: ' + id);
      const response = await client.send(new GetObjectCommand(object(id)));
      return Buffer.from(await response.Body.transformToByteArray());
    };
  }
  return id => {
    if (typeof id !== 'string' || !/^[\w.-]+$/.test(id) || id === '.' || id === '..') throw new Error('Unsafe legacy photo id: ' + id);
    return readFile(path.join(photoDirectory, id));
  };
}
