import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRows } from '../web/src/importSheet.js';
import { attention, byDepartment, toCsv, workload } from '../web/src/lib.js';

const project = (over) => ({
  id: 1, name: 'A', summary: '', stage: 'current', health: 'on_track', priority: 'medium', department: null, owner: '',
  build_hours: 0, maintenance_hours: 0, maintenance_period: 'year', hours_saved: null, link: '',
  start_date: null, target_date: null, created_at: '2026-01-01T00:00:00Z', last_update_at: null, ...over,
});

test('import finds a header that is not in the first row or column, and keeps blanks apart from zero', () => {
  const rows = parseRows([
    [null, null, null, null, null, 1976],
    [null, 'Projects', 'Whats it do', 'Timing', 'Dept', 'Build & install', 'Maintenance'],
    [null, 'Example bot', 'Reads \nthings', 'Current', 'Finance', 0, 12],
    [null, 'Example two', null, 'On hold', 'Finance', null, null],
    [null, null, null, null, null, null, null],
  ]);
  assert.deepEqual(rows, [
    { name: 'Example bot', summary: 'Reads\nthings', stage: 'current', department: 'Finance', owner: '', build_hours: 0, maintenance_hours: 12 },
    { name: 'Example two', summary: '', stage: 'on_hold', department: 'Finance', owner: '', build_hours: null, maintenance_hours: null },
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
