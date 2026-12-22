import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';
import { ensureFirstAdmin } from '../server/auth.js';
import { createPool, migrate } from '../server/db.js';

const url = process.env.TEST_DATABASE_URL;
const PASSWORD = 'correct horse battery';
let pool;
let server;
let base;

/** A tiny browser stand-in that keeps its own cookie. */
const client = () => {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', cookie, ...headers },
      body: body && JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
};

const options = { skip: url ? false : 'Set TEST_DATABASE_URL to an empty, disposable database' };

if (url) {
  before(async () => {
    pool = createPool(url);
    // Refuse to run anywhere that already has data.
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`);
    if (rows[0].n) throw new Error('TEST_DATABASE_URL is not empty. Use a disposable database.');
    await migrate(pool);
    await migrate(pool); // A second start must be harmless.
    await ensureFirstAdmin(pool, { ADMIN_EMAIL: 'Admin@Example.org', ADMIN_PASSWORD: PASSWORD, ADMIN_NAME: 'Ada' });
    server = createApp(pool).listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://localhost:${server.address().port}/api`;
  });
  after(async () => {
    server?.close();
    await pool?.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await pool?.end();
  });
}

test('the API end to end', options, async (t) => {
  const anon = client();
  const admin = client();
  const viewer = client();
  let projectId;

  await t.test('nothing is readable without signing in', async () => {
    for (const path of ['/workspace', '/projects/1', '/users']) assert.equal((await anon('GET', path)).status, 401);
    assert.equal((await anon('POST', '/projects', { name: 'x' })).status, 401);
    assert.equal((await anon('POST', '/login', { email: 'admin@example.org', password: 'wrong' })).status, 401);
    assert.equal((await anon('POST', '/login', { email: 'nobody@example.org', password: 'wrong' })).status, 401);
  });

  await t.test('admin signs in; other sites cannot post', async () => {
    assert.equal((await admin('POST', '/login', { email: 'ADMIN@example.org', password: PASSWORD })).status, 200);
    assert.equal((await admin('POST', '/projects', { name: 'x' }, { origin: 'https://evil.example' })).status, 403);
  });

  await t.test('import creates departments and skips names already used', async () => {
    const rows = [{ name: 'Bot', department: 'Finance', stage: 'current', build_hours: 0, maintenance_hours: 12 }, { name: 'bot' }];
    assert.deepEqual((await admin('POST', '/import', { rows })).data, { added: 1, skipped: ['bot'] });
    const { data } = await admin('GET', '/workspace');
    assert.equal(data.projects[0].department, 'Finance');
    assert.equal(data.projects[0].build_hours, 0);
    assert.equal(data.settings.capacity_hours, 1976);
    projectId = data.projects[0].id;
  });

  await t.test('edits are validated and recorded', async () => {
    const path = `/projects/${projectId}`;
    assert.equal((await admin('PATCH', path, { target_date: '2027-03-01', owner: 'Sam' })).status, 200);
    assert.equal((await admin('PATCH', path, { link: 'javascript:alert(1)' })).status, 400);
    assert.equal((await admin('PATCH', path, { created_at: '2020-01-01' })).status, 400);
    assert.equal((await admin('PATCH', path, { build_hours: -1 })).status, 400);
    assert.equal((await admin('POST', '/projects', { name: 'BOT' })).status, 409);
    const { data } = await admin('GET', path);
    assert.equal(data.project.target_date, '2027-03-01');
    assert.deepEqual(data.activity[0].detail.changes.map((c) => c.field).sort(), ['owner', 'target_date']);
  });

  await t.test('benefits, dollar values and quick wins are saved and validated', async () => {
    const path = `/projects/${projectId}`;
    const value = { benefits: 'Less paper', revenue: 20000, savings: 1500.5, complexity: 'high', quick_win: 'yes' };
    const read = async () => {
      const { project } = (await admin('GET', path)).data;
      return Object.fromEntries(Object.keys(value).map((k) => [k, project[k]]));
    };
    assert.deepEqual(await read(), { benefits: '', revenue: null, savings: null, complexity: 'medium', quick_win: 'auto' });
    assert.equal((await admin('PATCH', path, value)).status, 200);
    assert.deepEqual(await read(), value);
    for (const bad of [{ revenue: -1 }, { savings: '5' }, { complexity: 'huge' }, { quick_win: true }]) {
      assert.equal((await admin('PATCH', path, bad)).status, 400);
    }
  });

  await t.test('milestones', async () => {
    const path = `/projects/${projectId}`;
    await admin('POST', `${path}/milestones`, { title: 'Pilot', due_date: null });
    const [m] = (await admin('GET', path)).data.milestones;
    await admin('PATCH', `/milestones/${m.id}`, { done: true });
    assert.ok((await admin('GET', path)).data.milestones[0].done_at);
  });

  let viewerId;
  await t.test('an invited viewer can read and comment, nothing else', async () => {
    const { data } = await admin('POST', '/users', { email: 'v@example.org', name: 'Vi', role: 'viewer' });
    assert.equal((await viewer('POST', `/invites/${data.token}`, { password: 'short' })).status, 400);
    assert.equal((await viewer('POST', `/invites/${data.token}`, { password: PASSWORD })).status, 200);
    assert.equal((await anon('POST', `/invites/${data.token}`, { password: PASSWORD })).status, 404);
    viewerId = (await viewer('GET', '/me')).data.user.id;

    const updates = `/projects/${projectId}/updates`;
    assert.equal((await viewer('GET', '/workspace')).status, 200);
    assert.equal((await viewer('POST', updates, { body: 'When does this land?' })).status, 201);
    assert.equal((await viewer('POST', updates, { body: 'x', health: 'off_track' })).status, 403);
    assert.equal((await viewer('PATCH', `/projects/${projectId}`, { name: 'y' })).status, 403);
    assert.equal((await viewer('DELETE', `/projects/${projectId}`)).status, 403);
    assert.equal((await viewer('GET', '/users')).status, 403);
  });

  await t.test('issues are logged by anyone and changed by their author or an editor', async () => {
    const list = async () => (await admin('GET', '/workspace')).data.issues;
    const add = (who, body) => who('POST', '/issues', body);
    assert.equal((await add(anon, { title: 'x', type: 'access' })).status, 401);
    assert.equal((await add(viewer, { title: 'x', type: 'nonsense' })).status, 400);
    assert.equal((await add(viewer, { title: ' ', type: 'access' })).status, 400);
    assert.equal((await add(viewer, { title: 'x', type: 'access', project_id: 999999 })).status, 409);
    assert.equal((await add(viewer, { title: 'No login', type: 'access', project_id: projectId })).status, 201);
    assert.equal((await add(admin, { title: 'Late replies', type: 'communication' })).status, 201);

    const [general, access] = await list();
    assert.deepEqual([general.project, general.author], [null, 'Ada']);
    assert.deepEqual([access.project, access.author, access.resolved_at], ['Bot', 'Vi', null]);

    assert.equal((await viewer('PATCH', `/issues/${general.id}`, { resolved: true })).status, 403);
    assert.equal((await viewer('DELETE', `/issues/${general.id}`)).status, 403);
    assert.equal((await viewer('PATCH', `/issues/${access.id}`, { details: 'Since Monday' })).status, 200);
    assert.equal((await admin('PATCH', `/issues/${access.id}`, { resolved: true })).status, 200);
    let now = (await list()).find((x) => x.id === access.id);
    assert.deepEqual([now.details, now.resolver], ['Since Monday', 'Ada']);
    assert.ok(now.resolved_at);

    // Editing a resolved issue keeps who resolved it and when.
    await viewer('PATCH', `/issues/${access.id}`, { title: 'No login for Sam' });
    assert.equal((await list()).find((x) => x.id === access.id).resolved_at, now.resolved_at);
    await viewer('PATCH', `/issues/${access.id}`, { resolved: false });
    now = (await list()).find((x) => x.id === access.id);
    assert.deepEqual([now.resolved_at, now.resolver], [null, null]);

    const { activity } = (await admin('GET', `/projects/${projectId}`)).data;
    assert.deepEqual(activity.slice(0, 3).map((a) => a.action), ['issue_reopened', 'issue_resolved', 'issue_added']);
    assert.equal((await viewer('DELETE', `/issues/${access.id}`)).status, 200);
    assert.equal((await admin('PATCH', `/issues/${access.id}`, { resolved: true })).status, 404);
  });

  await t.test('anyone signed in can request a project, and editors review it', async () => {
    const ask = (who, body) => who('POST', '/requests', { name: 'Room bookings', summary: 'Too many emails', ...body });
    assert.equal((await ask(anon)).status, 401);
    assert.equal((await ask(viewer, { summary: ' ' })).status, 400);
    assert.equal((await ask(viewer, { stage: 'current' })).status, 400);
    assert.equal((await ask(viewer, { name: 'BOT' })).status, 409);
    assert.equal((await viewer('POST', '/projects', { name: 'x' })).status, 403);
    const first = (await ask(viewer, { hours_saved: 40 })).data.id;
    const second = (await ask(viewer, { name: 'Roster' })).data.id;

    const get = async (id) => (await admin('GET', `/projects/${id}`)).data;
    const { project, activity } = await get(first);
    assert.deepEqual(
      [project.stage, project.health, project.requester, project.hours_saved, project.reviewed_at],
      ['idea', 'not_started', 'Vi', 40, null],
    );
    assert.equal(activity[0].action, 'requested');

    assert.equal((await viewer('POST', `/projects/${first}/review`)).status, 403);
    assert.equal((await admin('POST', `/projects/${first}/review`)).status, 200);
    const { reviewed_at } = (await get(first)).project;
    assert.ok(reviewed_at);
    await admin('POST', `/projects/${first}/review`);
    assert.equal((await get(first)).project.reviewed_at, reviewed_at);

    // Editing leaves a request waiting; choosing a stage reviews it.
    await admin('PATCH', `/projects/${second}`, { priority: 'high' });
    assert.equal((await get(second)).project.reviewed_at, null);
    await admin('PATCH', `/projects/${second}`, { stage: 'planned' });
    assert.ok((await get(second)).project.reviewed_at);

    // A project that nobody requested has nothing to review.
    await admin('POST', `/projects/${projectId}/review`);
    assert.equal((await get(projectId)).project.reviewed_at, null);
  });

  await t.test('people without an account can send a request and learn nothing else', async () => {
    const ask = (body, who = anon) => who('POST', '/requests/public', {
      name: 'Hall roster', summary: 'Shared by email', department: 'finance',
      requester_name: 'Pat', requester_email: 'Pat@Example.org', leave_empty: '', ...body,
    });
    const projects = async (who = admin) => (await who('GET', '/workspace')).data.projects;
    assert.deepEqual((await anon('GET', '/requests/public')).data, { open: true });
    assert.equal((await ask({ leave_empty: 'spam' })).status, 400);
    assert.equal((await ask({ requester_email: 'nope' })).status, 400);
    assert.equal((await ask({ stage: 'current' })).status, 400);
    assert.deepEqual(await ask(), { status: 201, data: { ok: true } });

    const sent = (await projects()).find((p) => p.name === 'Hall roster');
    assert.deepEqual(
      [sent.stage, sent.department, sent.requester, sent.requester_email, sent.requested_by, sent.reviewed_at],
      ['idea', 'Finance', 'Pat', 'pat@example.org', null, null],
    );
    assert.deepEqual((await admin('GET', `/projects/${sent.id}`)).data.activity.map((a) => [a.author, a.action]), [['Pat', 'requested']]);

    // Viewers do not get the email from either place.
    assert.ok(!('requester_email' in (await projects(viewer)).find((p) => p.id === sent.id)));
    assert.ok(!('requester_email' in (await viewer('GET', `/projects/${sent.id}`)).data.project));

    // A name that is taken gets the same reply, and an unknown department is kept.
    assert.deepEqual(await ask({ name: 'BOT', department: 'Archives' }), { status: 201, data: { ok: true } });
    const second = (await projects()).find((p) => p.name === 'BOT (2)');
    assert.equal(second.department_id, null);
    assert.match(second.summary, /Department: Archives$/);

    await admin('POST', `/projects/${sent.id}/review`);
    assert.ok((await projects()).find((p) => p.id === sent.id).reviewed_at);

    assert.equal((await viewer('PATCH', '/settings', { public_requests: false })).status, 403);
    assert.equal((await admin('PATCH', '/settings', { public_requests: false })).status, 200);
    assert.equal((await admin('GET', '/workspace')).data.settings.capacity_hours, 1976);
    assert.equal((await ask({ name: 'Late' })).status, 403);
    await admin('PATCH', '/settings', { public_requests: true });

    // 50 in a day from everyone together, then 20 an hour from one address.
    await pool.query(`INSERT INTO projects (name, requester_name, requester_email) SELECT 'Spam ' || n, 'S', 's@example.org' FROM generate_series(1, 48) n`);
    assert.match((await ask({ name: 'One more' })).data.error, /today/);
    await pool.query(`DELETE FROM projects WHERE name LIKE 'Spam %'`);
    for (let i = 0; i < 18; i++) assert.equal((await ask({ name: `Idea ${i}` })).status, 201);
    assert.match((await ask({ name: 'One more' })).data.error, /network/);
  });

  await t.test('a status update sets project health', async () => {
    await admin('POST', `/projects/${projectId}/updates`, { body: 'Waiting on access', health: 'at_risk' });
    assert.equal((await admin('GET', `/projects/${projectId}`)).data.project.health, 'at_risk');
  });

  await t.test('ideas are not started until they move to current, and risks are kept', async () => {
    const { id } = (await admin('POST', '/projects', { name: 'Maybe' })).data;
    const path = `/projects/${id}`;
    const health = async () => (await admin('GET', path)).data.project.health;
    assert.equal(await health(), 'not_started');
    await admin('PATCH', path, { stage: 'planned' });
    assert.equal(await health(), 'not_started');
    await admin('PATCH', path, { stage: 'current' });
    assert.equal(await health(), 'on_track');
    await admin('PATCH', path, { stage: 'idea' });
    assert.equal(await health(), 'not_started');
    await admin('PATCH', path, { stage: 'current', health: 'not_started' });
    assert.equal(await health(), 'not_started');
    await admin('POST', `${path}/updates`, { body: 'Blocked', health: 'at_risk' });
    await admin('PATCH', path, { stage: 'idea' });
    assert.equal(await health(), 'at_risk');

    await admin('POST', '/import', { rows: [{ name: 'Imported idea' }, { name: 'Imported live', stage: 'live' }] });
    const { projects } = (await admin('GET', '/workspace')).data;
    const imported = (name) => projects.find((p) => p.name === name).health;
    assert.equal(imported('Imported idea'), 'not_started');
    assert.equal(imported('Imported live'), 'on_track');
  });

  await t.test('removing access ends the session, and the last admin is protected', async () => {
    assert.equal((await admin('PATCH', `/users/${viewerId}`, { active: false })).status, 200);
    assert.equal((await viewer('GET', '/workspace')).status, 401);
    const me = (await admin('GET', '/me')).data.user.id;
    assert.equal((await admin('PATCH', `/users/${me}`, { role: 'viewer' })).status, 400);
    assert.equal((await admin('GET', '/users')).status, 200);
  });

  await t.test('departments in use cannot be deleted, and odd ids are a 404', async () => {
    const { departments } = (await admin('GET', '/workspace')).data;
    assert.equal((await admin('DELETE', `/departments/${departments[0].id}`)).status, 409);
    assert.equal((await admin('GET', '/projects/abc')).status, 404);
    assert.equal((await admin('GET', '/projects/99999999999')).status, 404);
  });

  await t.test('repeated wrong passwords are blocked', async () => {
    const attempts = [];
    for (let i = 0; i < 11; i++) attempts.push((await anon('POST', '/login', { email: 'z@example.org', password: 'no' })).status);
    assert.equal(attempts.at(-1), 429);
  });
});
