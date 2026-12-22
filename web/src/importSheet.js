const COLUMNS = {
  name: /^(projects?|project name|name)$/,
  summary: /^(what.*do|description|summary)/,
  stage: /^(timing|stage|status)$/,
  department: /^(dept|department)/,
  owner: /^(owner|lead)$/,
  build_hours: /^build/,
  maintenance_hours: /^(maintenance|upkeep)/,
  benefits: /^benefits?$/,
  revenue: /^revenue/,
  savings: /^(cost )?savings?/,
  complexity: /^complexity$/,
};

const STAGE_WORDS = [
  ['on_hold', /hold|pause/], ['retired', /retire|cancel/], ['live', /live|done|complete/],
  ['current', /current|progress|active|now/], ['planned', /plan|next|future|upcoming/],
];

const clean = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
const toHours = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(clean(v).replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const toDollars = (v) => {
  const n = typeof v === 'number' ? v : Number(clean(v).replace(/[$,\s]/g, '') || NaN);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * Turns raw sheet rows into projects. The header row can sit anywhere in the sheet: it is
 * the first row with a project column and at least one other column we recognise.
 */
export function parseRows(rows) {
  for (const [i, row] of rows.entries()) {
    const at = {};
    row.forEach((cell, col) => {
      const label = clean(cell).toLowerCase();
      const key = Object.keys(COLUMNS).find((k) => !(k in at) && COLUMNS[k].test(label));
      if (key) at[key] = col;
    });
    if (!('name' in at) || Object.keys(at).length < 2) continue;
    const get = (r, key) => (key in at ? r[at[key]] : null);
    return rows
      .slice(i + 1)
      .filter((r) => clean(get(r, 'name')))
      .map((r) => {
        const word = clean(get(r, 'stage')).toLowerCase();
        return {
          name: clean(get(r, 'name')),
          summary: String(get(r, 'summary') ?? '').trim().replace(/\s*\n\s*/g, '\n'),
          stage: STAGE_WORDS.find(([, re]) => re.test(word))?.[0] ?? 'idea',
          department: clean(get(r, 'department')),
          owner: clean(get(r, 'owner')),
          build_hours: toHours(get(r, 'build_hours')),
          maintenance_hours: toHours(get(r, 'maintenance_hours')),
          benefits: String(get(r, 'benefits') ?? '').trim(),
          revenue: toDollars(get(r, 'revenue')),
          savings: toDollars(get(r, 'savings')),
          complexity: clean(get(r, 'complexity')).toLowerCase().match(/^(low|high)$/)?.[0] ?? 'medium',
        };
      });
  }
  throw new Error('No project list found. The sheet needs a header row with a "Projects" column.');
}
