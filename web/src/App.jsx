import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api.js';
import { APP_NAME, ORG_NAME } from './brand.js';
import { Issues } from './Issues.jsx';
import { AcceptInvite, Login } from './Login.jsx';
import { Overview } from './Overview.jsx';
import { Project } from './Project.jsx';
import { Projects } from './Projects.jsx';
import { PublicRequest, RequestForm } from './RequestForm.jsx';
import { Settings } from './Settings.jsx';
import { ErrorNote } from './ui.jsx';

const Brand = () => (
  <span className="brand"><img src="/icon.svg" alt="" width="28" height="28" /><span>{ORG_NAME} <b>{APP_NAME}</b></span></span>
);

function Workspace({ user, onSignOut }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const { pathname } = useLocation();

  const reload = useCallback(async () => {
    try {
      setData(await api('/workspace'));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);
  // Reload on navigation so people working at the same time see each other's changes.
  useEffect(() => { reload(); }, [reload, pathname]);

  const props = { ...data, user, reload, canEdit: user.role !== 'viewer', isAdmin: user.role === 'admin' };
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <Link to="/" className="home"><Brand /></Link>
        <nav aria-label="Main">
          <NavLink to="/" end>Overview</NavLink>
          <NavLink to="/projects">Projects</NavLink>
          <NavLink to="/issues">Issues</NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
        <div className="who"><span>{user.name}</span><button className="on-dark" onClick={onSignOut}>Sign out</button></div>
      </header>
      <main id="main" tabIndex={-1}>
        <ErrorNote>{error}</ErrorNote>
        {error && !data && <button onClick={reload}>Try again</button>}
        {!data && !error && <p className="loading">Loading projects…</p>}
        {data && (
          <Routes>
            <Route path="/" element={<Overview {...props} />} />
            <Route path="/projects" element={<Projects {...props} />} />
            <Route path="/projects/:id" element={<Project {...props} />} />
            <Route path="/request" element={<RequestForm {...props} />} />
            <Route path="/issues" element={<Issues {...props} />} />
            <Route path="/settings" element={<Settings {...props} />} />
            <Route path="*" element={<><h1>Page not found</h1><p><Link to="/">Go to the overview</Link></p></>} />
          </Routes>
        )}
      </main>
    </>
  );
}

export function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setUser((await api('/me')).user);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    document.title = `${ORG_NAME} ${APP_NAME}`;
    load();
    const signedOut = () => setUser(null);
    window.addEventListener('signed-out', signedOut);
    return () => window.removeEventListener('signed-out', signedOut);
  }, [load]);

  const signOut = async () => {
    await api('/logout', { method: 'POST' }).then(() => setUser(null), (err) => window.alert(err.message));
  };

  if (error) return <div className="gate"><ErrorNote>{error}</ErrorNote><button onClick={load}>Try again</button></div>;
  if (user === undefined) return <p className="gate loading">Loading…</p>;
  return (
    <Routes>
      <Route path="/invite/:token" element={<AcceptInvite brand={<Brand />} onDone={load} />} />
      {!user && <Route path="/request" element={<PublicRequest brand={<Brand />} />} />}
      <Route path="*" element={user ? <Workspace user={user} onSignOut={signOut} /> : <Login brand={<Brand />} onDone={load} />} />
    </Routes>
  );
}
