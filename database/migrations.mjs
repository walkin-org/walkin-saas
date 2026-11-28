import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

export function readMigrations(directory) {
  const filenames = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.sql'))
    .map(entry => entry.name)
    .sort();

  if (!filenames.length) throw new Error('No database migrations found.');

  return filenames.map((id, index) => {
    const expected = String(index + 1).padStart(3, '0');
    if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(id) || id.slice(0, 3) !== expected) {
      throw new Error(`Expected migration ${expected}, received ${id}.`);
    }
    const bytes = readFileSync(new URL(id, directory));
    return { id, sql: bytes.toString('utf8'), sha256: createHash('sha256').update(bytes).digest('hex') };
  });
}

export function pendingMigrations(migrations, applied) {
  for (const [index, row] of applied.entries()) {
    const expected = migrations[index];
    if (!expected || row.id !== expected.id || row.sha256 !== expected.sha256) {
      throw new Error(`Migration history differs at ${row.id}. Restore the matching migration files before retrying.`);
    }
  }
  return migrations.slice(applied.length);
}

