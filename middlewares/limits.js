import { isIPv6 } from 'node:net';

// One key per client network: IPv4 address, or the /64 prefix of an IPv6 address so a
// single subscriber cannot rotate through addresses to dodge a limit.
export function clientKey(req) {
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown').split('%')[0];
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!isIPv6(ip)) return ip;
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return groups.slice(0, 4).map(group => group.replace(/^0+(?=.)/, '').toLowerCase()).join(':') + '::/64';
}

// Fixed-window in-memory limiter for general request volume. Sign-in throttling is stored in
// the database instead (controllers/access.js) so it holds across restarts and instances.
export function rateLimit({ limit, windowMs = 60000, key }) {
  const buckets = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [name, bucket] of buckets) if (bucket.until <= now) buckets.delete(name);
  }, windowMs).unref();
  return (req, res, next) => {
    const name = key(req);
    if (!name) return next();
    const now = Date.now();
    let bucket = buckets.get(name);
    if (!bucket || bucket.until <= now) {
      if (buckets.size > 200000) buckets.clear();
      bucket = { count: 0, until: now + windowMs };
      buckets.set(name, bucket);
    }
    if (++bucket.count > limit) {
      res.set('Retry-After', String(Math.ceil((bucket.until - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Slow down and try again shortly.' });
    }
    next();
  };
}
