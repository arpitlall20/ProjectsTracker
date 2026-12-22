import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api.js';
import { fmtDate, isNewRequest } from './lib.js';
import { ErrorNote, Field, Stage, useAction } from './ui.jsx';

/** A page rather than a dialog, so its address can be shared with departments. */
export function RequestForm({ projects, departments, user, reload }) {
  const [sent, setSent] = useState(null);
  const { busy, error, run } = useAction();
  const mine = projects.filter((p) => p.requested_by === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at));

  const submit = (e) => {
    e.preventDefault();
    const { name, summary, department_id, hours_saved } = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => {
      const body = {
        name, summary,
        department_id: department_id === 'none' ? null : Number(department_id),
        hours_saved: hours_saved === '' ? null : Number(hours_saved),
      };
      const { id } = await api('/requests', { method: 'POST', body });
      setSent({ id, name });
      await reload();
    });
  };

  return (
    <div className="request">
      <div className="page-head"><h1>Request a project</h1></div>
      {sent ? (
        <div className="notice" role="status">
          <p><b>Your request has been sent.</b> <Link to={`/projects/${sent.id}`}>{sent.name}</Link> is now in the list as an idea, waiting for review. You can add comments on its page.</p>
          <button onClick={() => setSent(null)}>Send another request</button>
        </div>
      ) : (
        <>
          <p className="lede">Have an idea for something that would help your department? Describe it here and it will be reviewed.</p>
          <form onSubmit={submit} className="grid-form">
            <Field label="Name of your idea" hint="A few words, such as “Room booking form”." className="wide">{(p) => <input {...p} name="name" required maxLength={160} />}</Field>
            <Field label="What problem would it solve, and for whom?" hint="How is it done today, and what would be better? Do not include passwords or private information." className="wide">{(p) => <textarea {...p} name="summary" rows={6} required maxLength={4000} />}</Field>
            <Field label="Department" hint="If yours is not listed, name it in the box above.">
              {(p) => (
                <select {...p} name="department_id" defaultValue="" required>
                  <option value="" disabled>Choose a department</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  <option value="none">Not listed</option>
                </select>
              )}
            </Field>
            <Field label="Time it could save (hours a year)" hint="Optional. A rough guess is fine.">{(p) => <input {...p} name="hours_saved" type="number" min={0} max={1000000} step="any" inputMode="decimal" />}</Field>
            <div className="wide form-end">
              <ErrorNote>{error}</ErrorNote>
              <button className="primary" disabled={busy}>Send request</button>
            </div>
          </form>
        </>
      )}
      {mine.length > 0 && (
        <section>
          <h2>Your requests</h2>
          <ul className="rows">
            {mine.map((p) => (
              <li key={p.id}>
                <div><Link to={`/projects/${p.id}`}>{p.name}</Link><p className="quiet-text">Sent {fmtDate(p.created_at)}. {isNewRequest(p) ? 'Waiting for review.' : 'Reviewed.'}</p></div>
                <Stage value={p.stage} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
