import { useState } from 'react';
import { healthForStage } from '../../shared/health.js';
import { api } from './api.js';
import { COMPLEXITY, HEALTH, PRIORITY, QUICK_WIN, QUICK_WIN_HOURS, STAGES } from './lib.js';
import { Dialog, ErrorNote, Field, Options, useAction } from './ui.jsx';

const BLANK = {
  name: '', summary: '', stage: 'idea', health: 'not_started', priority: 'medium', department_id: null, owner: '',
  start_date: null, target_date: null, build_hours: null, maintenance_hours: null, maintenance_period: 'year',
  hours_saved: null, link: '', benefits: '', revenue: null, savings: null, complexity: 'medium', quick_win: 'auto',
};
const NUMBERS = ['build_hours', 'maintenance_hours', 'hours_saved', 'revenue', 'savings'];
const NULLABLE = [...NUMBERS, 'department_id', 'start_date', 'target_date'];

export function ProjectForm({ project, departments, onClose, onSaved }) {
  const start = Object.fromEntries(Object.keys(BLANK).map((k) => [k, (project ?? BLANK)[k] ?? '']));
  const [form, setForm] = useState(start);
  const [newDepartment, setNewDepartment] = useState('');
  const { busy, error, run } = useAction();
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const changeStage = (e) => setForm({ ...form, stage: e.target.value, health: healthForStage(e.target.value, form.health) });
  const numberProps = { type: 'number', min: 0, step: 'any', inputMode: 'decimal' };

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const values = { ...form };
      if (form.department_id === 'new') {
        values.department_id = (await api('/departments', { method: 'POST', body: { name: newDepartment } })).id;
      }
      const body = {};
      for (const [k, v] of Object.entries(values)) {
        // Only send what changed, so two people editing different fields do not undo each other.
        // Health goes with a stage change, so what the form shows is what gets saved.
        if (project && v === start[k] && !(k === 'health' && form.stage !== start.stage)) continue;
        body[k] = v === '' && NULLABLE.includes(k) ? null : NUMBERS.includes(k) || k === 'department_id' ? Number(v) : v;
      }
      const saved = await api(project ? `/projects/${project.id}` : '/projects', { method: project ? 'PATCH' : 'POST', body });
      await onSaved(project?.id ?? saved.id);
    });
  };

  return (
    <Dialog title={project ? 'Edit project' : 'New project'} onClose={onClose}>
      <form onSubmit={submit} className="grid-form">
        <Field label="Project name" className="wide">{(p) => <input {...p} {...bind('name')} required maxLength={160} autoFocus />}</Field>
        <Field label="What does it do?" className="wide">{(p) => <textarea {...p} {...bind('summary')} rows={3} maxLength={4000} />}</Field>
        <Field label="Benefits" hint="Why is it worth doing? Who is better off, and how?" className="wide">{(p) => <textarea {...p} {...bind('benefits')} rows={2} maxLength={2000} />}</Field>
        <Field label="Stage">{(p) => <select {...p} value={form.stage} onChange={changeStage}><Options of={STAGES} /></select>}</Field>
        <Field label="Health">{(p) => <select {...p} {...bind('health')}><Options of={HEALTH} /></select>}</Field>
        <Field label="Department">
          {(p) => (
            <select {...p} {...bind('department_id')}>
              <option value="">None</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="new">Add a department…</option>
            </select>
          )}
        </Field>
        {form.department_id === 'new' && (
          <Field label="New department name">{(p) => <input {...p} value={newDepartment} onChange={(e) => setNewDepartment(e.target.value)} required maxLength={120} />}</Field>
        )}
        <Field label="Priority" hint="Orders projects that have no dollar value.">{(p) => <select {...p} {...bind('priority')}><Options of={PRIORITY} /></select>}</Field>
        <Field label="Owner">{(p) => <input {...p} {...bind('owner')} maxLength={120} />}</Field>
        <Field label="Start date">{(p) => <input {...p} {...bind('start_date')} type="date" />}</Field>
        <Field label="Target date">{(p) => <input {...p} {...bind('target_date')} type="date" />}</Field>
        <Field label="Build and install (hours)" hint="Leave blank if not estimated yet.">{(p) => <input {...p} {...bind('build_hours')} {...numberProps} />}</Field>
        <Field label="Maintenance (hours)">{(p) => <input {...p} {...bind('maintenance_hours')} {...numberProps} />}</Field>
        <Field label="Maintenance is per">{(p) => <select {...p} {...bind('maintenance_period')}><Options of={{ year: 'Year', month: 'Month' }} /></select>}</Field>
        <Field label="Time it saves (hours a year)" hint="Your best estimate for the people using it.">{(p) => <input {...p} {...bind('hours_saved')} {...numberProps} />}</Field>
        <Field label="Money it brings in ($ a year)" hint="Leave blank if none, or not known yet.">{(p) => <input {...p} {...bind('revenue')} {...numberProps} />}</Field>
        <Field label="Money it saves ($ a year)" hint="Leave blank if none, or not known yet.">{(p) => <input {...p} {...bind('savings')} {...numberProps} />}</Field>
        <Field label="Complexity" hint="Harder projects rank a little lower.">{(p) => <select {...p} {...bind('complexity')}><Options of={COMPLEXITY} /></select>}</Field>
        <Field label="Quick win" hint={`By build hours, anything under ${QUICK_WIN_HOURS} is a quick win.`}>{(p) => <select {...p} {...bind('quick_win')}><Options of={QUICK_WIN} /></select>}</Field>
        <Field label="Link" hint="Live app, repository or document." className="wide">{(p) => <input {...p} {...bind('link')} type="url" placeholder="https://" />}</Field>
        <div className="wide form-end">
          <ErrorNote>{error}</ErrorNote>
          <button className="primary" disabled={busy}>{project ? 'Save changes' : 'Create project'}</button>
        </div>
      </form>
    </Dialog>
  );
}
