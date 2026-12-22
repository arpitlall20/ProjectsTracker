import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from './api.js';
import { ISSUE_TYPES, fmtDate, plural } from './lib.js';
import { Dialog, ErrorNote, Field, Options, useAction } from './ui.jsx';

/** Adds an issue, or edits `issue`. `projectId` is the project already chosen when adding one. */
export function IssueForm({ issue, projectId, projects, onClose, onSaved }) {
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const { project_id, ...rest } = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => {
      const body = { ...rest, project_id: project_id ? Number(project_id) : null };
      await api(issue ? `/issues/${issue.id}` : '/issues', { method: issue ? 'PATCH' : 'POST', body });
      await onSaved();
    });
  };
  return (
    <Dialog title={issue ? 'Edit issue' : 'New issue'} onClose={onClose}>
      <form onSubmit={submit} className="grid-form">
        <Field label="What is the issue?" className="wide">{(p) => <input {...p} name="title" defaultValue={issue?.title} required maxLength={200} autoFocus />}</Field>
        <Field label="Type">
          {(p) => (
            <select {...p} name="type" defaultValue={issue?.type ?? ''} required>
              <option value="" disabled>Choose a type</option><Options of={ISSUE_TYPES} />
            </select>
          )}
        </Field>
        <Field label="Project">
          {(p) => (
            <select {...p} name="project_id" defaultValue={(issue ? issue.project_id : projectId) ?? ''}>
              <option value="">No specific project</option>
              {projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          )}
        </Field>
        <Field label="Details" hint="Who is affected, and what is needed to fix it. Do not put passwords here." className="wide">{(p) => <textarea {...p} name="details" defaultValue={issue?.details} rows={4} maxLength={4000} />}</Field>
        <div className="wide form-end">
          <ErrorNote>{error}</ErrorNote>
          <button className="primary" disabled={busy}>{issue ? 'Save changes' : 'Add issue'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** `onChange` runs after anything is saved, and should reload the issues. */
export function IssueList({ issues, projects, user, canEdit, onChange, showProject = false }) {
  const [editing, setEditing] = useState(null);
  const { busy, error, run } = useAction();
  const act = (issue, method, body) => run(async () => { await api(`/issues/${issue.id}`, { method, body }); await onChange(); });
  return (
    <>
      <ErrorNote>{error}</ErrorNote>
      <ul className="rows issues">
        {issues.map((x) => {
          const mine = x.user_id === user.id;
          return (
            <li key={x.id}>
              <div>
                <p><b>{x.title}</b></p>
                {x.details && <p className="prose">{x.details}</p>}
                <p className="quiet-text">
                  {ISSUE_TYPES[x.type]}
                  {showProject && <>, {x.project_id ? <Link to={`/projects/${x.project_id}`}>{x.project}</Link> : 'no specific project'}</>}
                  . Added by {x.author}, {fmtDate(x.created_at)}.
                  {x.resolved_at && ` Resolved by ${x.resolver}, ${fmtDate(x.resolved_at)}.`}
                </p>
                <div className="actions">
                  {(mine || canEdit) && <button className="link" aria-label={`Edit ${x.title}`} onClick={() => setEditing(x)}>Edit</button>}
                  {(mine || user.role === 'admin') && <button className="link" aria-label={`Delete ${x.title}`} disabled={busy} onClick={() => window.confirm('Delete this issue? To keep it in the log, mark it resolved instead.') && act(x, 'DELETE')}>Delete</button>}
                </div>
              </div>
              {mine || canEdit
                ? <button aria-label={`${x.resolved_at ? 'Reopen' : 'Mark resolved'}: ${x.title}`} disabled={busy} onClick={() => act(x, 'PATCH', { resolved: !x.resolved_at })}>{x.resolved_at ? 'Reopen' : 'Mark resolved'}</button>
                : <span className="quiet-text">{x.resolved_at ? 'Resolved' : 'Open'}</span>}
            </li>
          );
        })}
      </ul>
      {editing && <IssueForm issue={editing} projects={projects} onClose={() => setEditing(null)} onSaved={async () => { await onChange(); setEditing(null); }} />}
    </>
  );
}

const STATUS = { open: 'Open', resolved: 'Resolved', all: 'All' };

export function Issues({ issues, projects, user, canEdit, reload }) {
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const get = (k) => params.get(k) ?? '';
  const set = (k, v) => setParams((prev) => { const n = new URLSearchParams(prev); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const status = Object.hasOwn(STATUS, get('status')) ? get('status') : 'open';
  const q = get('q').trim().toLowerCase();
  const matching = issues.filter((x) =>
    (!q || [x.title, x.details, x.project, x.author].some((v) => v?.toLowerCase().includes(q)))
    && (!get('type') || x.type === get('type'))
    && (!get('project') || String(x.project_id ?? 'none') === get('project')));
  const byStatus = {
    open: matching.filter((x) => !x.resolved_at),
    resolved: matching.filter((x) => x.resolved_at),
    all: matching,
  };
  const shown = byStatus[status];
  const filtered = Boolean(q || get('type') || get('project'));

  return (
    <>
      <div className="page-head">
        <h1>Issues</h1>
        <button className="push primary" onClick={() => setAdding(true)}>New issue</button>
      </div>
      {!issues.length ? <p className="empty">No issues yet. Add one when something is getting in the way, such as missing access.</p> : (
        <>
          <div className="filters">
            <input type="search" aria-label="Search issues" placeholder="Search issues" value={get('q')} onChange={(e) => set('q', e.target.value)} />
            <select aria-label="Type" value={get('type')} onChange={(e) => set('type', e.target.value)}><option value="">All types</option><Options of={ISSUE_TYPES} /></select>
            <select aria-label="Project" value={get('project')} onChange={(e) => set('project', e.target.value)}>
              <option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="none">No specific project</option>
            </select>
            <div className="toggle push" role="group" aria-label="Status">
              {Object.entries(STATUS).map(([k, label]) => (
                <button key={k} aria-pressed={status === k} onClick={() => set('status', k === 'open' ? '' : k)}>{label} ({byStatus[k].length})</button>
              ))}
            </div>
          </div>
          {!shown.length && (
            <p className="empty">
              {filtered ? 'No issues match these filters. ' : status === 'open' ? 'No open issues.' : 'Nothing has been resolved yet.'}
              {filtered && <button className="link" onClick={() => setParams({}, { replace: true })}>Clear filters</button>}
            </p>
          )}
          <IssueList issues={shown} projects={projects} user={user} canEdit={canEdit} onChange={reload} showProject />
        </>
      )}
      {adding && <IssueForm projectId={Number(get('project')) || null} projects={projects} onClose={() => setAdding(false)} onSaved={async () => { await reload(); setAdding(false); }} />}
    </>
  );
}

/** The issues of one project, for its page. */
export function ProjectIssues({ projectId, issues, projects, user, canEdit, onChange }) {
  const [adding, setAdding] = useState(false);
  const mine = issues.filter((x) => x.project_id === projectId);
  const open = mine.filter((x) => !x.resolved_at);
  const resolved = mine.filter((x) => x.resolved_at);
  const list = { projects, user, canEdit, onChange };
  return (
    <section>
      <div className="section-head"><h2>Issues</h2><button className="push" onClick={() => setAdding(true)}>Add issue</button></div>
      {!open.length && <p className="empty">No open issues.</p>}
      <IssueList issues={open} {...list} />
      {resolved.length > 0 && (
        <details><summary>{plural(resolved.length, 'resolved issue')}</summary><IssueList issues={resolved} {...list} /></details>
      )}
      {adding && <IssueForm projectId={projectId} projects={projects} onClose={() => setAdding(false)} onSaved={async () => { await onChange(); setAdding(false); }} />}
    </section>
  );
}
