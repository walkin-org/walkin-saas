import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { createMailer } from '../config/mail.js';
import { requireSession } from '../middlewares/access.js';
import { clientKey } from '../middlewares/limits.js';

const derive = promisify(scrypt);
const token = () => randomBytes(24).toString('base64url');
const tokenPattern = /^[\w-]{32}$/;
const digest = value => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();
const emailPattern = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const validEmail = value => typeof value === 'string' && value.length <= 254 && emailPattern.test(value);
const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 256;
const fail = (res, status, error) => res.status(status).json({ error });

// scrypt at N=2^15, r=8, p=3 (OWASP minimum). Parameters are stored with each hash so the
// cost can be raised later; older "salt:key" hashes still verify and are upgraded on sign-in.
const COST = { N: 32768, r: 8, p: 3 };
const maxmem = 96 * 1024 * 1024;
async function hash(password, salt = token()) {
  const key = await derive(password, salt, 64, { ...COST, maxmem });
  return ['scrypt', COST.N, COST.r, COST.p, salt, key.toString('hex')].join(':');
}
function parseHash(stored) {
  const parts = typeof stored === 'string' ? stored.split(':') : [];
  if (parts.length === 2) return { salt: parts[0], key: parts[1], options: {}, current: false };
  if (parts.length === 6 && parts[0] === 'scrypt') {
    const [N, r, p] = parts.slice(1, 4).map(Number);
    return { salt: parts[4], key: parts[5], options: { N, r, p, maxmem }, current: N === COST.N && r === COST.r && p === COST.p };
  }
  return null;
}
// Never throws: a malformed stored hash simply does not match.
async function verify(password, stored) {
  const parsed = parseHash(stored);
  if (typeof password !== 'string' || !parsed || !/^[0-9a-f]{128}$/.test(parsed.key)) return false;
  try {
    return timingSafeEqual(await derive(password, parsed.salt, 64, parsed.options), Buffer.from(parsed.key, 'hex'));
  } catch {
    return false;
  }
}

const page = (title, body) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>' + title + ' · Walkin</title><link rel="stylesheet" href="/studio.css"></head><body><main class="login"><section><h1>' + title + '</h1>' + body + '</section></main></body></html>';

export async function accessController(db) {
  const env = process.env;
  const account = async email => (await db.run('SELECT * FROM users WHERE email=$1', [email]))[0];
  const mail = createMailer(env);
  const appUrl = env.APP_URL ? env.APP_URL.replace(/\/+$/, '') : null;
  // Consumers must prove they own their mailbox whenever the server is able to send email.
  const verificationRequired = Boolean(mail && appUrl);
  if (!verificationRequired) console.warn('Email delivery is not configured: consumer email verification and password reset are disabled. Set SMTP_HOST, MAIL_FROM and APP_URL before exposing this server.');

  const hasAdmin = (await db.run("SELECT email FROM users WHERE role='admin' LIMIT 1", [])).length > 0;
  if (!hasAdmin) {
    const email = env.ADMIN_EMAIL?.trim().toLowerCase();
    if (!validEmail(email) || !validPassword(env.ADMIN_PASSWORD)) {
      console.warn('First sign-in requires ADMIN_EMAIL and ADMIN_PASSWORD (12–256 characters) in .env. Restart after setting them.');
    } else {
      await db.run("INSERT INTO users (email,role,hash,temporary,expires,delivery,id,created_at,email_verified) VALUES ($1,'admin',$2,0,'','',$3,$4,1) ON CONFLICT(email) DO NOTHING", [email, await hash(env.ADMIN_PASSWORD), randomUUID(), now()]);
    }
  } else if (env.ADMIN_PASSWORD) {
    console.warn('The administrator already exists. Remove ADMIN_PASSWORD from the environment; it is only used for the first start.');
  }

  // A development fixture for the embedded database only. Never reset an existing account.
  if (env.DATABASE_MODE === 'local' && env.NODE_ENV !== 'production') {
    const email = 'collector@example.test';
    if (!await account(email)) {
      await db.run(`INSERT INTO users (id,email,display_name,role,hash,created_at,email_verified)
        VALUES ($1,$2,'Test Collector','collector',$3,$4,1) ON CONFLICT(email) DO NOTHING`,
      [randomUUID(), email, await hash('CollectorTest123!'), now()]);
    }
  }

  const dummy = await hash(token());
  const options = { httpOnly: true, sameSite: 'strict', secure: env.APP_URL?.startsWith('https://') || false, path: '/' };
  const ttl = 8 * 3600000;
  const tenMinutes = 600000;
  const hour = 3600000;

  // Throttling is stored in the database so limits hold across restarts and app instances.
  // The increment is one atomic statement, so parallel requests cannot slip past the limit.
  async function attempt(key, limit, windowMs = tenMinutes) {
    const [row] = await db.run(`INSERT INTO auth_throttle (key,count,until) VALUES ($1,1,$2)
      ON CONFLICT (key) DO UPDATE SET
        count=CASE WHEN auth_throttle.until<=$3 THEN 1 ELSE auth_throttle.count+1 END,
        until=CASE WHEN auth_throttle.until<=$3 THEN excluded.until ELSE auth_throttle.until END
      RETURNING count`, [key, new Date(Date.now() + windowMs).toISOString(), now()]);
    return row.count <= limit;
  }
  // A success gives back the one slot it used; it never clears other failures from that network.
  const refund = key => db.run('UPDATE auth_throttle SET count=greatest(count-1,0) WHERE key=$1', [key]);
  const clear = key => db.run('DELETE FROM auth_throttle WHERE key=$1', [key]);

  // A network that signed in to an account within the last 30 days has its own failure count for
  // that account, so strangers guessing its password cannot lock the owner out. Networks never
  // seen before share one count, which still stops guessing spread over many addresses.
  const knownKey = (req, email) => 'known:' + email + ':' + clientKey(req);
  async function accountLimit(req, email) {
    const known = await db.run('SELECT 1 FROM auth_throttle WHERE key=$1 AND until>$2', [knownKey(req, email), now()]);
    return 'account:' + email + (known.length ? ':' + clientKey(req) : '');
  }
  const remember = (req, email) => db.run(`INSERT INTO auth_throttle (key,count,until) VALUES ($1,0,$2)
    ON CONFLICT (key) DO UPDATE SET until=excluded.until`, [knownKey(req, email), new Date(Date.now() + 30 * 86400000).toISOString()]);

  function record(req, action, actor, target = '', outcome = '') {
    return db.run('INSERT INTO audit_log (at,actor,action,target,outcome,ip) VALUES ($1,$2,$3,$4,$5,$6)',
      [now(), String(actor || 'unknown').slice(0, 254), action, String(target).slice(0, 300), String(outcome).slice(0, 80), clientKey(req)])
      .catch(error => console.error('Audit log write failed: ' + error.message));
  }

  setInterval(() => {
    const time = now();
    const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString();
    Promise.all([
      db.run('DELETE FROM auth_throttle WHERE until<=$1', [time]),
      db.run('DELETE FROM staff_sessions WHERE expires<=$1', [time]),
      db.run('DELETE FROM email_tokens WHERE expires<=$1', [time]),
      db.run('DELETE FROM mobile_sessions WHERE expires<=$1', [time]),
      db.run('DELETE FROM audit_log WHERE at<$1', [yearAgo]),
    ]).catch(() => {});
  }, tenMinutes).unref();

  const cookie = req => /(?:^|;\s*)walkin_sid=([\w-]+)(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  async function find(key) {
    const [user] = await db.run('SELECT u.*,s.credential FROM staff_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires>$2', [digest(key), now()]);
    // A session is bound to the password it was created with.
    return user && user.credential === digest(user.hash) ? user : null;
  }
  async function issue(req, res, user) {
    const previous = cookie(req);
    if (previous) await db.run('DELETE FROM staff_sessions WHERE token_hash=$1', [digest(previous)]);
    const key = token();
    await db.run('INSERT INTO staff_sessions (token_hash,user_id,credential,expires) VALUES ($1,$2,$3,$4)', [digest(key), user.id, digest(user.hash), new Date(Date.now() + ttl).toISOString()]);
    res.cookie('walkin_sid', key, { ...options, maxAge: ttl });
  }
  const identity = user => ({ id:user.id, displayName:user.display_name, email: user.email, role: user.role, temporary: Boolean(user.temporary) });

  // Email is sent after the response so its latency cannot reveal whether an address is registered.
  const background = work => { work().catch(error => console.error('Email delivery failed: ' + error.message)); };
  async function emailToken(user, purpose, minutes) {
    const value = token();
    await db.run('DELETE FROM email_tokens WHERE user_id=$1 AND purpose=$2', [user.id, purpose]);
    await db.run('INSERT INTO email_tokens (token_hash,user_id,purpose,expires) VALUES ($1,$2,$3,$4)', [digest(value), user.id, purpose, new Date(Date.now() + minutes * 60000).toISOString()]);
    return value;
  }
  // At most five messages an hour to one address, so the API cannot be used to flood a mailbox.
  const mayMail = email => attempt('mail:' + email, 5, hour);
  // null clears the name; false means it is not usable.
  const personName = value => typeof value !== 'string' || value.trim().length > 120 ? false : value.trim() || null;
  async function newInvitation() {
    const password = token();
    return { password, credential: await hash(password), expires: new Date(Date.now()+86400000).toISOString() };
  }
  // Records the outcome only while this invitation is still the current one.
  async function deliver(email, { password, credential }) {
    try {
      await mail.sendMail({ from: env.MAIL_FROM, to: email, subject: 'Your Walkin collector account',
        text: ['Sign in to Walkin to record storefronts.',env.APP_URL,'Login ID: '+email,'Temporary password: '+password,'This password expires in 24 hours. Choose your own password on first sign-in.'].join('\n') });
    } catch (error) {
      console.error('Email delivery failed: ' + error.message);
      await db.run("UPDATE users SET delivery='failed', expires=$1 WHERE email=$2 AND hash=$3",[now(),email,credential]);
      return false;
    }
    await db.run("UPDATE users SET delivery='sent' WHERE email=$1 AND hash=$2",[email,credential]);
    return true;
  }
  async function mailVerification(user) {
    if (!(await mayMail(user.email))) return;
    const value = await emailToken(user, 'verify', 1440);
    await mail.sendMail({ from: env.MAIL_FROM, to: user.email, subject: 'Confirm your Walkin email address',
      text: ['Confirm this email address to finish creating your Walkin account:', appUrl + '/api/verify-email?token=' + value,
        'The link expires in 24 hours. If you did not create a Walkin account, ignore this message and nothing will happen.'].join('\n') });
  }
  async function mailExisting(user) {
    if (!(await mayMail(user.email))) return;
    await mail.sendMail({ from: env.MAIL_FROM, to: user.email, subject: 'Your Walkin account',
      text: ['Someone tried to create a Walkin account with this email address, but you already have one.',
        'If this was you, sign in as usual, or use "Forgot password" to choose a new password.', 'If it was not you, no action is needed.'].join('\n') });
  }
  async function mailReset(user) {
    if (!(await mayMail(user.email))) return;
    const value = await emailToken(user, 'reset', 60);
    await mail.sendMail({ from: env.MAIL_FROM, to: user.email, subject: 'Reset your Walkin password',
      text: ['Use this link to choose a new Walkin password:', appUrl + '/#reset=' + value, 'Or enter this reset code in the app: ' + value,
        'The code expires in one hour and works once. If you did not ask for it, ignore this message; your password is unchanged.'].join('\n') });
  }
  async function verifyEmail(value) {
    if (typeof value !== 'string' || !tokenPattern.test(value)) return false;
    const rows = await db.run("DELETE FROM email_tokens WHERE token_hash=$1 AND purpose='verify' AND expires>$2 RETURNING user_id", [digest(value), now()]);
    if (!rows.length) return false;
    await db.run('UPDATE users SET email_verified=1 WHERE id=$1', [rows[0].user_id]);
    return rows[0].user_id;
  }

  async function signIn(req,res,mobile) {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = req.body?.password;
      const network = (mobile ? 'mobile:' : 'staff:') + clientKey(req);
      const target = validEmail(email) ? await accountLimit(req, email) : null;
      // Two independent limits: failures from one network, and failures against one account.
      // A successful sign-in to another account does not reset either.
      if (!(await attempt(network, 25)) || (target && !(await attempt(target, 20)))) {
        record(req, 'login.blocked', email, mobile ? 'mobile' : 'staff');
        return fail(res,429,'Too many attempts. Try again in ten minutes.');
      }
      const user = target ? await account(email) : null;
      const matches = await verify(typeof password === 'string' && password.length <= 256 ? password : '', user?.hash || dummy);
      if (!matches || !user || (user.role === 'consumer') !== mobile || user.disabled || (user.temporary && user.expires <= now())) {
        record(req, 'login.failed', email, mobile ? 'mobile' : 'staff');
        return fail(res,401,'Incorrect credentials or expired invitation.');
      }
      await refund(network);
      await clear(target);
      if (mobile && verificationRequired && !user.email_verified) {
        return fail(res,403,'Confirm your email address first. Use the link we emailed you, or request a new one.');
      }
      if (!parseHash(user.hash).current) {
        const upgraded = await hash(password);
        const rows = await db.run('UPDATE users SET hash=$1 WHERE id=$2 AND hash=$3 RETURNING id', [upgraded, user.id, user.hash]);
        if (rows.length) {
          await db.run('UPDATE staff_sessions SET credential=$1 WHERE user_id=$2 AND credential=$3', [digest(upgraded), user.id, digest(user.hash)]);
          user.hash = upgraded;
        }
      }
      if (mobile) {
        const accessToken = token();
        const expiresAt = new Date(Date.now()+30*86400000).toISOString();
        const issued = await db.transaction(async run => {
          // Serialize token issuance with password changes and administrator disabling.
          const current = await run("SELECT id FROM users WHERE id=$1 AND hash=$2 AND disabled=0 AND role='consumer' FOR UPDATE",[user.id,user.hash]);
          if (!current.length) return false;
          await run('DELETE FROM mobile_sessions WHERE user_id=$1 AND expires<=$2',[user.id,now()]);
          await run('INSERT INTO mobile_sessions (token_hash,user_id,expires) VALUES ($1,$2,$3)',[digest(accessToken),user.id,expiresAt]);
          // Keep the ten most recent devices; older tokens are revoked.
          await run(`DELETE FROM mobile_sessions WHERE user_id=$1 AND token_hash NOT IN
            (SELECT token_hash FROM mobile_sessions WHERE user_id=$1 ORDER BY expires DESC,token_hash LIMIT 10)`,[user.id]);
          return true;
        });
        if (!issued) return fail(res,401,'Credentials changed. Sign in again.');
        await remember(req, user.email);
        record(req, 'login.success', user.email, 'mobile');
        return res.json({accessToken,expiresAt});
      }
      await issue(req,res,user);
      await remember(req, user.email);
      record(req, 'login.success', user.email, 'staff');
      res.json(identity(user));
  }

  return {
    authenticate: requireSession({ find, cookie }),
    me: (req,res) => res.json(identity(req.user)),
    listCollectors: async (_req,res) => res.json(await db.run(`SELECT id,email,display_name,temporary,expires,delivery,disabled,created_at,
      (SELECT count(*)::integer FROM storefronts WHERE owner_user_id=users.id) AS shops
      FROM users WHERE role='collector' ORDER BY email`,[])),
    login: (req,res) => signIn(req,res,false),
    mobileLogin: (req,res) => signIn(req,res,true),
    async registerConsumer(req,res) {
      if (!(await attempt('register:'+clientKey(req),25))) return fail(res,429,'Too many attempts. Try again in ten minutes.');
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!validEmail(email) || !validPassword(req.body?.password)) return fail(res,400,'Provide an email and a password of 12–256 characters.');
      const displayName = req.body?.displayName;
      if (displayName != null && (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 120)) {
        return fail(res,400,'Display name must contain 1–120 characters.');
      }
      const name = displayName?.trim() ?? null;
      const credential = await hash(req.body.password);
      const created = await db.run("INSERT INTO users (email,role,hash,id,display_name,created_at,email_verified) VALUES ($1,'consumer',$2,$3,$4,$5,0) ON CONFLICT(email) DO NOTHING RETURNING id,email",
        [email,credential,randomUUID(),name,now()]);
      if (!verificationRequired) {
        if (!created.length) return fail(res,409,'Email unavailable.');
        record(req, 'register', email);
        return res.status(201).json(created[0]);
      }
      // With verification on, the response is identical whether or not the address is already
      // registered. An unverified registration can be replaced by whoever owns the mailbox,
      // so nobody can hold an address they do not control.
      let pending = created[0];
      if (!pending) {
        const existing = await account(email);
        if (existing && existing.role === 'consumer' && !existing.disabled) {
          if (existing.email_verified) background(() => mailExisting(existing));
          else {
            await db.transaction(async run => {
              const rows = await run("UPDATE users SET hash=$1,display_name=coalesce($2,display_name) WHERE id=$3 AND email_verified=0 AND role='consumer' RETURNING id",[credential,name,existing.id]);
              if (rows.length) await run('DELETE FROM mobile_sessions WHERE user_id=$1',[existing.id]);
            });
            pending = existing;
          }
        }
      }
      if (pending) background(() => mailVerification({ id: pending.id, email }));
      record(req, 'register', email);
      res.status(202).json({ email, verification: 'pending' });
    },
    async resendVerification(req,res) {
      if (!(await attempt('verify:'+clientKey(req),10))) return fail(res,429,'Too many attempts. Try again in ten minutes.');
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!validEmail(email)) return fail(res,400,'Enter one valid email address.');
      if (!verificationRequired) return fail(res,503,'Email delivery is not configured on this server.');
      const user = await account(email);
      if (user && user.role === 'consumer' && !user.disabled && !user.email_verified) background(() => mailVerification(user));
      res.status(202).json({ email, verification: 'pending' });
    },
    // The emailed link opens a confirmation page; only the button press verifies, so mail
    // scanners that pre-fetch links cannot confirm an address on someone's behalf.
    verifyPage(req,res) {
      res.set('Cache-Control','no-store');
      const value = req.query.token;
      if (typeof value !== 'string' || !tokenPattern.test(value)) return res.status(400).type('html').send(page('Link not valid','<p>This confirmation link is incomplete. Open the link from your email again, or request a new one from the app.</p>'));
      res.type('html').send(page('Confirm your email','<p>Press the button to confirm this email address for your Walkin account.</p><form method="post" action="/api/verify-email"><input type="hidden" name="token" value="'+value+'"><button>Confirm email address</button></form>'));
    },
    async verifyConfirm(req,res) {
      res.set('Cache-Control','no-store');
      if (!(await attempt('verify:'+clientKey(req),25))) return res.status(429).type('html').send(page('Try again later','<p>Too many attempts. Wait ten minutes and open the link again.</p>'));
      const userId = await verifyEmail(req.body?.token);
      if (!userId) return res.status(400).type('html').send(page('Link expired','<p>This confirmation link has expired or was already used. Request a new one from the app.</p>'));
      record(req, 'email.verified', userId);
      res.type('html').send(page('Email confirmed','<p>Your email address is confirmed. Return to the Walkin app and sign in.</p>'));
    },
    async resetRequest(req,res) {
      if (!(await attempt('reset:'+clientKey(req),10))) return fail(res,429,'Too many attempts. Try again in ten minutes.');
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!validEmail(email)) return fail(res,400,'Enter one valid email address.');
      if (!verificationRequired) return fail(res,503,'Password reset needs email delivery. Ask an administrator to configure SMTP.');
      const user = await account(email);
      if (user && !user.disabled) background(() => mailReset(user));
      record(req, 'password.reset.requested', email);
      // Same answer for every address.
      res.status(202).json({ status: 'If that address has an account, a reset email is on its way.' });
    },
    async resetConfirm(req,res) {
      if (!(await attempt('reset-confirm:'+clientKey(req),25))) return fail(res,429,'Too many attempts. Try again in ten minutes.');
      const value = req.body?.token;
      if (typeof value !== 'string' || !tokenPattern.test(value) || !validPassword(req.body?.password)) return fail(res,400,'Provide the reset code and a new password of 12–256 characters.');
      const credential = await hash(req.body.password);
      const user = await db.transaction(async run => {
        const rows = await run("DELETE FROM email_tokens WHERE token_hash=$1 AND purpose='reset' AND expires>$2 RETURNING user_id",[digest(value),now()]);
        if (!rows.length) return null;
        // Receiving the reset email proves control of the mailbox.
        const updated = await run("UPDATE users SET hash=$1,temporary=0,expires='',email_verified=1 WHERE id=$2 AND disabled=0 RETURNING id,email",[credential,rows[0].user_id]);
        if (!updated.length) return null;
        await run('DELETE FROM mobile_sessions WHERE user_id=$1',[updated[0].id]);
        await run('DELETE FROM staff_sessions WHERE user_id=$1',[updated[0].id]);
        await run('DELETE FROM email_tokens WHERE user_id=$1',[updated[0].id]);
        return updated[0];
      });
      if (!user) return fail(res,400,'This reset code is invalid or has expired. Request a new one.');
      await clear('account:'+user.email);
      record(req, 'password.reset.completed', user.email);
      res.sendStatus(204);
    },
    async authenticateMobile(req,res,next) {
      const bearer = /^Bearer ([A-Za-z0-9_-]{32})$/i.exec(req.get('Authorization') || '');
      if (bearer) {
        req.tokenHash = digest(bearer[1]);
        const rows = await db.run(`SELECT a.id,a.email,a.display_name,a.role FROM users a JOIN mobile_sessions s ON s.user_id=a.id
          WHERE s.token_hash=$1 AND s.expires>$2 AND a.role='consumer' AND a.disabled=0 AND (a.email_verified=1 OR $3=0)`,[req.tokenHash,now(),Number(verificationRequired)]);
        if (rows.length) { req.user = rows[0]; return next(); }
      }
      return fail(res,401,'Sign in to the app.');
    },
    async mobileLogout(req,res) {
      await db.run('DELETE FROM mobile_sessions WHERE token_hash=$1',[req.tokenHash]);
      res.sendStatus(204);
    },
    async mobilePassword(req,res) {
      const limit = 'password:'+req.user.id;
      if (!(await attempt(limit,25))) return fail(res,429,'Too many attempts. Try again in ten minutes.');
      const { currentPassword, newPassword } = req.body || {};
      if (!validPassword(currentPassword) || !validPassword(newPassword) || currentPassword === newPassword) return fail(res,400,'Provide your current password and a different new password of 12–256 characters.');
      const user = await account(req.user.email);
      if (!(await verify(currentPassword,user.hash))) {
        record(req, 'password.change.failed', user.email);
        return fail(res,401,'Incorrect current password.');
      }
      const credential = await hash(newPassword);
      const changed = await db.transaction(async run => {
        const rows = await run('UPDATE users SET hash=$1 WHERE id=$2 AND hash=$3 RETURNING id',[credential,user.id,user.hash]);
        if (rows.length) await run('DELETE FROM mobile_sessions WHERE user_id=$1',[user.id]);
        return rows.length;
      });
      if (!changed) return fail(res,409,'Credentials changed. Sign in again.');
      await clear(limit);
      record(req, 'password.changed', user.email);
      res.sendStatus(204);
    },
    async logout(req,res) {
      const key = cookie(req);
      if (key) await db.run('DELETE FROM staff_sessions WHERE token_hash=$1',[digest(key)]);
      res.clearCookie('walkin_sid', options).sendStatus(204);
    },
    // Temporary passwords are replaced directly; a permanent password can be changed by
    // supplying the current one. Either way every other session for the account ends.
    async password(req,res) {
      const next = req.body?.password;
      if (!validPassword(next)) return fail(res,400,'Choose a new password of 12–256 characters.');
      const limit = 'password:'+req.user.id;
      if (!req.user.temporary) {
        if (!(await attempt(limit,10))) return fail(res,429,'Too many attempts. Try again in ten minutes.');
        if (!(await verify(req.body?.currentPassword,req.user.hash))) {
          record(req, 'password.change.failed', req.user.email);
          return fail(res,401,'Incorrect current password.');
        }
      }
      if (await verify(next,req.user.hash)) return fail(res,400,'Choose a different password.');
      const nextHash = await hash(next);
      const updated = await db.run("UPDATE users SET hash=$1,temporary=0,expires='' WHERE id=$2 AND hash=$3 RETURNING email",[nextHash,req.user.id,req.user.hash]);
      if (!updated.length) return fail(res,409,'Sign in again.');
      await db.run('DELETE FROM staff_sessions WHERE user_id=$1',[req.user.id]);
      await clear(limit);
      await issue(req,res,{ ...req.user, hash: nextHash });
      record(req, 'password.changed', req.user.email);
      res.sendStatus(204);
    },
    // Changes the name, access or (before the first sign-in) the address of a collector.
    async updateCollector(req,res) {
      const email = req.params.email.toLowerCase();
      const body = req.body || {};
      const known = ['disabled','displayName','email'].filter(key => body[key] !== undefined);
      if (!known.length) return fail(res,400,'Provide disabled, displayName or email.');
      if (body.disabled !== undefined && typeof body.disabled !== 'boolean') return fail(res,400,'Provide a boolean disabled value.');
      const name = body.displayName === undefined ? undefined : personName(body.displayName);
      if (name === false) return fail(res,400,'Enter a name of up to 120 characters.');
      const next = body.email === undefined ? email : String(body.email).trim().toLowerCase();
      if (!validEmail(next)) return fail(res,400,'Enter one valid email address.');
      const moving = next !== email;
      if (moving && body.disabled !== undefined) return fail(res,400,'Change the address and the access separately.');
      if (moving && (!mail || !env.APP_URL)) return fail(res,503,'Set SMTP_HOST, MAIL_FROM and APP_URL to send invitations.');
      const collector = await account(email);
      if (!collector || collector.role !== 'collector') return fail(res,404,'Collector not found.');
      if (moving) {
        // The address is the login and was proven by the invitation, so it is fixed once they join.
        if (!collector.temporary || collector.disabled) return fail(res,409,'The email can only be changed while an invitation is waiting.');
        if (await account(next)) return fail(res,409,'That email already has an account.');
        if (!(await mayMail(next))) return fail(res,429,'Too many emails to this address. Try again in an hour.');
      }
      const invitation = moving ? await newInvitation() : null;
      let updated;
      try {
        updated = await db.transaction(async run => {
          const args = [collector.id], sets = [];
          const set = (column, value) => { args.push(value); sets.push(column+'=$'+args.length); };
          if (body.disabled !== undefined) set('disabled',Number(body.disabled));
          if (name !== undefined) set('display_name',name);
          if (moving) { set('email',next); set('hash',invitation.credential); set('expires',invitation.expires); set('delivery','sending'); }
          const rows = await run('UPDATE users SET '+sets.join(',')+" WHERE id=$1 AND role='collector'"+(moving ? ' AND temporary=1 AND disabled=0' : '')+' RETURNING id,email,display_name,disabled',args);
          if (!rows.length) return null;
          // Deleting the rows means re-enabling the account never brings an old session back.
          if (body.disabled || moving) await run('DELETE FROM staff_sessions WHERE user_id=$1',[collector.id]);
          // A road can be assigned before the first sign-in, which creates the matching survey profile.
          if (moving) await run('UPDATE walkin.users SET email=$1 WHERE id=$2',[next,collector.id]);
          if (name) await run('UPDATE walkin.users SET display_name=$1 WHERE id=$2',[name,collector.id]);
          return rows[0];
        });
      } catch (error) {
        if (error.code === '23505') return fail(res,409,'That email already has an account.');
        throw error;
      }
      if (!updated) return fail(res,409,'This collector just changed. Refresh and try again.');
      if (moving && !(await deliver(next,invitation))) return fail(res,502,'The address was changed, but the email could not be delivered. Send the invitation again.');
      res.json({ email: updated.email, displayName: updated.display_name, disabled: updated.disabled });
    },
    async invite(req,res) {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!validEmail(email)) return fail(res,400,'Enter one valid email address.');
      const name = req.body.displayName === undefined ? null : personName(req.body.displayName);
      if (name === false) return fail(res,400,'Enter a name of up to 120 characters.');
      if (!mail || !env.APP_URL) return fail(res,503,'Set SMTP_HOST, MAIL_FROM and APP_URL to send invitations.');
      const invitation = await newInvitation();
      const time = now();
      const claimed = await db.run(`INSERT INTO users (email,role,hash,temporary,expires,delivery,id,created_at,email_verified,display_name)
        VALUES ($1,'collector',$2,1,$3,'sending',$4,$5,1,$7) ON CONFLICT(email) DO UPDATE SET
        hash=excluded.hash, expires=excluded.expires, delivery='sending', display_name=coalesce(excluded.display_name,users.display_name)
        WHERE users.role='collector' AND users.disabled=0 AND users.temporary=1 AND (users.delivery='failed' OR users.expires <= $6)
        RETURNING email`,[email,invitation.credential,invitation.expires,randomUUID(),time,time,name]);
      if (!claimed.length) return fail(res,409,'An active account or current invitation already exists.');
      if (!(await deliver(email,invitation))) return fail(res,502,'Email delivery failed. Check the address and SMTP settings, then send the invitation again.');
      res.status(201).json({ email, delivery: 'sent' });
    },
    // Replaces a waiting invitation, whatever its state: the earlier password stops working.
    async resendInvitation(req,res) {
      const email = req.params.email.toLowerCase();
      if (!mail || !env.APP_URL) return fail(res,503,'Set SMTP_HOST, MAIL_FROM and APP_URL to send invitations.');
      const collector = await account(email);
      if (!collector || collector.role !== 'collector') return fail(res,404,'Collector not found.');
      if (!collector.temporary || collector.disabled) return fail(res,409,'There is no invitation waiting for this collector.');
      if (!(await mayMail(email))) return fail(res,429,'Too many emails to this address. Try again in an hour.');
      const invitation = await newInvitation();
      const claimed = await db.run("UPDATE users SET hash=$1,expires=$2,delivery='sending' WHERE id=$3 AND hash=$4 AND temporary=1 AND disabled=0 RETURNING id",[invitation.credential,invitation.expires,collector.id,collector.hash]);
      if (!claimed.length) return fail(res,409,'This collector just changed. Refresh and try again.');
      await db.run('DELETE FROM staff_sessions WHERE user_id=$1',[collector.id]);
      if (!(await deliver(email,invitation))) return fail(res,502,'Email delivery failed. Check the address and SMTP settings, then send the invitation again.');
      res.json({ email, delivery: 'sent' });
    },
    // Removes an invitation or a collector without work. Shops, submissions and survey history
    // reference their collector, so the database refuses and nothing is changed.
    async removeCollector(req,res) {
      const collector = await account(req.params.email.toLowerCase());
      if (!collector || collector.role !== 'collector') return fail(res,404,'Collector not found.');
      try {
        await db.transaction(async run => {
          await run('DELETE FROM walkin.staff_scopes WHERE user_id=$1',[collector.id]);
          await run('DELETE FROM walkin.users WHERE id=$1',[collector.id]);
          await run("DELETE FROM users WHERE id=$1 AND role='collector'",[collector.id]);
        });
      } catch (error) {
        if (error.code === '23503') return fail(res,409,'This collector has shops or road surveys that must keep their owner. Turn off their access instead.');
        throw error;
      }
      res.sendStatus(204);
    },
    // Records every administrator change (who, what, result, from where) in audit_log.
    auditMutations(req,res,next) {
      if (['GET','HEAD','OPTIONS'].includes(req.method)) return next();
      const target = req.baseUrl + req.path;
      res.once('finish', () => record(req, 'admin.' + req.method.toLowerCase(), req.user?.email, target, res.statusCode));
      next();
    },
    async auditLog(req,res) {
      const parse = (value, fallback, max) => typeof value === 'string' && /^\d{1,7}$/.test(value) ? Math.min(Number(value), max) : fallback;
      const limit = parse(req.query.limit, 100, 500) || 100;
      res.json(await db.run('SELECT id::text AS id,at,actor,action,target,outcome,ip FROM audit_log ORDER BY id DESC LIMIT $1 OFFSET $2',[limit, parse(req.query.offset, 0, 1000000)]));
    }
  };
}
