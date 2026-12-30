import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api, errorText } from '../lib/api';
import { useAuth, type Studio, type User } from '../context/AuthContext';
import { DeskIllustration, LogoMark } from '../components/Icons';

export function SignIn() {
  const { user, studio, signedIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user && studio) {
    return <Navigate to="/" replace />;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.post<{ user: User; studio: Studio }>('/auth/login', { email, password });
      signedIn(res.user, res.studio);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/sign-in' ? from : '/', { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="signin-wrap">
      <div className="signin-card">
        <div className="signin-brand">
          <LogoMark size={40} />
          <div>
            <div className="brand-name">Quillmark</div>
            <div className="brand-sub">Time and projects for design studios</div>
          </div>
        </div>
        <h2>Welcome back</h2>
        <p className="muted small">Sign in with your studio email address and password.</p>
        <form onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="signin-email">Email address</label>
            <input
              id="signin-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@studio.example"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="signin-password">Password</label>
            <input
              id="signin-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
      <div className="signin-art">
        <img src="/brand/quillmark-seal.svg" alt="" className="signin-seal" width={72} height={72} />
        <h1>Every hour, neatly accounted for.</h1>
        <p>Track time against projects, keep an eye on budgets, and send clean invoices at the end of the month.</p>
        <DeskIllustration />
      </div>
    </div>
  );
}
