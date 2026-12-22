import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api.js';
import { fmtDate, isNewRequest } from './lib.js';
import { ErrorNote, Field, Stage, useAction } from './ui.jsx';

const IdeaFields = () => (
  <>
    <Field label="Name of your idea" hint="A few words, such as “Room booking form”." className="wide">{(p) => <input {...p} name="name" required maxLength={150} />}</Field>
    <Field label="What problem would it solve, and for whom?" hint="How is it done today, and what would be better? Do not include passwords or private information." className="wide">{(p) => <textarea {...p} name="summary" rows={6} required maxLength={3500} />}</Field>
  </>
);

const HoursField = () => (
  <Field label="Time it could save (hours a year)" hint="Optional. A rough guess is fine.">{(p) => <input {...p} name="hours_saved" type="number" min={0} max={1000000} step="any" inputMode="decimal" />}</Field>
);

const Submit = ({ busy, error }) => (
  <div className="wide form-end">
    <ErrorNote>{error}</ErrorNote>
    <button className="primary" disabled={busy}>Send request</button>
  </div>
);

const read = (form) => {
  const values = Object.fromEntries(new FormData(form));
  return { ...values, hours_saved: values.hours_saved === '' ? null : Number(values.hours_saved) };
};

/** What /request shows to someone who is not signed in. It must not reveal anything from the tracker. */
export function PublicRequest({ brand }) {
  const [open, setOpen] = useState(null);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => { api('/requests/public').then((r) => setOpen(r.open), (err) => setProblem(err.message)); }, []);

  const submit = (e) => {
    e.preventDefault();
    const body = read(e.currentTarget);
    run(async () => { await api('/requests/public', { method: 'POST', body }); setSent(true); });
  };
  return (
    <div className="gate request">
      <div className="gate-brand">{brand}</div>
      <main>
        <h1>Request a project</h1>
        <ErrorNote>{problem}</ErrorNote>
        {open === false && <p>This form is closed at the moment. If you have an account, sign in to send a request.</p>}
        {open && sent && (
          <div className="notice" role="status">
            <p><b>Your request has been sent.</b> Thank you. It will be reviewed.</p>
            <button onClick={() => setSent(false)}>Send another request</button>
          </div>
        )}
        {open && !sent && (
          <>
            <p>Have an idea for something that would help your department? Describe it here and it will be reviewed.</p>
            <form onSubmit={submit} className="grid-form">
              <Field label="Your name">{(p) => <input {...p} name="requester_name" autoComplete="name" required maxLength={120} />}</Field>
              <Field label="Your email" hint="So we can contact you about your request.">{(p) => <input {...p} name="requester_email" type="email" autoComplete="email" required maxLength={254} />}</Field>
              <IdeaFields />
              <Field label="Department">{(p) => <input {...p} name="department" required maxLength={120} />}</Field>
              <HoursField />
              {/* People never see this box. Bots that fill in every box do, and are turned away. */}
              <div className="trap" aria-hidden="true"><label>Leave this empty<input name="leave_empty" tabIndex={-1} autoComplete="off" /></label></div>
              <Submit busy={busy} error={error} />
            </form>
          </>
        )}
        <p className="hint">Have an account? <Link to="/">Sign in</Link></p>
      </main>
    </div>
  );
}

/** A page rather than a dialog, so its address can be shared. */
export function RequestForm({ projects, departments, user, reload }) {
  const [sent, setSent] = useState(null);
  const { busy, error, run } = useAction();
  const mine = projects.filter((p) => p.requested_by === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at));

  const submit = (e) => {
    e.preventDefault();
    const { department_id, ...rest } = read(e.currentTarget);
    run(async () => {
      const body = { ...rest, department_id: department_id === 'none' ? null : Number(department_id) };
      const { id } = await api('/requests', { method: 'POST', body });
      setSent({ id, name: rest.name });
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
            <IdeaFields />
            <Field label="Department" hint="If yours is not listed, name it in the box above.">
              {(p) => (
                <select {...p} name="department_id" defaultValue="" required>
                  <option value="" disabled>Choose a department</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  <option value="none">Not listed</option>
                </select>
              )}
            </Field>
            <HoursField />
            <Submit busy={busy} error={error} />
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
