import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorText } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatMinutes, formatMoney, initials, parseMoney } from '../lib/format';
import { IconPlus } from '../components/Icons';

interface Person {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'member';
  hourlyRateCents: number;
  running: boolean;
}

interface WorkloadPerson {
  id: number;
  name: string;
  minutes: number;
  amountCents: number;
  sharePct: number;
}

interface WorkloadProject {
  id: number;
  name: string;
  clientName: string;
  minutes: number;
  amountCents: number;
  sharePct: number;
  clientSharePct: number;
  people: WorkloadPerson[];
}

interface WorkloadReport {
  projects: WorkloadProject[];
  totalMinutes: number;
  totalCents: number;
}

function PersonRow({ person, currency, onSaved }: { person: Person; currency: string; onSaved: () => Promise<void> }) {
  const [role, setRole] = useState<'owner' | 'member'>(person.role);
  const [rate, setRate] = useState((person.hourlyRateCents / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty = role !== person.role || parseMoney(rate) !== person.hourlyRateCents;

  async function save() {
    setError(null);
    setSaved(false);
    const cents = parseMoney(rate);
    if (cents === null) {
      setError('Enter an hourly rate such as 65 or 65.50.');
      return;
    }
    setBusy(true);
    try {
      await api.patch(`/team/${person.id}`, { role, hourlyRateCents: cents });
      setSaved(true);
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="team-row">
      <div className="person-line">
        <span className={`avatar${person.running ? ' sage' : ''}`}>{initials(person.name)}</span>
        <div style={{ minWidth: 0 }}>
          <div className="who-name">{person.name}</div>
          <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {person.email}
            {person.running ? ' · timer running' : ''}
          </div>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`role-${person.id}`}>Role</label>
        <select id={`role-${person.id}`} value={role} onChange={(e) => setRole(e.target.value as 'owner' | 'member')}>
          <option value="owner">Owner</option>
          <option value="member">Member</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor={`rate-${person.id}`}>Hourly rate ({currency})</label>
        <input id={`rate-${person.id}`} value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
        <button type="button" className="btn btn-small" onClick={save} disabled={busy || !dirty}>
          {busy ? 'Saving…' : saved && !dirty ? 'Saved' : 'Save'}
        </button>
        {error && (
          <span className="small" role="alert" style={{ color: 'var(--danger)', maxWidth: 200, textAlign: 'right' }}>
            {error}
          </span>
        )}
      </div>
    </div>
  );
}

export function Team() {
  const { studio } = useAuth();
  const [people, setPeople] = useState<Person[]>([]);
  const [report, setReport] = useState<WorkloadReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'owner' | 'member'>('member');
  const [rate, setRate] = useState('60');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formOk, setFormOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currency = studio?.currency ?? 'GBP';

  const load = useCallback(async () => {
    try {
      const [teamRes, reportRes] = await Promise.all([
        api.get<{ people: Person[] }>('/team'),
        api.get<WorkloadReport>('/reports/workload'),
      ]);
      setPeople(teamRes.people);
      setReport(reportRes);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addPerson(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormOk(null);
    const cents = parseMoney(rate);
    if (cents === null) {
      setFormError('Enter an hourly rate such as 65 or 65.50.');
      return;
    }
    if (password.length < 8) {
      setFormError('Give them a password of at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/team', { name, email, role, hourlyRateCents: cents, password });
      setFormOk(`${name.trim()} can now sign in as ${email.trim().toLowerCase()}.`);
      setName('');
      setEmail('');
      setPassword('');
      setRate('60');
      setRole('member');
      await load();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">Team</div>
          <h1>Team</h1>
          <p className="sub">Owners see everyone’s hours and run the studio. Members see their own hours.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setAdding((v) => !v)}>
          <IconPlus size={16} /> Add person
        </button>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {adding && (
        <form onSubmit={addPerson} className="card">
          <h2>Add someone to the studio</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="tp-name">Full name</label>
              <input id="tp-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
            </div>
            <div className="field">
              <label htmlFor="tp-email">Email address</label>
              <input id="tp-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="name@quillmark.example" />
            </div>
            <div className="field">
              <label htmlFor="tp-role">Role</label>
              <select id="tp-role" value={role} onChange={(e) => setRole(e.target.value as 'owner' | 'member')}>
                <option value="member">Member</option>
                <option value="owner">Owner</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="tp-rate">Hourly rate ({currency})</label>
              <input id="tp-rate" value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" required />
            </div>
            <div className="field">
              <label htmlFor="tp-password">Starting password</label>
              <input id="tp-password" type="text" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} placeholder="At least 8 characters" />
            </div>
          </div>
          {formError && (
            <div className="error-box mt-16" role="alert">
              {formError}
            </div>
          )}
          {formOk && (
            <div className="ok-box mt-16" role="status">
              {formOk}
            </div>
          )}
          <div className="row mt-16">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Add person
            </button>
            <button type="button" className="btn" onClick={() => setAdding(false)}>
              Close
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="muted">Loading the team…</p>
      ) : (
        <div className="team-list">
          {people.map((p) => (
            <PersonRow key={p.id} person={p} currency={currency} onSaved={load} />
          ))}
        </div>
      )}

      {report && (
        <section className="card" aria-label="Workload by project">
          <h2>Workload by project</h2>
          <p className="small muted mb-12">
            {report.projects.length > 0 ? (
              <>
                All tracked time, grouped by project and person: <strong>{formatMinutes(report.totalMinutes)}</strong>{' '}
                across {report.projects.length} {report.projects.length === 1 ? 'project' : 'projects'}, worth{' '}
                <strong>{formatMoney(report.totalCents, currency)}</strong>.
              </>
            ) : (
              'No tracked time yet.'
            )}
          </p>
          {report.projects.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Client</th>
                    <th>People</th>
                    <th className="num">Time</th>
                    <th className="num">Of studio</th>
                    <th className="num">Of client</th>
                    <th className="num">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {report.projects.map((p) => (
                    <tr key={p.id}>
                      <td className="strong">{p.name}</td>
                      <td>{p.clientName}</td>
                      <td
                        className="small muted"
                        title={p.people.map((x) => `${x.name}: ${x.sharePct}% of this project's time`).join('\n')}
                      >
                        {p.people.map((x) => x.name).join(', ')}
                      </td>
                      <td className="num">{formatMinutes(p.minutes)}</td>
                      <td className="num">{p.sharePct}%</td>
                      <td className="num">{p.clientSharePct}%</td>
                      <td className="num">{formatMoney(p.amountCents, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <p className="small muted">
        Rates apply to new time from the moment you save them. Time already logged keeps the rate it was logged at, for
        example {formatMoney(6000, currency)}/h. The studio always needs at least one owner.
      </p>
    </div>
  );
}
