import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const env = process.env;
const directory = path.resolve(env.DATA_DIR || 'data');
const photoDirectory = path.join(directory, 'photos');

// Smaller copies for screens that do not need the original. They never enlarge a photo.
export const photoSizes = {
  small: { width: 720, height: 1280, quality: 70 },
  medium: { width: 1280, height: 1920, quality: 76 },
};

// Decoding a large photo takes a lot of memory, so only two are resized at a time.
let free = 2;
const waiting = [];
export async function resizePhoto(bytes, size) {
  const { width, height, quality } = photoSizes[size];
  if (free) free--;
  else await new Promise(resolve => waiting.push(resolve));
  try {
    return await sharp(bytes, { limitInputPixels: 40000000 }).rotate()
      .resize({ width, height, fit: 'inside', withoutEnlargement: true }).webp({ quality }).toBuffer();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else free++;
  }
}

// Keep live uploads separate from the legacy import source below.
export function storefrontPhotos(settings = env, client) {
  const Bucket = settings.STOREFRONT_PHOTO_BUCKET;
  if (!Bucket || settings.DATABASE_MODE === 'local') return null;
  client ??= new S3Client({ region: settings.AWS_REGION });
  const object = Key => {
    if (!/^storefronts\/[0-9a-f-]{36}(-small|-medium)?$/.test(Key)) throw new Error('Invalid storefront photo key.');
    return { Bucket, Key };
  };
  const write = (key, bytes, mime) => client.send(new PutObjectCommand({
    ...object(key), Body: bytes, ContentType: mime, ServerSideEncryption: 'AES256', IfNoneMatch: '*',
  }));
  async function get(key) {
    const response = await client.send(new GetObjectCommand(object(key)));
    return Buffer.from(await response.Body.transformToByteArray());
  }
  async function remove(key) {
    const keys = [key, ...Object.keys(photoSizes).map(size => key + '-' + size)];
    const results = await Promise.allSettled(keys.map(async item => client.send(new DeleteObjectCommand(object(item)))));
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
  async function make(key, size, original, stillUsed) {
    const copy = await resizePhoto(original, size);
    try {
      await write(key + '-' + size, copy, 'image/webp');
      // The photo may have been deleted or replaced meanwhile. Do not leave its copy behind.
      if (stillUsed && !await stillUsed()) await remove(key);
    } catch (error) {
      // Another server may have stored the same copy first. Either way this one can be shown.
      if (error.name !== 'PreconditionFailed') console.error('Photo copy not stored for ' + key + ': ' + error.message);
    }
    return copy;
  }
  const making = new Map();
  return {
    get, remove,
    async put(bytes, mime) {
      const key = 'storefronts/' + randomUUID();
      await write(key, bytes, mime);
      // A copy that fails here is made when it is first needed.
      const copies = await Promise.allSettled(Object.keys(photoSizes).map(size => make(key, size, bytes)));
      for (const copy of copies) if (copy.status === 'rejected') console.error('Photo copy not made for ' + key + ': ' + copy.reason.message);
      return key;
    },
    // A smaller copy as WebP. Photos stored before copies existed get theirs on first use.
    async copy(key, size, stillUsed) {
      const name = key + '-' + size;
      try {
        return await get(name);
      } catch (error) {
        // Without permission to list the bucket, S3 reports a missing object as AccessDenied.
        if (!['NoSuchKey', 'NotFound', 'AccessDenied'].includes(error.name)) throw error;
      }
      if (!making.has(name)) {
        making.set(name, get(key).then(original => make(key, size, original, stillUsed)).finally(() => making.delete(name)));
      }
      return making.get(name);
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
