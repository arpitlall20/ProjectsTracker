import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from './api.js';
import { ProjectIssues } from './Issues.jsx';
import { COMPLEXITY, HEALTH, PRIORITY, QUICK_WIN, RANK_GROUPS, STAGES, day, dollars, fmtDate, hours, isNewRequest, isQuickWin, rankProjects, upkeep } from './lib.js';
import { ProjectForm } from './ProjectForm.jsx';
import { ErrorNote, Field, Health, Options, Stage, useAction } from './ui.jsx';

const FIELD_NAMES = {
  name: 'name', summary: 'description', stage: 'stage', health: 'health', priority: 'priority', department_id: 'department',
  owner: 'owner', start_date: 'start date', target_date: 'target date', build_hours: 'build hours',
  maintenance_hours: 'maintenance hours', maintenance_period: 'maintenance period', hours_saved: 'time saved', link: 'link',
  benefits: 'benefits', revenue: 'money it brings in', savings: 'money it saves', complexity: 'complexity', quick_win: 'quick win',
};
const ITEM_ACTIONS = {
  milestone_added: 'added the milestone', milestone_done: 'completed the milestone',
  milestone_reopened: 'reopened the milestone', milestone_removed: 'removed the milestone',
  issue_added: 'added the issue', issue_resolved: 'resolved the issue',
  issue_reopened: 'reopened the issue', issue_removed: 'removed the issue',
};
function describe({ action, detail }) {
  if (action === 'created') return 'created this project';
  if (action === 'requested') return 'requested this project';
  if (action === 'reviewed') return 'marked this request as reviewed';
  if (action === 'imported') return 'imported this project';
  if (action !== 'changed') return `${ITEM_ACTIONS[action]} "${detail.title}"`;
  const show = (field, v) => {
    if (v == null || v === '') return 'blank';
    if (field.endsWith('_date')) return fmtDate(v);
    if (field === 'revenue' || field === 'savings') return `${dollars(v)} a year`;
    return { stage: STAGES, health: HEALTH, priority: PRIORITY, complexity: COMPLEXITY, quick_win: QUICK_WIN }[field]?.[v] ?? String(v);
  };
  return detail.changes.map(({ field, from, to }) =>
    ['summary', 'link', 'benefits'].includes(field) ? `edited the ${FIELD_NAMES[field]}`
      : `changed ${FIELD_NAMES[field]} from ${show(field, from)} to ${show(field, to)}`).join(', ');
}

function Milestones({ projectId, items, canEdit, act }) {
  const add = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const { title, due_date } = Object.fromEntries(new FormData(form));
    if (await act(`/projects/${projectId}/milestones`, 'POST', { title, due_date: due_date || null })) form.reset();
  };
  return (
    <section>
      <h2>Milestones</h2>
      {!items.length && <p className="empty">No milestones yet.</p>}
      <ul className="rows milestones">
        {items.map((m) => (
          <li key={m.id} className={m.done_at ? 'done' : ''}>
            <label>
              <input type="checkbox" checked={Boolean(m.done_at)} disabled={!canEdit} onChange={(e) => act(`/milestones/${m.id}`, 'PATCH', { done: e.target.checked })} />
              <span>{m.title}</span>
            </label>
            {m.due_date && <time dateTime={m.due_date} className={!m.done_at && m.due_date < day() ? 'late' : ''}>{!m.done_at && m.due_date < day() && 'Overdue, '}{fmtDate(m.due_date)}</time>}
            {canEdit && <button className="link" aria-label={`Remove ${m.title}`} onClick={() => act(`/milestones/${m.id}`, 'DELETE')}>Remove</button>}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form onSubmit={add} className="inline-form">
          <Field label="New milestone">{(p) => <input {...p} name="title" required maxLength={200} />}</Field>
          <Field label="Due">{(p) => <input {...p} name="due_date" type="date" />}</Field>
          <button>Add milestone</button>
        </form>
      )}
    </section>
  );
}

function Updates({ project, items, user, canEdit, act }) {
  const post = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const { body, health } = Object.fromEntries(new FormData(form));
    if (await act(`/projects/${project.id}/updates`, 'POST', { body, health: health || null })) form.reset();
  };
  return (
    <section>
      <h2>Updates</h2>
      <form onSubmit={post} className="composer">
        <Field label={canEdit ? 'Post an update or comment' : 'Leave a comment or question'}>{(p) => <textarea {...p} name="body" rows={3} required maxLength={4000} />}</Field>
        <div className="actions">
          {canEdit && <select name="health" aria-label="Type of post" defaultValue=""><option value="">Comment only</option>
            {Object.entries(HEALTH).map(([k, v]) => <option key={k} value={k}>Status update: {v}</option>)}</select>}
          <button className="primary">Post</button>
        </div>
      </form>
      {!items.length && <p className="empty">No updates yet.</p>}
      <ul className="rows">
        {items.map((u) => (
          <li key={u.id}>
            <div><p className="quiet-text"><b>{u.author}</b>, {fmtDate(u.created_at)}</p><p className="prose">{u.body}</p>
              {(u.user_id === user.id || user.role === 'admin') && <button className="link" onClick={() => window.confirm('Delete this post?') && act(`/updates/${u.id}`, 'DELETE')}>Delete</button>}</div>
            {u.health && <Health value={u.health} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Project({ projects, issues, departments, user, canEdit, isAdmin, reload }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const [editing, setEditing] = useState(false);
  const { error, run } = useAction();

  const load = useCallback(async () => {
    try { setData(await api(`/projects/${id}`)); setProblem(''); } catch (err) { setProblem(err.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  if (!data) return problem ? <><ErrorNote>{problem}</ErrorNote><Link to="/projects">All projects</Link></> : <p className="loading">Loading project…</p>;

  const act = (path, method, body) => run(async () => { await api(path, { method, body }); await load(); });
  const remove = async () => {
    if (!window.confirm(`Delete "${data.project.name}" with its updates, milestones and issues? This cannot be undone. To keep the history, set its stage to Retired instead.`)) return;
    if (await run(() => api(`/projects/${id}`, { method: 'DELETE' }))) navigate('/projects');
  };
  const p = data.project;
  const ranking = rankProjects(projects);
  const place = ranking.find((x) => x.p.id === p.id);
  const aYear = (n) => (n == null ? 'Not estimated' : `${dollars(n)} a year`);
  const facts = [
    ['Priority rank', place ? <>{place.rank} of {ranking.length}<br /><span className="quiet-text">{RANK_GROUPS[place.group]}</span></> : 'Only ideas, planned and current projects are ranked'],
    ['Department', p.department], ['Owner', p.owner], ...(p.requester ? [['Requested by', p.requester_email ? <>{p.requester}<br /><a href={`mailto:${p.requester_email}`}>{p.requester_email}</a></> : p.requester]] : []), ['Priority', PRIORITY[p.priority]],
    ['Start date', fmtDate(p.start_date)], ['Target date', fmtDate(p.target_date)],
    ['Build and install', hours(p.build_hours)],
    ['Maintenance', p.maintenance_hours == null ? 'Not estimated' : `${hours(p.maintenance_hours)} a ${p.maintenance_period}${p.maintenance_period === 'month' ? ` (${hours(upkeep(p))} a year)` : ''}`],
    ['Time it saves', p.hours_saved == null ? 'Not estimated' : `${hours(p.hours_saved)} a year`],
    ['Money it brings in', aYear(p.revenue)], ['Money it saves', aYear(p.savings)], ['Complexity', COMPLEXITY[p.complexity]],
  ];
  return (
    <>
      <p className="crumb"><Link to="/projects">All projects</Link></p>
      <div className="page-head">
        <h1>{p.name}</h1><Stage value={p.stage} /><Health value={p.health} />{isQuickWin(p) && <span className="tag">Quick win</span>}
        {canEdit && <button className="push primary" onClick={() => setEditing(true)}>Edit project</button>}
      </div>
      <ErrorNote>{error || problem}</ErrorNote>
      {isNewRequest(p) && (
        <div className="notice">
          <p><b>New request from {p.requester}, waiting for review.</b>{canEdit && ' Moving it to another stage also marks it as reviewed.'}</p>
          {canEdit && <button onClick={() => act(`/projects/${id}/review`, 'POST')}>Mark as reviewed</button>}
        </div>
      )}
      <div className="detail">
        <div>
          <p className="prose lede">{p.summary || 'No description yet.'}</p>
          {p.benefits && <section><h2>Benefits</h2><p className="prose">{p.benefits}</p></section>}
          <Updates project={p} items={data.updates} user={user} canEdit={canEdit} act={act} />
          <ProjectIssues projectId={p.id} issues={issues} projects={projects} user={user} canEdit={canEdit} onChange={() => Promise.all([load(), reload()])} />
          <Milestones projectId={p.id} items={data.milestones} canEdit={canEdit} act={act} />
        </div>
        <aside>
          <h2>Details</h2>
          <dl className="facts">
            {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || 'Not set'}</dd></div>)}
            {p.link && <div><dt>Link</dt><dd><a href={p.link} target="_blank" rel="noreferrer">{p.link.replace(/^https?:\/\//i, '')}</a></dd></div>}
          </dl>
          <details>
            <summary>Change history</summary>
            <ul className="history">
              {data.activity.map((a) => <li key={a.id}><b>{a.author}</b> {describe(a)}<span className="quiet-text"> {fmtDate(a.created_at)}</span></li>)}
            </ul>
          </details>
          {isAdmin && <button className="danger" onClick={remove}>Delete project</button>}
        </aside>
      </div>
      {editing && <ProjectForm project={p} departments={departments} onClose={() => setEditing(false)} onSaved={async () => { await Promise.all([load(), reload()]); setEditing(false); }} />}
    </>
  );
}
