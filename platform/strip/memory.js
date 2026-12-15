// Process-local cache for published strip pages and processed photos.
// Entries are keyed by values that never change meaning: an immutable storage key, or a
// snapshot generation that is replaced whenever visibility changes. Callers still check
// visibility in PostgreSQL before serving an entry, so nothing here grants access.
export function memoryCache(limitBytes, itemBytes = 512 * 1024) {
  const items = new Map();
  let used = 0;
  const drop = key => {
    const item = items.get(key);
    if (!item) return;
    items.delete(key);
    used -= item.size;
  };
  return {
    get(key) {
      const item = items.get(key);
      if (!item) return undefined;
      // Re-insert to mark as most recently used.
      items.delete(key);
      items.set(key, item);
      return item.value;
    },
    set(key, value, size) {
      if (!Number.isInteger(size) || size < 0 || size > itemBytes || size > limitBytes) return;
      drop(key);
      items.set(key, { value, size });
      used += size;
      for (const oldest of items.keys()) {
        if (used <= limitBytes) break;
        drop(oldest);
      }
    },
    delete: drop,
    get bytes() { return used; },
    get count() { return items.size; },
  };
}

// STRIP_MEMORY_MB sets the ceiling. Zero turns the cache off.
export function stripMemory(env = process.env) {
  const megabytes = env.STRIP_MEMORY_MB === undefined || env.STRIP_MEMORY_MB === '' ? 64 : Number(env.STRIP_MEMORY_MB);
  if (!Number.isInteger(megabytes) || megabytes < 0 || megabytes > 1024) throw Error('STRIP_MEMORY_MB must be a whole number from 0 to 1024.');
  return megabytes ? memoryCache(megabytes * 1024 * 1024) : null;
}
