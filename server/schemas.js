import { z } from 'zod';

const text = (max) => z.string().trim().max(max);
const required = (label, max) => text(max).min(1, `${label} is required.`);
const hours = z.number().min(0, 'Hours cannot be negative.').max(1_000_000).nullable();
const dollars = z.number().min(0, 'Dollar amounts cannot be negative.').max(1_000_000_000).nullable();
const complexity = z.enum(['low', 'medium', 'high']);
const date = z.iso.date('Use a valid date.').nullable();

export const health = z.enum(['not_started', 'on_track', 'at_risk', 'off_track']);
export const stage = z.enum(['idea', 'planned', 'current', 'live', 'on_hold', 'retired']);
export const password = z.string().min(12, 'Use at least 12 characters.').max(200);
export const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.'));
export const role = z.enum(['admin', 'editor', 'viewer']);

const projectFields = z.object({
  name: required('Project name', 160),
  summary: text(4000),
  stage,
  health,
  priority: z.enum(['high', 'medium', 'low']),
  department_id: z.number().int().nullable(),
  owner: text(120),
  start_date: date,
  target_date: date,
  build_hours: hours,
  maintenance_hours: hours,
  maintenance_period: z.enum(['year', 'month']),
  hours_saved: hours,
  benefits: text(2000),
  revenue: dollars,
  savings: dollars,
  complexity,
  quick_win: z.enum(['auto', 'yes', 'no']),
  // http(s) only: this is rendered as a link, so javascript: URLs must not get in.
  link: text(500).refine((v) => v === '' || /^https?:\/\//i.test(v), 'Links must start with https://'),
});

export const projectPatch = projectFields.partial().strict();
export const projectCreate = projectPatch.required({ name: true });

export const projectRequest = projectFields
  .pick({ department_id: true, hours_saved: true })
  .partial()
  .extend({ name: required('Name', 160), summary: required('Description', 4000) })
  .strict();

/** From someone without an account. The department is typed, so the form does not have to list ours. */
export const publicRequest = z.object({
  name: required('Name of your idea', 150),
  summary: required('Description', 3500),
  hours_saved: hours.default(null),
  department: required('Department', 120),
  requester_name: required('Your name', 120),
  requester_email: email.pipe(z.string().max(254)),
  leave_empty: z.literal('', 'This request could not be sent. Reload the page and try again.'),
}).strict();

export const importBody = z.object({
  rows: z
    .array(
      z.object({
        name: required('Project name', 160),
        summary: text(4000).default(''),
        stage: stage.default('idea'),
        department: text(120).default(''),
        owner: text(120).default(''),
        build_hours: hours.default(null),
        maintenance_hours: hours.default(null),
        maintenance_period: z.enum(['year', 'month']).default('year'),
        benefits: text(2000).default(''),
        revenue: dollars.default(null),
        savings: dollars.default(null),
        complexity: complexity.default('medium'),
      }),
    )
    .min(1)
    .max(500),
});

export const milestone = z.object({ title: required('Milestone', 200), due_date: date });
export const milestonePatch = z.object({ title: required('Milestone', 200), due_date: date, done: z.boolean() }).partial();
export const update = z.object({ body: required('Update', 4000), health: health.nullable().default(null) });
export const issuePatch = z.object({
  title: required('Issue', 200),
  type: z.enum(['access', 'communication', 'technical', 'data', 'other'], 'Choose a type.'),
  details: text(4000),
  project_id: z.number().int().nullable(),
  resolved: z.boolean(),
}).partial().strict();
export const issueCreate = issuePatch.omit({ resolved: true }).required({ title: true, type: true });
export const department = z.object({ name: required('Department', 120) });
export const settings = z.object({
  capacity_hours: z.number().positive('Enter a number above 0.').max(1_000_000),
  public_requests: z.boolean(),
}).partial().strict();
export const login = z.object({ email, password: z.string().max(200) });
export const invite = z.object({ email, name: required('Name', 120), role });
export const userPatch = z.object({ name: required('Name', 120), role, active: z.boolean() }).partial();
export const passwordChange = z.object({ current: z.string().max(200), password });
export const acceptInvite = z.object({ password });
