import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { ROLES, fmtDate } from './lib.js';
import { CopyLink, ErrorNote, Field, Options, useAction } from './ui.jsx';

function Password() {
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    setSaved(false);
    if (await run(() => api('/me/password', { method: 'POST', body: Object.fromEntries(new FormData(form)) }))) { form.reset(); setSaved(true); }
  };
  return (
    <section>
      <h2>Your password</h2>
      <form className="inline-form" onSubmit={submit}>
        <Field label="Current password">{(p) => <input {...p} name="current" type="password" autoComplete="current-password" required />}</Field>
        <Field label="New password (12 or more characters)">{(p) => <input {...p} name="password" type="password" autoComplete="new-password" minLength={12} required />}</Field>
        <button disabled={busy}>Change password</button>
      </form>
      <ErrorNote>{error}</ErrorNote>
      {saved && <p role="status">Password changed. Other devices have been signed out.</p>}
    </section>
  );
}

function People({ me }) {
  const [people, setPeople] = useState([]);
  const [link, setLink] = useState(null);
  const { busy, error, run } = useAction();
  const load = useCallback(async () => setPeople(await api('/users')), []);
  useEffect(() => { run(load); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const showLink = (name, token) => setLink({ name, url: `${window.location.origin}/invite/${token}` });
  const invite = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (await run(async () => { showLink(body.name, (await api('/users', { method: 'POST', body })).token); await load(); })) form.reset();
  };
  const patch = (u, body) => run(async () => { await api(`/users/${u.id}`, { method: 'PATCH', body }); await load(); });
  const newLink = (u) => run(async () => showLink(u.name, (await api(`/users/${u.id}/link`, { method: 'POST' })).token));

  return (
    <section>
      <h2>People</h2>
      <p className="quiet-text">Viewers can see everything, comment and add issues. Editors can also change projects and any issue. Admins can also manage people and settings.</p>
      <form className="inline-form" onSubmit={invite}>
        <Field label="Name">{(p) => <input {...p} name="name" required maxLength={120} />}</Field>
        <Field label="Email">{(p) => <input {...p} name="email" type="email" required />}</Field>
        <Field label="Role">{(p) => <select {...p} name="role" defaultValue="viewer"><Options of={ROLES} /></select>}</Field>
        <button className="primary" disabled={busy}>Create invite link</button>
      </form>
      <ErrorNote>{error}</ErrorNote>
      {link && (
        <div role="status">
          <CopyLink label={`Send this link to ${link.name}`} hint="It lets them choose a password, works once, and expires in 7 days. You will not see it again." url={link.url} />
        </div>
      )}
      <div className="scroll"><table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Last signed in</th><th>Actions</th></tr></thead>
        <tbody>
          {people.map((u) => (
            <tr key={u.id} className={u.active ? '' : 'muted'}>
              <th scope="row">{u.name}{u.id === me.id && ' (you)'}</th><td>{u.email}</td>
              <td><select aria-label={`Role for ${u.name}`} value={u.role} disabled={u.id === me.id || !u.active} onChange={(e) => patch(u, { role: e.target.value })}><Options of={ROLES} /></select></td>
              <td>{!u.active ? 'Access removed' : u.last_login_at ? fmtDate(u.last_login_at) : u.joined ? 'Never' : 'Invited'}</td>
              <td><div className="actions">
                {u.id !== me.id && u.active && <button className="link" onClick={() => newLink(u)}>{u.joined ? 'Password reset link' : 'New invite link'}</button>}
                {u.id !== me.id && <button className="link" onClick={() => patch(u, { active: !u.active })}>{u.active ? 'Remove access' : 'Restore access'}</button>}
              </div></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

function Departments({ departments, projects, reload }) {
  const { error, run } = useAction();
  const call = (path, method, body) => run(async () => { await api(path, { method, body }); await reload(); });
  const add = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (await call('/departments', 'POST', Object.fromEntries(new FormData(form)))) form.reset();
  };
  const rename = (d) => {
    const name = window.prompt('Department name', d.name)?.trim();
    if (name && name !== d.name) call(`/departments/${d.id}`, 'PATCH', { name });
  };
  return (
    <section>
      <h2>Departments</h2>
      <ul className="rows">
        {departments.map((d) => {
          const used = projects.filter((p) => p.department_id === d.id).length;
          return (
            <li key={d.id}><span>{d.name}</span><span className="actions">
              <button className="link" aria-label={`Rename ${d.name}`} onClick={() => rename(d)}>Rename</button>
              {used ? <span className="quiet-text">Used by {used}</span> : <button className="link" aria-label={`Delete ${d.name}`} onClick={() => call(`/departments/${d.id}`, 'DELETE')}>Delete</button>}
            </span></li>
          );
        })}
      </ul>
      <form className="inline-form" onSubmit={add}>
        <Field label="New department">{(p) => <input {...p} name="name" required maxLength={120} />}</Field>
        <button>Add department</button>
      </form>
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}

function Requests({ settings, reload }) {
  const { busy, error, run } = useAction();
  const open = settings.public_requests;
  const toggle = () => run(async () => { await api('/settings', { method: 'PATCH', body: { public_requests: !open } }); await reload(); });
  return (
    <section>
      <h2>Request form</h2>
      <p>{open
        ? 'Anyone with this link can request a project without an account. They cannot see anything else in the tracker.'
        : 'The form is closed to people without an account. Anyone who can sign in can still use it.'}</p>
      {open && <CopyLink label="Link to share" url={`${window.location.origin}/request`} />}
      <button disabled={busy} onClick={toggle}>{open ? 'Close the public form' : 'Open the public form'}</button>
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}

function Capacity({ settings, reload }) {
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const capacity_hours = Number(new FormData(e.currentTarget).get('hours'));
    setSaved(await run(async () => { await api('/settings', { method: 'PATCH', body: { capacity_hours } }); await reload(); }));
  };
  return (
    <section>
      <h2>Full-time year</h2>
      <form className="inline-form" onSubmit={submit}>
        <Field label="Hours in a full-time year" hint="38 hours a week for 52 weeks is 1,976. The overview measures workload against this.">
          {(p) => <input {...p} name="hours" type="number" min="1" step="any" defaultValue={settings.capacity_hours} onChange={() => setSaved(false)} required />}
        </Field>
        <button disabled={busy}>Save hours</button>
      </form>
      <ErrorNote>{error}</ErrorNote>
      {saved && <p role="status">Hours saved.</p>}
    </section>
  );
}

export function Settings({ user, isAdmin, departments, projects, settings, reload }) {
  return (
    <div className="settings">
      <h1>Settings</h1>
      {isAdmin && <><People me={user} /><Requests settings={settings} reload={reload} /><Departments {...{ departments, projects, reload }} /><Capacity settings={settings} reload={reload} /></>}
      <Password />
    </div>
  );
}
