import { useState } from 'react';
import { api } from './api.js';
import { parseRows } from './importSheet.js';
import { STAGES, fmt, plural } from './lib.js';
import { Dialog, ErrorNote, Field, Options, useAction } from './ui.jsx';

export function ImportDialog({ existing, onClose, onDone }) {
  const [rows, setRows] = useState(null);
  const [period, setPeriod] = useState('year');
  const [result, setResult] = useState(null);
  const { busy, error, run } = useAction();
  const taken = new Set(existing.map((p) => p.name.toLowerCase()));
  const fresh = rows?.filter((r) => !taken.has(r.name.toLowerCase())) ?? [];

  const pick = (e) => {
    const file = e.target.files[0];
    setRows(null);
    if (!file) return;
    run(async () => {
      const { readSheet } = await import('read-excel-file/universal-single-thread');
      const sheet = await readSheet(file).catch(() => { throw new Error('That file could not be read. Save it as .xlsx and try again.'); });
      setRows(parseRows(sheet));
    });
  };
  const save = () => run(async () => {
    setResult(await api('/import', { method: 'POST', body: { rows: fresh.map((r) => ({ ...r, maintenance_period: period })) } }));
    await onDone();
  });

  if (result) {
    return (
      <Dialog title="Import finished" onClose={onClose}>
        <p>Added {plural(result.added, 'project')}.</p>
        {result.skipped.length > 0 && <p>Skipped because the name is already used: {result.skipped.join(', ')}.</p>}
        <div className="form-end"><button className="primary" onClick={onClose}>Done</button></div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Import from Excel" onClose={onClose}>
      <Field label="Spreadsheet (.xlsx)" hint="Uses the first sheet. It needs a Projects column, and can have What it does, Timing, Dept, Owner, Build & install, Maintenance, Benefits, Revenue, Cost savings and Complexity.">
        {(p) => <input {...p} type="file" accept=".xlsx" onChange={pick} />}
      </Field>
      <ErrorNote>{error}</ErrorNote>
      {rows && (
        <>
          <Field label="Maintenance hours in this sheet are per">
            {(p) => <select {...p} value={period} onChange={(e) => setPeriod(e.target.value)}><Options of={{ year: 'Year', month: 'Month' }} /></select>}
          </Field>
          <div className="scroll"><table>
            <thead><tr><th>Project</th><th>Stage</th><th>Department</th><th className="num">Build</th><th className="num">Maintenance</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={fresh.includes(r) ? '' : 'muted'}>
                  <td>{r.name}{!fresh.includes(r) && ' (already added)'}</td><td>{STAGES[r.stage]}</td><td>{r.department}</td>
                  <td className="num">{r.build_hours == null ? 'Blank' : fmt(r.build_hours)}</td>
                  <td className="num">{r.maintenance_hours == null ? 'Blank' : fmt(r.maintenance_hours)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <div className="form-end">
            <button className="primary" disabled={busy || !fresh.length} onClick={save}>
              {fresh.length ? `Import ${plural(fresh.length, 'project')}` : 'Nothing new to import'}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
