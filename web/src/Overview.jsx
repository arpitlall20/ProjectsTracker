import { Link } from 'react-router-dom';
import { RANK_GROUPS, attention, byDepartment, day, dollars, fmt, fmtDate, isNewRequest, isQuickWin, percent, plural, rankProjects, workload } from './lib.js';
import { CopyLink, Health, Stage } from './ui.jsx';

function Capacity({ projects, capacity }) {
  const w = workload(projects);
  const total = w.committed + w.planned;
  const scale = Math.max(capacity, total);
  const parts = [
    ['build', 'Building current projects', w.build],
    ['upkeep', 'A year of upkeep', w.upkeep],
    ['planned', 'Planned, not started', w.planned],
  ];
  const free = capacity - total;
  return (
    <section aria-labelledby="capacity">
      <h2 id="capacity" className="sr-only">Workload</h2>
      <p className="hero"><strong>{fmt(w.committed)}</strong> of {fmt(capacity)} hours committed</p>
      <p className="lede">
        That is {percent(w.committed / capacity)} of one full-time year.
        {w.planned > 0 && ` Starting everything planned would take it to ${percent(total / capacity)}.`}
      </p>
      <div className="capacity-bar" aria-hidden="true">
        {parts.map(([key, , n]) => n > 0 && <span key={key} className={key} style={{ width: `${(n / scale) * 100}%` }} />)}
      </div>
      <dl className="legend">
        {parts.map(([key, label, n]) => (
          <div key={key}><dt><i className={key} />{label}</dt><dd>{plural(n, 'hour')}</dd></div>
        ))}
        <div><dt><i className="free" />{free >= 0 ? 'Still free' : 'Over capacity'}</dt><dd>{plural(Math.abs(free), 'hour')}</dd></div>
      </dl>
    </section>
  );
}

function Departments({ projects }) {
  const rows = byDepartment(projects.filter((p) => ['current', 'live'].includes(p.stage)))
    .map((g) => ({ id: g.id ?? 'none', name: g.name, count: g.projects.length, ...workload(g.projects) }))
    .sort((a, b) => b.committed - a.committed || a.name.localeCompare(b.name));
  const max = Math.max(1, ...rows.map((r) => r.committed));
  return (
    <section>
      <h2>Hours by department</h2>
      {!rows.length ? <p className="empty">Current and live projects will show here.</p> : (
        <div className="scroll"><table className="dept">
          <thead><tr><th>Department</th><th className="num">Projects</th><th className="num">Build</th><th className="num">Upkeep a year</th><th aria-hidden="true" /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row"><Link to={`/projects?dept=${r.id}`}>{r.name}</Link></th><td className="num">{r.count}</td>
                <td className="num">{fmt(r.build)}</td><td className="num">{fmt(r.upkeep)}</td>
                <td className="bar-cell" aria-hidden="true">
                  <div className="bar">
                    {r.build > 0 && <span className="build" style={{ width: `${(r.build / max) * 100}%` }} />}
                    {r.upkeep > 0 && <span className="upkeep" style={{ width: `${(r.upkeep / max) * 100}%` }} />}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}

/** For editors, who are the ones that can act on a request. */
function Requests({ projects, open }) {
  const waiting = projects.filter(isNewRequest).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return (
    <section>
      <h2>Requests to review</h2>
      {!waiting.length ? <p className="empty">No requests are waiting.</p> : (
        <ul className="rows">
          {waiting.map((p) => (
            <li key={p.id}>
              <div><Link to={`/projects/${p.id}`}>{p.name}</Link><p className="clamp">{p.summary}</p>
                <p className="quiet-text">{[p.requester, p.department].filter(Boolean).join(', ')}</p></div>
              <time dateTime={p.created_at}>{fmtDate(p.created_at)}</time>
            </li>
          ))}
        </ul>
      )}
      {open && <CopyLink label="Request form link" hint="Send this to departments. They do not need an account." url={`${window.location.origin}/request`} />}
    </section>
  );
}

function TopPriorities({ projects }) {
  const top = rankProjects(projects).slice(0, 5);
  return (
    <section>
      <h2>Top priorities</h2>
      {!top.length ? <p className="empty">Ideas, planned and current projects will be ranked here.</p> : (
        <>
          <ul className="rows">
            {top.map(({ p, rank, group, value }) => (
              <li key={p.id}>
                <div>{rank}. <Link to={`/projects/${p.id}`}>{p.name}</Link>{isQuickWin(p) && <span className="tag">Quick win</span>}
                  <p>{group === 'other' ? RANK_GROUPS.other : `${RANK_GROUPS[group]}: ${dollars(value)} a year`}</p></div>
                <Stage value={p.stage} />
              </li>
            ))}
          </ul>
          <p><Link to="/projects?view=priority">See the full ranking</Link></p>
        </>
      )}
    </section>
  );
}

export function Overview({ projects, milestones, updates, issues, settings, canEdit }) {
  if (!projects.length) {
    return (
      <>
        <h1>Overview</h1>
        <p className="lede">There are no projects yet.</p>
        {canEdit && <p>Add your first one, or bring in your spreadsheet, on the <Link to="/projects">Projects page</Link>.</p>}
      </>
    );
  }

  const flagged = projects.map((p) => ({ p, reasons: attention(p, milestones) })).filter((x) => x.reasons.length)
    .sort((a, b) => b.reasons.length - a.reasons.length);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const running = (p) => ['planned', 'current', 'live'].includes(p.stage);
  const [from, to] = [day(), day(45)];
  const upcoming = [
    ...milestones.filter((m) => byId.has(m.project_id) && running(byId.get(m.project_id)))
      .map((m) => ({ key: `m${m.id}`, date: m.due_date, what: m.title, p: byId.get(m.project_id) })),
    ...projects.filter((p) => p.target_date && running(p)).map((p) => ({ key: `p${p.id}`, date: p.target_date, what: 'Target date', p })),
  ].filter((x) => x.date >= from && x.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const saved = projects.filter((p) => p.stage === 'live' || p.stage === 'current').reduce((n, p) => n + (p.hours_saved ?? 0), 0);
  const openIssues = issues.filter((x) => !x.resolved_at).length;
  const count = (stage) => projects.filter((p) => p.stage === stage).length;

  return (
    <>
      <div className="page-head">
        <h1>Overview</h1>
        <p className="quiet-text">As of {fmtDate(day())}</p>
        <button className="push" onClick={() => window.print()}>Print or save as PDF</button>
      </div>

      <Capacity projects={projects} capacity={settings.capacity_hours} />

      <dl className="facts-row">
        <div><dt>Current</dt><dd>{count('current')}</dd></div>
        <div><dt>Live</dt><dd>{count('live')}</dd></div>
        <div><dt>Planned</dt><dd>{count('planned')}</dd></div>
        <div><dt>Ideas</dt><dd>{count('idea')}</dd></div>
        <div><dt>Quick wins to do</dt><dd><Link to="/projects?view=priority&quick=1">{projects.filter(isQuickWin).length}</Link></dd></div>
        <div><dt>Open issues</dt><dd><Link to="/issues">{openIssues}</Link></dd></div>
        <div><dt>Estimated hours saved a year</dt><dd>{saved ? fmt(saved) : 'None entered'}</dd></div>
      </dl>

      <div className="columns">
        <TopPriorities projects={projects} />
        {canEdit && <Requests projects={projects} open={settings.public_requests} />}
        <section>
          <h2>Needs attention</h2>
          {!flagged.length ? <p className="empty">Nothing needs attention.</p> : (
            <ul className="rows">
              {flagged.map(({ p, reasons }) => (
                <li key={p.id}>
                  <div><Link to={`/projects/${p.id}`}>{p.name}</Link><p>{reasons.join('. ')}</p></div>
                  <Health value={p.health} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <Departments projects={projects} />
        <section>
          <h2>Coming up in the next 45 days</h2>
          {!upcoming.length ? <p className="empty">No milestones or target dates are due.</p> : (
            <ul className="rows">
              {upcoming.map((x) => (
                <li key={x.key}><div><Link to={`/projects/${x.p.id}`}>{x.p.name}</Link><p>{x.what}</p></div><time dateTime={x.date}>{fmtDate(x.date)}</time></li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2>Latest updates</h2>
          {!updates.length ? <p className="empty">Updates posted on projects will show here.</p> : (
            <ul className="rows">
              {updates.map((u) => (
                <li key={u.id}>
                  <div><Link to={`/projects/${u.project_id}`}>{u.project}</Link><p className="clamp">{u.body}</p>
                    <p className="quiet-text">{u.author}, {fmtDate(u.created_at)}</p></div>
                  {u.health && <Health value={u.health} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="print-only">
        <h2>All projects</h2>
        <table>
          <thead><tr><th>Project</th><th>Stage</th><th>Health</th><th>Department</th><th>Owner</th><th>Target</th></tr></thead>
          <tbody>{projects.map((p) => (
            <tr key={p.id}><td>{p.name}</td><td><Stage value={p.stage} /></td><td><Health value={p.health} /></td><td>{p.department}</td><td>{p.owner}</td><td>{fmtDate(p.target_date)}</td></tr>
          ))}</tbody>
        </table>
      </section>
    </>
  );
}
