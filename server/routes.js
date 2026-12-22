import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { healthForStage } from '../shared/health.js';
import * as auth from './auth.js';
import { tx } from './db.js';
import * as s from './schemas.js';

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const idOf = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) throw fail(404, 'Not found.');
  return id;
};

const PROJECT_SELECT = `
  SELECT p.*, d.name AS department, COALESCE(rq.name, p.requester_name) AS requester, u.created_at AS last_update_at
  FROM projects p
  LEFT JOIN departments d ON d.id = p.department_id
  LEFT JOIN users rq ON rq.id = p.requested_by
  LEFT JOIN LATERAL (
    SELECT created_at FROM updates WHERE project_id = p.id AND health IS NOT NULL ORDER BY created_at DESC LIMIT 1
  ) u ON true`;

const UPDATE_SELECT = `
  SELECT up.id, up.project_id, up.user_id, up.body, up.health, up.created_at, us.name AS author, p.name AS project
  FROM updates up JOIN users us ON us.id = up.user_id JOIN projects p ON p.id = up.project_id`;

const ISSUE_SELECT = `
  SELECT i.*, p.name AS project, us.name AS author, r.name AS resolver
  FROM issues i JOIN users us ON us.id = i.user_id
  LEFT JOIN projects p ON p.id = i.project_id LEFT JOIN users r ON r.id = i.resolved_by`;

const log = (db, projectId, userId, action, detail = {}) =>
  db.query('INSERT INTO activity (project_id, user_id, action, detail) VALUES ($1, $2, $3, $4)', [
    projectId, userId, action, detail,
  ]);

/** Viewers see who sent a request, but not how to reach them. */
const forRole = (role) => ({ requester_email, ...p }) => (role === 'viewer' ? p : { ...p, requester_email });

// Public requests accepted in 24 hours, from everyone together.
const PUBLIC_DAILY_LIMIT = 50;

export function apiRoutes(pool) {
  const r = Router();
  const viewer = auth.requireRole('viewer');
  const editor = auth.requireRole('editor');
  const admin = auth.requireRole('admin');

  // Keyed on address and account, so one person's typos do not lock out a whole office.
  const loginLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    skipSuccessfulRequests: true,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req) => `${req.ip}|${String(req.body?.email ?? '').trim().toLowerCase()}`,
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
  });

  // ---- Signing in ----
  r.get('/me', (req, res) => res.json({ user: req.user ?? null }));

  r.post('/login', loginLimit, async (req, res) => {
    const body = s.login.parse(req.body);
    const { rows } = await pool.query('SELECT id, password_hash FROM users WHERE email = $1 AND active', [body.email]);
    if (!(await auth.verifyPassword(body.password, rows[0]?.password_hash))) {
      throw fail(401, 'That email and password do not match.');
    }
    await auth.startSession(pool, res, rows[0].id);
    res.json({ ok: true });
  });

  r.post('/logout', async (req, res) => {
    await auth.endSession(pool, req, res);
    res.json({ ok: true });
  });

  const findInvite = async (db, token, lock = '') => {
    const { rows } = await db.query(
      `SELECT u.id, u.name, u.email FROM invites i JOIN users u ON u.id = i.user_id
       WHERE i.token_hash = $1 AND i.expires_at > now() AND u.active ${lock}`,
      [auth.hashToken(token)],
    );
    if (!rows[0]) throw fail(404, 'This link has expired or was already used. Ask an admin for a new one.');
    return rows[0];
  };

  r.get('/invites/:token', async (req, res) => {
    const { name, email } = await findInvite(pool, req.params.token);
    res.json({ name, email });
  });

  r.post('/invites/:token', async (req, res) => {
    const { password } = s.acceptInvite.parse(req.body);
    const hash = await auth.hashPassword(password);
    await tx(pool, async (db) => {
      const user = await findInvite(db, req.params.token, 'FOR UPDATE OF i');
      await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, user.id]);
      await db.query('DELETE FROM invites WHERE user_id = $1', [user.id]);
      await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
      await auth.startSession(db, res, user.id);
    });
    res.json({ ok: true });
  });

  r.post('/me/password', viewer, async (req, res) => {
    const body = s.passwordChange.parse(req.body);
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!(await auth.verifyPassword(body.current, rows[0].password_hash))) {
      throw fail(400, 'Your current password is not right.');
    }
    const hash = await auth.hashPassword(body.password);
    await tx(pool, async (db) => {
      await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
      await db.query('DELETE FROM sessions WHERE user_id = $1', [req.user.id]);
      await auth.startSession(db, res, req.user.id);
    });
    res.json({ ok: true });
  });

  // ---- Everything the overview and project list need ----
  r.get('/workspace', viewer, async (req, res) => {
    const [projects, departments, settings, milestones, updates, issues] = await Promise.all([
      pool.query(`${PROJECT_SELECT} ORDER BY lower(p.name)`),
      pool.query('SELECT id, name FROM departments ORDER BY lower(name)'),
      pool.query('SELECT capacity_hours, public_requests FROM settings'),
      pool.query('SELECT id, project_id, title, due_date FROM milestones WHERE done_at IS NULL AND due_date IS NOT NULL ORDER BY due_date'),
      pool.query(`${UPDATE_SELECT} ORDER BY up.created_at DESC LIMIT 6`),
      pool.query(`${ISSUE_SELECT} ORDER BY i.created_at DESC, i.id DESC`),
    ]);
    res.json({
      projects: projects.rows.map(forRole(req.user.role)),
      departments: departments.rows,
      settings: settings.rows[0],
      milestones: milestones.rows,
      updates: updates.rows,
      issues: issues.rows,
    });
  });

  // ---- Projects ----
  r.get('/projects/:id', viewer, async (req, res) => {
    const id = idOf(req);
    const [project, milestones, updates, activity] = await Promise.all([
      pool.query(`${PROJECT_SELECT} WHERE p.id = $1`, [id]),
      pool.query('SELECT * FROM milestones WHERE project_id = $1 ORDER BY due_date NULLS LAST, id', [id]),
      pool.query(`${UPDATE_SELECT} WHERE up.project_id = $1 ORDER BY up.created_at DESC`, [id]),
      pool.query(
        `SELECT a.id, a.action, a.detail, a.created_at, COALESCE(u.name, p.requester_name) AS author FROM activity a
         JOIN projects p ON p.id = a.project_id LEFT JOIN users u ON u.id = a.user_id WHERE a.project_id = $1 ORDER BY a.created_at DESC, a.id DESC LIMIT 50`,
        [id],
      ),
    ]);
    if (!project.rows[0]) throw fail(404, 'This project no longer exists.');
    res.json({ project: forRole(req.user.role)(project.rows[0]), milestones: milestones.rows, updates: updates.rows, activity: activity.rows });
  });

  // Column names below come from the strict schema, never from raw input.
  const insertProject = async (db, userId, input, action) => {
    const body = { ...input, health: input.health ?? healthForStage(input.stage ?? 'idea') };
    const cols = Object.keys(body);
    const { rows } = await db.query(
      `INSERT INTO projects (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(body),
    );
    await log(db, rows[0].id, userId, action);
    return rows[0].id;
  };

  r.post('/projects', editor, async (req, res) => {
    const body = s.projectCreate.parse(req.body);
    const id = await tx(pool, (db) => insertProject(db, req.user.id, body, 'created'));
    res.status(201).json({ id });
  });

  // Anyone can request a project. It always starts as an idea, and only editors can take it further.
  r.post('/requests', viewer, async (req, res) => {
    const body = { ...s.projectRequest.parse(req.body), stage: 'idea', requested_by: req.user.id };
    const id = await tx(pool, (db) => insertProject(db, req.user.id, body, 'requested'));
    res.status(201).json({ id });
  });

  // ---- Requests from people without an account. Replies must not reveal anything in the tracker. ----
  const isOpen = async () => (await pool.query('SELECT public_requests FROM settings')).rows[0].public_requests;

  // Generous, because a whole office can share one address.
  const publicLimit = rateLimit({
    windowMs: 60 * 60_000,
    limit: 20,
    skipFailedRequests: true,
    message: { error: 'Too many requests from your network. Try again in an hour.' },
  });

  r.get('/requests/public', async (_req, res) => res.json({ open: await isOpen() }));

  r.post('/requests/public', publicLimit, async (req, res) => {
    const { leave_empty: _, department, ...body } = s.publicRequest.parse(req.body);
    if (!(await isOpen())) throw fail(403, 'This form is closed at the moment.');
    await tx(pool, async (db) => {
      // One at a time, so the daily limit and the free name below still hold when the row is added.
      await db.query('SELECT pg_advisory_xact_lock(727275)');
      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM projects WHERE requester_email IS NOT NULL AND created_at > now() - interval '1 day'`,
      );
      if (rows[0].n >= PUBLIC_DAILY_LIMIT) throw fail(429, 'This form has had too many requests today. Try again tomorrow.');

      const known = (await db.query('SELECT id FROM departments WHERE lower(name) = lower($1)', [department])).rows[0];
      if (!known) body.summary += `\n\nDepartment: ${department}`;
      // Saying that a name is taken would reveal what is in the tracker, so number it instead.
      const taken = new Set((await db.query('SELECT lower(name) AS name FROM projects')).rows.map((p) => p.name));
      let { name } = body;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${body.name} (${n})`;
      await insertProject(db, null, { ...body, name, department_id: known?.id ?? null, stage: 'idea' }, 'requested');
    });
    res.status(201).json({ ok: true });
  });

  const REVIEW = 'UPDATE projects SET reviewed_at = now() WHERE id = $1 AND (requested_by IS NOT NULL OR requester_email IS NOT NULL) AND reviewed_at IS NULL';

  r.post('/projects/:id/review', editor, async (req, res) => {
    const id = idOf(req);
    await tx(pool, async (db) => {
      const { rowCount } = await db.query(REVIEW, [id]);
      if (rowCount) await log(db, id, req.user.id, 'reviewed');
    });
    res.json({ ok: true });
  });

  r.patch('/projects/:id', editor, async (req, res) => {
    const id = idOf(req);
    const body = s.projectPatch.parse(req.body);
    await tx(pool, async (db) => {
      const before = (await db.query('SELECT * FROM projects WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!before) throw fail(404, 'This project no longer exists.');
      // Moving stage can change what health makes sense, unless the editor chose one.
      if (body.stage && body.stage !== before.stage) body.health ??= healthForStage(body.stage, before.health);
      const changed = Object.keys(body).filter((k) => body[k] !== before[k]);
      if (!changed.length) return;
      await db.query(
        `UPDATE projects SET ${changed.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
        [id, ...changed.map((k) => body[k])],
      );
      // Choosing a stage for a request is a review of it.
      if (changed.includes('stage')) await db.query(REVIEW, [id]);
      const names = new Map((await db.query('SELECT id, name FROM departments')).rows.map((d) => [d.id, d.name]));
      const show = (k, v) => (k === 'department_id' ? names.get(v) ?? null : v);
      await log(db, id, req.user.id, 'changed', {
        changes: changed.map((k) => ({ field: k, from: show(k, before[k]), to: show(k, body[k]) })),
      });
    });
    res.json({ ok: true });
  });

  r.delete('/projects/:id', admin, async (req, res) => {
    await pool.query('DELETE FROM projects WHERE id = $1', [idOf(req)]);
    res.json({ ok: true });
  });

  r.post('/import', editor, async (req, res) => {
    const { rows } = s.importBody.parse(req.body);
    const result = await tx(pool, async (db) => {
      const names = async (table) =>
        new Map((await db.query(`SELECT id, lower(name) AS name FROM ${table}`)).rows.map((x) => [x.name, x.id]));
      const departments = await names('departments');
      const projects = await names('projects');
      const out = { added: 0, skipped: [] };
      for (const { department, ...row } of rows) {
        if (projects.has(row.name.toLowerCase())) {
          out.skipped.push(row.name);
          continue;
        }
        let departmentId = departments.get(department.toLowerCase()) ?? null;
        if (department && !departmentId) {
          departmentId = (await db.query('INSERT INTO departments (name) VALUES ($1) RETURNING id', [department])).rows[0].id;
          departments.set(department.toLowerCase(), departmentId);
        }
        const id = await insertProject(db, req.user.id, { ...row, department_id: departmentId }, 'imported');
        projects.set(row.name.toLowerCase(), id);
        out.added += 1;
      }
      return out;
    });
    res.json(result);
  });

  // ---- Milestones ----
  r.post('/projects/:id/milestones', editor, async (req, res) => {
    const id = idOf(req);
    const body = s.milestone.parse(req.body);
    await tx(pool, async (db) => {
      await db.query('INSERT INTO milestones (project_id, title, due_date) VALUES ($1, $2, $3)', [id, body.title, body.due_date]);
      await log(db, id, req.user.id, 'milestone_added', { title: body.title });
    });
    res.status(201).json({ ok: true });
  });

  r.patch('/milestones/:id', editor, async (req, res) => {
    const id = idOf(req);
    const body = s.milestonePatch.parse(req.body);
    await tx(pool, async (db) => {
      const m = (await db.query('SELECT * FROM milestones WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!m) throw fail(404, 'This milestone no longer exists.');
      const wasDone = Boolean(m.done_at);
      const done = body.done ?? wasDone;
      await db.query('UPDATE milestones SET title = $2, due_date = $3, done_at = $4 WHERE id = $1', [
        id, body.title ?? m.title, body.due_date === undefined ? m.due_date : body.due_date,
        done ? m.done_at ?? new Date() : null,
      ]);
      if (done !== wasDone) {
        await log(db, m.project_id, req.user.id, done ? 'milestone_done' : 'milestone_reopened', { title: m.title });
      }
    });
    res.json({ ok: true });
  });

  r.delete('/milestones/:id', editor, async (req, res) => {
    const id = idOf(req);
    await tx(pool, async (db) => {
      const { rows } = await db.query('DELETE FROM milestones WHERE id = $1 RETURNING project_id, title', [id]);
      if (rows[0]) await log(db, rows[0].project_id, req.user.id, 'milestone_removed', { title: rows[0].title });
    });
    res.json({ ok: true });
  });

  // ---- Updates and comments. Viewers can comment; only editors can report health. ----
  r.post('/projects/:id/updates', viewer, async (req, res) => {
    const id = idOf(req);
    const body = s.update.parse(req.body);
    if (body.health && req.user.role === 'viewer') throw fail(403, 'Viewers can comment but not change project health.');
    await tx(pool, async (db) => {
      await db.query('INSERT INTO updates (project_id, user_id, body, health) VALUES ($1, $2, $3, $4)', [
        id, req.user.id, body.body, body.health,
      ]);
      if (body.health) {
        await db.query('UPDATE projects SET health = $2, updated_at = now() WHERE id = $1', [id, body.health]);
      }
    });
    res.status(201).json({ ok: true });
  });

  r.delete('/updates/:id', viewer, async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM updates WHERE id = $1 AND (user_id = $2 OR $3)', [
      idOf(req), req.user.id, req.user.role === 'admin',
    ]);
    if (!rowCount) throw fail(403, 'You can only delete your own updates.');
    res.json({ ok: true });
  });

  // ---- Issues. Anyone can add one; only its author and editors can change it. ----
  r.post('/issues', viewer, async (req, res) => {
    const { title, type, details = '', project_id = null } = s.issueCreate.parse(req.body);
    await tx(pool, async (db) => {
      await db.query('INSERT INTO issues (project_id, user_id, type, title, details) VALUES ($1, $2, $3, $4, $5)', [
        project_id, req.user.id, type, title, details,
      ]);
      if (project_id) await log(db, project_id, req.user.id, 'issue_added', { title });
    });
    res.status(201).json({ ok: true });
  });

  r.patch('/issues/:id', viewer, async (req, res) => {
    const id = idOf(req);
    const { resolved, ...body } = s.issuePatch.parse(req.body);
    await tx(pool, async (db) => {
      const issue = (await db.query('SELECT * FROM issues WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!issue) throw fail(404, 'This issue no longer exists.');
      if (req.user.role === 'viewer' && issue.user_id !== req.user.id) throw fail(403, 'You can only change issues you added.');
      const next = { ...issue, ...body };
      const wasResolved = Boolean(issue.resolved_at);
      const toggled = resolved !== undefined && resolved !== wasResolved;
      if (toggled) Object.assign(next, resolved ? { resolved_at: new Date(), resolved_by: req.user.id } : { resolved_at: null, resolved_by: null });
      await db.query(
        'UPDATE issues SET title = $2, type = $3, details = $4, project_id = $5, resolved_at = $6, resolved_by = $7 WHERE id = $1',
        [id, next.title, next.type, next.details, next.project_id, next.resolved_at, next.resolved_by],
      );
      if (toggled && next.project_id) {
        await log(db, next.project_id, req.user.id, resolved ? 'issue_resolved' : 'issue_reopened', { title: next.title });
      }
    });
    res.json({ ok: true });
  });

  r.delete('/issues/:id', viewer, async (req, res) => {
    const id = idOf(req);
    await tx(pool, async (db) => {
      const { rows } = await db.query('DELETE FROM issues WHERE id = $1 AND (user_id = $2 OR $3) RETURNING project_id, title', [
        id, req.user.id, req.user.role === 'admin',
      ]);
      if (!rows[0]) throw fail(403, 'You can only delete issues you added.');
      if (rows[0].project_id) await log(db, rows[0].project_id, req.user.id, 'issue_removed', { title: rows[0].title });
    });
    res.json({ ok: true });
  });

  // ---- Settings ----
  r.patch('/settings', admin, async (req, res) => {
    const { capacity_hours = null, public_requests = null } = s.settings.parse(req.body);
    await pool.query(
      'UPDATE settings SET capacity_hours = COALESCE($1, capacity_hours), public_requests = COALESCE($2, public_requests)',
      [capacity_hours, public_requests],
    );
    res.json({ ok: true });
  });

  r.post('/departments', editor, async (req, res) => {
    const { rows } = await pool.query('INSERT INTO departments (name) VALUES ($1) RETURNING id, name', [
      s.department.parse(req.body).name,
    ]);
    res.status(201).json(rows[0]);
  });

  r.patch('/departments/:id', admin, async (req, res) => {
    await pool.query('UPDATE departments SET name = $2 WHERE id = $1', [idOf(req), s.department.parse(req.body).name]);
    res.json({ ok: true });
  });

  r.delete('/departments/:id', admin, async (req, res) => {
    await pool.query('DELETE FROM departments WHERE id = $1', [idOf(req)]);
    res.json({ ok: true });
  });

  r.get('/users', admin, async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT id, email, name, role, active, last_login_at, password_hash IS NOT NULL AS joined
       FROM users ORDER BY active DESC, lower(name)`,
    );
    res.json(rows);
  });

  r.post('/users', admin, async (req, res) => {
    const body = s.invite.parse(req.body);
    const token = await tx(pool, async (db) => {
      const { rows } = await db.query('INSERT INTO users (email, name, role) VALUES ($1, $2, $3) RETURNING id', [
        body.email, body.name, body.role,
      ]);
      return auth.createInvite(db, rows[0].id);
    });
    res.status(201).json({ token });
  });

  r.post('/users/:id/link', admin, async (req, res) => {
    const id = idOf(req);
    const token = await tx(pool, async (db) => {
      const { rows } = await db.query('SELECT 1 FROM users WHERE id = $1 AND active', [id]);
      if (!rows[0]) throw fail(404, 'Turn this account back on first.');
      return auth.createInvite(db, id);
    });
    res.json({ token });
  });

  r.patch('/users/:id', admin, async (req, res) => {
    const id = idOf(req);
    const body = s.userPatch.parse(req.body);
    await tx(pool, async (db) => {
      // Lock the admins so two of them cannot demote each other at the same moment.
      await db.query(`SELECT id FROM users WHERE role = 'admin' ORDER BY id FOR UPDATE`);
      const user = (await db.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!user) throw fail(404, 'This person no longer exists.');
      const next = { ...user, ...body };
      await db.query('UPDATE users SET name = $2, role = $3, active = $4 WHERE id = $1', [id, next.name, next.role, next.active]);
      const left = await db.query(`SELECT 1 FROM users WHERE role = 'admin' AND active AND password_hash IS NOT NULL LIMIT 1`);
      if (!left.rows[0]) throw fail(400, 'There must be at least one active admin.');
      if (!next.active) {
        await db.query('DELETE FROM sessions WHERE user_id = $1', [id]);
        await db.query('DELETE FROM invites WHERE user_id = $1', [id]);
      }
    });
    res.json({ ok: true });
  });

  return r;
}
