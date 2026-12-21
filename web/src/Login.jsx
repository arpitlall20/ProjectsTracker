import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from './api.js';
import { ErrorNote, Field, useAction } from './ui.jsx';

const Gate = ({ brand, children }) => (
  <div className="gate"><div className="gate-brand">{brand}</div><main>{children}</main></div>
);

export function Login({ brand, onDone }) {
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => { await api('/login', { method: 'POST', body }); await onDone(); });
  };
  return (
    <Gate brand={brand}>
      <h1>Sign in</h1>
      <form onSubmit={submit}>
        <Field label="Email">{(p) => <input {...p} name="email" type="email" autoComplete="username" required autoFocus />}</Field>
        <Field label="Password">{(p) => <input {...p} name="password" type="password" autoComplete="current-password" required />}</Field>
        <ErrorNote>{error}</ErrorNote>
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="hint">Forgot your password? Ask an admin for a new sign-in link.</p>
    </Gate>
  );
}

export function AcceptInvite({ brand, onDone }) {
  const { token } = useParams();
  const navigate = useNavigate();
  const [person, setPerson] = useState(null);
  const [problem, setProblem] = useState('');
  const { busy, error, run } = useAction();

  useEffect(() => { api(`/invites/${token}`).then(setPerson, (err) => setProblem(err.message)); }, [token]);

  const submit = (e) => {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get('password');
    run(async () => {
      await api(`/invites/${token}`, { method: 'POST', body: { password } });
      await onDone();
      navigate('/', { replace: true });
    });
  };
  return (
    <Gate brand={brand}>
      <h1>Choose a password</h1>
      <ErrorNote>{problem}</ErrorNote>
      {person && (
        <form onSubmit={submit}>
          <p>Hello {person.name}. You will sign in with {person.email}.</p>
          <input type="hidden" autoComplete="username" value={person.email} readOnly />
          <Field label="New password" hint="At least 12 characters.">
            {(p) => <input {...p} name="password" type="password" minLength={12} autoComplete="new-password" required autoFocus />}
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <button className="primary" disabled={busy}>Save and sign in</button>
        </form>
      )}
    </Gate>
  );
}
