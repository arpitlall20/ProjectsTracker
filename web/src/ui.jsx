import { useEffect, useId, useRef, useState } from 'react';
import { HEALTH, STAGES } from './lib.js';

const HEALTH_SHAPE = {
  not_started: <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />,
  on_track: <circle cx="6" cy="6" r="5" />,
  at_risk: <path d="M6 .8 11.6 11H.4z" />,
  off_track: <path d="M3.6.5h4.8l3.1 3.1v4.8l-3.1 3.1H3.6L.5 8.4V3.6z" />,
};

export const Health = ({ value }) => (
  <span className={`health ${value}`}>
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">{HEALTH_SHAPE[value]}</svg>
    {HEALTH[value]}
  </span>
);

export const Stage = ({ value }) => <span className={`stage ${value}`}>{STAGES[value]}</span>;

export function Field({ label, hint, children, className = '' }) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}

export const Options = ({ of }) =>
  Object.entries(of).map(([value, label]) => <option key={value} value={value}>{label}</option>);

/** A read-only address with a button to copy it. */
export function CopyLink({ label, hint, url }) {
  const [copied, setCopied] = useState('');
  return (
    <div className="link-box">
      <Field label={label} hint={hint}>{(p) => <input {...p} readOnly value={url} onFocus={(e) => e.target.select()} />}</Field>
      <button onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(url), () => {})}>{copied === url ? 'Copied' : 'Copy link'}</button>
    </div>
  );
}

export const ErrorNote = ({ children }) => (children ? <p className="error" role="alert">{children}</p> : null);

export function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" className="quiet" onClick={onClose}>Close</button>
      </header>
      {children}
    </dialog>
  );
}

/** Runs an async action while tracking its busy and error state. Resolves true on success. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}
