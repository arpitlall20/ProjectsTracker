import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from './api.js';
import { ImportDialog } from './ImportDialog.jsx';
import { HEALTH, STAGES, byDepartment, day, fmt, fmtDate, isNewRequest, plural, toCsv, upkeep, workload } from './lib.js';
import { ProjectForm } from './ProjectForm.jsx';
import { ErrorNote, Health, Options, Stage, useAction } from './ui.jsx';

const orDash = (n) => (n == null ? <span className="quiet-text">Not set</span> : fmt(n));

const Row = ({ p, grouped }) => (
  <tr>
    <th scope="row"><Link to={`/projects/${p.id}`}>{p.name}</Link>{isNewRequest(p) && <span className="tag">New request</span>}{p.summary && <p className="clamp">{p.summary}</p>}</th>
    <td><Stage value={p.stage} /></td><td><Health value={p.health} /></td>
    {!grouped && <td>{p.department}</td>}<td>{p.owner}</td><td className="nowrap">{fmtDate(p.target_date)}</td>
    <td className="num">{orDash(p.build_hours)}</td><td className="num">{orDash(upkeep(p))}</td>
  </tr>
);

function List({ projects, grouped }) {
  return (
    <div className="scroll"><table className="projects">
      <thead><tr>
        <th>Project</th><th>Stage</th><th>Health</th>{!grouped && <th>Department</th>}<th>Owner</th><th>Target</th>
        <th className="num">Build hours</th><th className="num">Upkeep a year</th>
      </tr></thead>
      {!grouped ? <tbody>{projects.map((p) => <Row key={p.id} p={p} />)}</tbody> : byDepartment(projects).map((g) => (
        <tbody key={g.id ?? 'none'}>
          <tr className="group">
            <th scope="rowgroup" colSpan={7}>
              {g.name} <span>{plural(g.projects.length, 'project')}, {plural(workload(g.projects).committed, 'hour')} committed</span>
            </th>
          </tr>
          {g.projects.map((p) => <Row key={p.id} p={p} grouped />)}
        </tbody>
      ))}
    </table></div>
  );
}

function Board({ projects, canEdit, onMove }) {
  const [over, setOver] = useState(null);
  return (
    <div className="board">
      {Object.entries(STAGES).map(([stage, label]) => {
        const cards = projects.filter((p) => p.stage === stage);
        return (
          <section
            key={stage} className={over === stage ? 'over' : ''} aria-label={label}
            onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(stage); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); setOver(null); onMove(Number(e.dataTransfer.getData('text/plain')), stage); }}
          >
            <h2>{label} <span>{cards.length}</span></h2>
            {cards.map((p) => (
              <article key={p.id} draggable={canEdit} onDragStart={(e) => e.dataTransfer.setData('text/plain', String(p.id))}>
                <Link to={`/projects/${p.id}`} draggable={false}>{p.name}</Link>{isNewRequest(p) && <span className="tag">New request</span>}
                <p>{[p.department, p.owner].filter(Boolean).join(', ')}</p>
                <Health value={p.health} />
                {canEdit && (
                  <select aria-label={`Move ${p.name} to another stage`} value={stage} onChange={(e) => onMove(p.id, e.target.value)}>
                    <Options of={STAGES} />
                  </select>
                )}
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function Projects({ projects, departments, canEdit, reload }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(null);
  const { error, run } = useAction();
  const get = (k) => params.get(k) ?? '';
  const set = (k, v) => setParams((prev) => { const n = new URLSearchParams(prev); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const q = get('q').trim().toLowerCase();
  const shown = projects.filter((p) =>
    (!q || [p.name, p.summary, p.owner, p.department].some((v) => v?.toLowerCase().includes(q)))
    && (!get('stage') || p.stage === get('stage'))
    && (!get('health') || p.health === get('health'))
    && (!get('dept') || String(p.department_id ?? 'none') === get('dept')));

  const move = (id, stage) => {
    if (!projects.some((p) => p.id === id && p.stage !== stage)) return;
    run(async () => { await api(`/projects/${id}`, { method: 'PATCH', body: { stage } }); await reload(); });
  };
  const download = () => {
    // The byte order mark makes Excel read the file as UTF-8.
    const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(shown)], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: `projects-${day()}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="page-head">
        <h1>Projects</h1>
        <div className="push actions">
          {projects.length > 0 && <button onClick={download}>Export CSV</button>}
          {!canEdit && <button className="primary" onClick={() => navigate('/request')}>Request a project</button>}
          {canEdit && <button onClick={() => setOpen('import')}>Import from Excel</button>}
          {canEdit && <button className="primary" onClick={() => setOpen('new')}>New project</button>}
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!projects.length ? <p className="empty">No projects yet.{canEdit && ' Import your spreadsheet or create the first one.'}</p> : (
        <>
          <div className="filters">
            <input type="search" aria-label="Search projects" placeholder="Search projects" value={get('q')} onChange={(e) => set('q', e.target.value)} />
            <select aria-label="Stage" value={get('stage')} onChange={(e) => set('stage', e.target.value)}><option value="">All stages</option><Options of={STAGES} /></select>
            <select aria-label="Health" value={get('health')} onChange={(e) => set('health', e.target.value)}><option value="">Any health</option><Options of={HEALTH} /></select>
            <select aria-label="Department" value={get('dept')} onChange={(e) => set('dept', e.target.value)}>
              <option value="">All departments</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="none">No department</option>
            </select>
            <div className="toggle push" role="group" aria-label="View">
              <button aria-pressed={!['department', 'board'].includes(get('view'))} onClick={() => set('view', '')}>List</button>
              <button aria-pressed={get('view') === 'department'} onClick={() => set('view', 'department')}>By department</button>
              <button aria-pressed={get('view') === 'board'} onClick={() => set('view', 'board')}>Board</button>
            </div>
          </div>
          {!shown.length ? <p className="empty">No projects match these filters. <button className="link" onClick={() => setParams({}, { replace: true })}>Clear filters</button></p>
            : get('view') === 'board' ? <Board projects={shown} canEdit={canEdit} onMove={move} /> : <List projects={shown} grouped={get('view') === 'department'} />}
        </>
      )}
      {open === 'new' && <ProjectForm departments={departments} onClose={() => setOpen(null)} onSaved={(id) => navigate(`/projects/${id}`)} />}
      {open === 'import' && <ImportDialog existing={projects} onClose={() => setOpen(null)} onDone={reload} />}
    </>
  );
}
