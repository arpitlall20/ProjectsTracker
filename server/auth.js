import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'pt_session';
const SESSION_DAYS = 14;
const INVITE_DAYS = 7;

export const newToken = () => crypto.randomBytes(32).toString('base64url');
// Only hashes are stored, so a leaked database does not hand out live sessions.
export const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

export async function verifyPassword(password, stored) {
  // Do the same work when there is no hash, so timing does not reveal which emails exist.
  const [salt, key] = (stored ?? DUMMY_HASH).split(':').map((p) => Buffer.from(p, 'hex'));
  const candidate = await scrypt(password, salt, 64);
  return crypto.timingSafeEqual(candidate, key) && Boolean(stored);
}

const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
};

const readToken = (req) =>
  req.headers.cookie
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);

export async function startSession(db, res, userId) {
  const token = newToken();
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 day')`,
    [hashToken(token), userId, SESSION_DAYS],
  );
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400_000 });
}

export async function endSession(db, req, res) {
  const token = readToken(req);
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  res.clearCookie(COOKIE, cookieOptions);
}

export async function createInvite(db, userId) {
  const token = newToken();
  await db.query('DELETE FROM invites WHERE user_id = $1', [userId]);
  await db.query(
    `INSERT INTO invites (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 day')`,
    [hashToken(token), userId, INVITE_DAYS],
  );
  return token;
}

export const loadUser = (pool) => async (req, _res, next) => {
  const token = readToken(req);
  if (token) {
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
      [hashToken(token)],
    );
    req.user = rows[0];
  }
  next();
};

const RANK = { viewer: 0, editor: 1, admin: 2 };

export const requireRole = (role) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
  if (RANK[req.user.role] < RANK[role]) {
    return res.status(403).json({ error: 'Your role does not allow this. Ask an admin for access.' });
  }
  next();
};

/** Creates the first admin from ADMIN_* variables, only while there are no users at all. */
export async function ensureFirstAdmin(pool, env) {
  const { rows } = await pool.query('SELECT 1 FROM users LIMIT 1');
  if (rows.length) return;
  const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('No users yet. Set ADMIN_EMAIL and ADMIN_PASSWORD to create the first admin.');
  }
  if (ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters.');
  await pool.query(
    `INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, 'admin', $3)`,
    [ADMIN_EMAIL.trim().toLowerCase(), ADMIN_NAME?.trim() || 'Admin', await hashPassword(ADMIN_PASSWORD)],
  );
  console.log('Created the first admin account.');
}
