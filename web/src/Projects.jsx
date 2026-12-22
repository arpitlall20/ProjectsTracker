import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from './api.js';
import { ImportDialog } from './ImportDialog.jsx';
import { COMPLEXITY, HEALTH, PRIORITY, RANK_GROUPS, STAGES, byDepartment, day, dollars, fmt, fmtDate, isNewRequest, isQuickWin, plural, rankProjects, toCsv, upkeep, workload } from './lib.js';
import { ProjectForm } from './ProjectForm.jsx';
import { ErrorNote, Health, Options, Stage, useAction } from './ui.jsx';

const orDash = (n) => (n == null ? <span className="quiet-text">Not set</span> : fmt(n));

const Tags = ({ p }) => (
  <>{isNewRequest(p) && <span className="tag">New request</span>}{isQuickWin(p) && <span className="tag">Quick win</span>}</>
);

const Row = ({ p, grouped }) => (
  <tr>
    <th scope="row"><Link to={`/projects/${p.id}`}>{p.name}</Link><Tags p={p} />{p.summary && <p className="clamp">{p.summary}</p>}</th>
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

/** Ranks come from every project, so filtering the list does not renumber it. */
function Ranked({ ranking }) {
  if (!ranking.length) return <p className="empty">Only ideas, planned and current projects are ranked, and none match these filters.</p>;
  return (
    <>
      <p className="quiet-text rank-note">Money earned ranks first, then money saved. Within each, the order is dollars a year for each build hour, adjusted for complexity. Projects with no dollar value go by their High, Medium or Low priority.</p>
      <div className="scroll"><table className="projects">
        <thead><tr>
          <th className="num">Rank</th><th>Project</th><th>Stage</th><th className="num">Value a year</th><th className="num">Build hours</th><th>Complexity</th><th className="num">Value per hour</th>
        </tr></thead>
        {[...Map.groupBy(ranking, (x) => x.group)].map(([group, list]) => (
          <tbody key={group}>
            <tr className="group"><th scope="rowgroup" colSpan={7}>{RANK_GROUPS[group]} <span>{plural(list.length, 'project')}</span></th></tr>
            {list.map(({ p, rank, value, perHour }) => (
              <tr key={p.id}>
                <td className="num rank">{rank}</td>
                <th scope="row"><Link to={`/projects/${p.id}`}>{p.name}</Link><Tags p={p} />{(p.benefits || p.summary) && <p className="clamp">{p.benefits || p.summary}</p>}</th>
                <td><Stage value={p.stage} /></td>
                <td className="num">{group === 'other' ? `${PRIORITY[p.priority]} priority` : dollars(value)}</td>
                <td className="num">{orDash(p.build_hours)}</td><td>{COMPLEXITY[p.complexity]}</td>
                <td className="num">{perHour == null ? <span className="quiet-text">{p.build_hours == null ? 'Needs build hours' : 'Not set'}</span> : group === 'other' ? `${fmt(perHour)} hours saved` : dollars(perHour)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table></div>
    </>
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
                <Link to={`/projects/${p.id}`} draggable={false}>{p.name}</Link><Tags p={p} />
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
    && (!get('quick') || isQuickWin(p))
    && (!get('dept') || String(p.department_id ?? 'none') === get('dept')));

  const ids = new Set(shown.map((p) => p.id));
  const view = ['priority', 'department', 'board'].includes(get('view')) ? get('view') : '';

  const move = (id, stage) => {
    if (!projects.some((p) => p.id === id && p.stage !== stage)) return;
    run(async () => { await api(`/projects/${id}`, { method: 'PATCH', body: { stage } }); await reload(); });
  };
  const download = () => {
    // The byte order mark makes Excel read the file as UTF-8.
    const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(shown, projects)], { type: 'text/csv' }));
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
            <div className="toggle"><button aria-pressed={Boolean(get('quick'))} onClick={() => set('quick', get('quick') ? '' : '1')}>Quick wins only</button></div>
            <div className="toggle push" role="group" aria-label="View">
              <button aria-pressed={!view} onClick={() => set('view', '')}>List</button>
              <button aria-pressed={view === 'priority'} onClick={() => set('view', 'priority')}>By priority</button>
              <button aria-pressed={view === 'department'} onClick={() => set('view', 'department')}>By department</button>
              <button aria-pressed={view === 'board'} onClick={() => set('view', 'board')}>Board</button>
            </div>
          </div>
          {!shown.length ? <p className="empty">No projects match these filters. <button className="link" onClick={() => setParams({}, { replace: true })}>Clear filters</button></p>
            : view === 'board' ? <Board projects={shown} canEdit={canEdit} onMove={move} />
            : view === 'priority' ? <Ranked ranking={rankProjects(projects).filter((x) => ids.has(x.p.id))} /> : <List projects={shown} grouped={view === 'department'} />}
        </>
      )}
      {open === 'new' && <ProjectForm departments={departments} onClose={() => setOpen(null)} onSaved={(id) => navigate(`/projects/${id}`)} />}
      {open === 'import' && <ImportDialog existing={projects} onClose={() => setOpen(null)} onDone={reload} />}
    </>
  );
}
