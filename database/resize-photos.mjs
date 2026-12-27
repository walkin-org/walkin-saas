// Makes the small and medium copies of photos stored in S3 before copies existed, and exits.
// Optional: the server makes a missing copy on first use, this only spares users that wait.
// Safe to stop and run again. Originals and database rows are not changed.
import { connectDatabase } from '../config/database.js';
import { photoSizes, storefrontPhotos } from '../config/photos.js';

export async function resizeStoredPhotos(run, photos) {
  let after = '', done = 0, failed = 0;
  for (;;) {
    const rows = await run('SELECT id,photo_key FROM storefronts WHERE photo_key IS NOT NULL AND id>$1 ORDER BY id LIMIT 50', [after]);
    if (!rows.length) return { done, failed };
    for (const { id, photo_key: key } of rows) {
      const stillUsed = async () => (await run('SELECT photo_key FROM storefronts WHERE id=$1', [id]))[0]?.photo_key === key;
      try {
        for (const size of Object.keys(photoSizes)) await photos.copy(key, size, stillUsed);
        done++;
      } catch (error) {
        failed++;
        console.error('Photo of storefront ' + id + ' skipped: ' + error.message);
      }
    }
    after = rows.at(-1).id;
  }
}

if (import.meta.main) {
  const photos = storefrontPhotos();
  if (!photos) {
    console.log('STOREFRONT_PHOTO_BUCKET is not set. Photos kept in the database need no copies.');
  } else {
    const db = await connectDatabase();
    try {
      const { done, failed } = await resizeStoredPhotos(db.run, photos);
      console.log(`${done} photos have their smaller copies, ${failed} failed.`);
      if (failed) process.exitCode = 1;
    } finally {
      await db.pool.end();
    }
  }
}
