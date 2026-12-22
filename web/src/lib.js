export const STAGES = {
  idea: 'Idea', planned: 'Planned', current: 'Current', live: 'Live', on_hold: 'On hold', retired: 'Retired',
};
export const HEALTH = { not_started: 'Not started', on_track: 'On track', at_risk: 'At risk', off_track: 'Off track' };
export const PRIORITY = { high: 'High', medium: 'Medium', low: 'Low' };
export const COMPLEXITY = { low: 'Low', medium: 'Medium', high: 'High' };
export const QUICK_WIN = { auto: 'Decide from build hours', yes: 'Yes', no: 'No' };
export const ISSUE_TYPES = {
  access: 'Access', communication: 'Communication', technical: 'Technical', data: 'Data', other: 'Other',
};
export const ROLES = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' };

const number = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 });
export const fmt = (n) => number.format(n);
export const hours = (n) => (n == null ? 'Not estimated' : `${fmt(n)} ${n === 1 ? 'hour' : 'hours'}`);
const money = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });
export const dollars = (n) => money.format(n);
export const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
export const percent = (n) => `${fmt(n * 100)}%`;

/** Local calendar date as YYYY-MM-DD, `offset` days from now. */
export function day(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
}

const dateFormat = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
/** Accepts a plain date or a timestamp. */
export const fmtDate = (v) => (v ? dateFormat.format(new Date(v.length === 10 ? `${v}T00:00` : v)) : '');

/** Upkeep in hours per year, or null when nobody has estimated it. */
export const upkeep = (p) =>
  p.maintenance_hours == null ? null : p.maintenance_hours * (p.maintenance_period === 'month' ? 12 : 1);

/**
 * Hours the team has taken on: building for current projects, plus a year of upkeep for
 * current and live ones. Planned projects are counted separately.
 */
export function workload(projects) {
  const total = { build: 0, upkeep: 0, planned: 0 };
  for (const p of projects) {
    if (p.stage === 'current') total.build += p.build_hours ?? 0;
    if (p.stage === 'current' || p.stage === 'live') total.upkeep += upkeep(p) ?? 0;
    if (p.stage === 'planned') total.planned += (p.build_hours ?? 0) + (upkeep(p) ?? 0);
  }
  return { ...total, committed: total.build + total.upkeep };
}

// Ranking: money earned comes first, then money saved, then everything else.
export const RANK_GROUPS = { revenue: 'Brings in money', savings: 'Saves money', other: 'No dollar value entered' };
export const QUICK_WIN_HOURS = 8;
const COMPLEXITY_WEIGHT = { low: 0.75, medium: 1, high: 1.5 };
const PRIORITY_ORDER = ['high', 'medium', 'low'];
const toDo = (p) => ['idea', 'planned', 'current'].includes(p.stage);

/** Work still to do that is small enough for a quick win day, unless an editor has decided. */
export const isQuickWin = (p) => toDo(p)
  && (p.quick_win === 'auto' ? p.build_hours != null && p.build_hours < QUICK_WIN_HOURS : p.quick_win === 'yes');

/** Build hours adjusted for complexity, or null when not estimated. At least 1, so tiny jobs do not divide by 0. */
const effort = (p) => (p.build_hours == null ? null : Math.max(1, p.build_hours * COMPLEXITY_WEIGHT[p.complexity]));

/**
 * Work still to do, best first, as { p, rank, group, value, perHour }. In the two dollar groups, order is
 * dollars a year for each hour of effort. The rest go by the priority set by hand, then time saved per hour.
 * A project with no build hours goes after the estimated ones it would otherwise be compared with.
 */
export function rankProjects(projects) {
  const groups = Object.keys(RANK_GROUPS);
  return projects.filter(toDo).map((p) => {
    const group = p.revenue > 0 ? 'revenue' : p.savings > 0 ? 'savings' : 'other';
    const value = (p.revenue ?? 0) + (p.savings ?? 0);
    const hoursOfEffort = effort(p);
    const worth = group === 'other' ? p.hours_saved : value;
    return { p, group, value, perHour: hoursOfEffort == null || worth == null ? null : worth / hoursOfEffort };
  }).sort((a, b) =>
    groups.indexOf(a.group) - groups.indexOf(b.group)
    || (a.group === 'other' ? PRIORITY_ORDER.indexOf(a.p.priority) - PRIORITY_ORDER.indexOf(b.p.priority) : 0)
    || (b.perHour ?? -1) - (a.perHour ?? -1)
    || b.value - a.value
    || a.p.name.localeCompare(b.p.name))
    .map((x, i) => ({ ...x, rank: i + 1 }));
}

/** Sent in through the request form, and nobody has reviewed it yet. */
export const isNewRequest = (p) => p.requester != null && !p.reviewed_at;

/** Projects grouped by department: A to Z, with projects that have no department last. */
export function byDepartment(projects) {
  return [...Map.groupBy(projects, (p) => p.department_id)]
    .map(([id, list]) => ({ id, name: list[0].department ?? 'No department', projects: list }))
    .sort((a, b) => (a.id == null) - (b.id == null) || a.name.localeCompare(b.name));
}

/** Reasons a project needs someone to look at it, worst first. */
export function attention(p, milestones, today = day(), staleBefore = day(-30)) {
  if (!['planned', 'current', 'live'].includes(p.stage)) return [];
  const reasons = [];
  if (p.health === 'at_risk' || p.health === 'off_track') reasons.push(HEALTH[p.health]);
  if (p.stage !== 'live' && p.target_date && p.target_date < today) reasons.push(`Target date passed on ${fmtDate(p.target_date)}`);
  const late = milestones.filter((m) => m.project_id === p.id && m.due_date < today).length;
  if (late) reasons.push(plural(late, 'overdue milestone'));
  if (p.build_hours == null || p.maintenance_hours == null) reasons.push('Hours not estimated');
  if (p.stage === 'current' && (p.last_update_at ?? p.created_at).slice(0, 10) < staleBefore) {
    reasons.push('No status update in 30 days');
  }
  return reasons;
}

const csvCell = (v) => {
  let s = String(v ?? '');
  // A leading = + - @ would run as a formula when the file is opened in Excel.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function toCsv(projects, all = projects) {
  const ranks = new Map(rankProjects(all).map((x) => [x.p.id, x.rank]));
  const cols = [
    ['Projects', (p) => p.name], ['What does it do', (p) => p.summary], ['Timing', (p) => STAGES[p.stage]],
    ['Dept', (p) => p.department], ['Owner', (p) => p.owner], ['Health', (p) => HEALTH[p.health]],
    ['Priority', (p) => PRIORITY[p.priority]], ['Start date', (p) => p.start_date], ['Target date', (p) => p.target_date],
    ['Build & install (hours)', (p) => p.build_hours], ['Maintenance (hours a year)', upkeep],
    ['Time saved (hours a year)', (p) => p.hours_saved],
    ['Benefits', (p) => p.benefits], ['Revenue ($ a year)', (p) => p.revenue], ['Cost savings ($ a year)', (p) => p.savings],
    ['Complexity', (p) => COMPLEXITY[p.complexity]], ['Quick win', (p) => (isQuickWin(p) ? 'Yes' : 'No')],
    ['Priority rank', (p) => ranks.get(p.id)], ['Link', (p) => p.link],
  ];
  return [cols.map((c) => c[0]), ...projects.map((p) => cols.map((c) => c[1](p)))]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n');
}
