import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRows } from '../web/src/importSheet.js';
import { attention, byDepartment, isQuickWin, rankProjects, toCsv, workload } from '../web/src/lib.js';

const project = (over) => ({
  id: 1, name: 'A', summary: '', stage: 'current', health: 'on_track', priority: 'medium', department: null, owner: '',
  build_hours: 0, maintenance_hours: 0, maintenance_period: 'year', hours_saved: null, link: '',
  benefits: '', revenue: null, savings: null, complexity: 'medium', quick_win: 'auto',
  start_date: null, target_date: null, created_at: '2026-01-01T00:00:00Z', last_update_at: null, ...over,
});

test('import finds a header that is not in the first row or column, and keeps blanks apart from zero', () => {
  const unvalued = { benefits: '', revenue: null, savings: null, complexity: 'medium' };
  const rows = parseRows([
    [null, null, null, null, null, 1976],
    [null, 'Projects', 'Whats it do', 'Timing', 'Dept', 'Build & install', 'Maintenance'],
    [null, 'Example bot', 'Reads \nthings', 'Current', 'Finance', 0, 12],
    [null, 'Example two', null, 'On hold', 'Finance', null, null],
    [null, null, null, null, null, null, null],
  ]);
  assert.deepEqual(rows, [
    { name: 'Example bot', summary: 'Reads\nthings', stage: 'current', department: 'Finance', owner: '', build_hours: 0, maintenance_hours: 12, ...unvalued },
    { name: 'Example two', summary: '', stage: 'on_hold', department: 'Finance', owner: '', build_hours: null, maintenance_hours: null, ...unvalued },
  ]);
  assert.throws(() => parseRows([['nothing', 'here']]), /No project list/);
});

test('workload counts build for current, upkeep for current and live, and converts months', () => {
  assert.deepEqual(
    workload([
      project({ build_hours: 100, maintenance_hours: 12 }),
      project({ stage: 'live', build_hours: 500, maintenance_hours: 2, maintenance_period: 'month' }),
      project({ stage: 'planned', build_hours: 40, maintenance_hours: null }),
      project({ stage: 'idea', build_hours: 999 }),
    ]),
    { build: 100, upkeep: 36, planned: 40, committed: 136 },
  );
});

test('attention lists each reason and ignores paused projects', () => {
  const late = project({ health: 'at_risk', target_date: '2026-05-01', build_hours: null });
  const milestones = [{ project_id: 1, due_date: '2026-05-02' }];
  assert.equal(attention(late, milestones, '2026-06-01', '2026-05-02').length, 5);
  assert.deepEqual(attention({ ...late, stage: 'on_hold' }, milestones, '2026-06-01', '2026-05-02'), []);
});

test('a project that has not started is not flagged for its health', () => {
  assert.deepEqual(attention(project({ stage: 'planned', health: 'not_started' }), []), []);
});

test('departments are listed A to Z with unassigned projects last', () => {
  const groups = byDepartment([
    project({ id: 1, department_id: null }),
    project({ id: 2, department_id: 5, department: 'Property' }),
    project({ id: 3, department_id: 9, department: 'Finance' }),
    project({ id: 4, department_id: 5, department: 'Property' }),
  ]);
  assert.deepEqual(groups.map((g) => [g.id, g.name, g.projects.map((p) => p.id)]), [
    [9, 'Finance', [3]], [5, 'Property', [2, 4]], [null, 'No department', [1]],
  ]);
});

test('CSV neutralises formulas and quotes separators', () => {
  const csv = toCsv([project({ name: '=HYPERLINK("x")', summary: 'a,b' })]);
  assert.match(csv, /"'=HYPERLINK\(""x""\)","a,b"/);
});

test('import reads benefits and dollar amounts, and leaves unclear amounts blank', () => {
  const [a, b] = parseRows([
    ['Projects', 'Benefits', 'Revenue ($ a year)', 'Cost savings', 'Complexity'],
    ['A', 'Less paper', '$20,000', 1500, 'High'],
    ['B', null, '20k', null, null],
  ]);
  assert.deepEqual([a.benefits, a.revenue, a.savings, a.complexity], ['Less paper', 20000, 1500, 'high']);
  assert.deepEqual([b.benefits, b.revenue, b.savings, b.complexity], ['', null, null, 'medium']);
});

const order = (projects) => rankProjects(projects.map((p, i) => project({ id: i, build_hours: 20, ...p }))).map((x) => x.p.name);

test('money earned ranks above money saved, however large, and no dollar value comes last', () => {
  assert.deepEqual(order([
    { name: 'none', priority: 'high' }, { name: 'saves', savings: 90000 }, { name: 'earns', revenue: 100 }, { name: 'zero', revenue: 0, savings: 0 },
  ]), ['earns', 'saves', 'none', 'zero']);
});

test('dollars are offset by build hours and complexity', () => {
  assert.deepEqual(order([
    { name: 'slow', savings: 10000, build_hours: 200 },
    { name: 'hard', savings: 10000, complexity: 'high' },
    { name: 'plain', savings: 10000 },
    { name: 'easy', savings: 10000, complexity: 'low' },
    { name: 'unestimated', savings: 999999, build_hours: null },
    { name: 'instant', savings: 9000, build_hours: 0 },
  ]), ['instant', 'easy', 'plain', 'hard', 'slow', 'unestimated']);
});

test('without dollars, priority then time saved decides, and only work still to do is ranked', () => {
  assert.deepEqual(order([
    { name: 'low', priority: 'low', hours_saved: 900 }, { name: 'some', hours_saved: 10 }, { name: 'more', hours_saved: 50 },
    { name: 'unknown' }, { name: 'high', priority: 'high' }, { name: 'live', stage: 'live', revenue: 5 }, { name: 'held', stage: 'on_hold', revenue: 5 },
  ]), ['high', 'more', 'some', 'unknown', 'low']);
});

test('quick wins are under 8 build hours unless an editor decides', () => {
  const quick = (over) => isQuickWin(project(over));
  assert.deepEqual([quick({ build_hours: 7.5 }), quick({ build_hours: 8 }), quick({ build_hours: null })], [true, false, false]);
  assert.deepEqual([quick({ build_hours: 30, quick_win: 'yes' }), quick({ build_hours: 2, quick_win: 'no' })], [true, false]);
  assert.equal(quick({ build_hours: 2, stage: 'live' }), false);
});
