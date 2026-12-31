import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatMinutes, initials } from '../lib/format';
import { IconPlus } from '../components/Icons';

export interface ProjectItem {
  id: number;
  name: string;
  code: string;
  clientId: number;
  clientName: string;
  budgetHours: number;
  usedMinutes: number;
  status: 'active' | 'archived';
  people: { id: number; name: string }[];
  mine: boolean;
}

interface ClientOption {
  id: number;
  name: string;
  archived: boolean;
}

interface TeamPerson {
  id: number;
  name: string;
  role: string;
}

export interface ProjectFormProps {
  initial?: ProjectItem | null;
  clients: ClientOption[];
  people: TeamPerson[];
  onSaved: () => Promise<void> | void;
  onCancel: () => void;
}

export function ProjectForm({ initial, clients, people, onSaved, onCancel }: ProjectFormProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [clientId, setClientId] = useState(initial ? String(initial.clientId) : String(clients.find((c) => !c.archived)?.id ?? ''));
  const [code, setCode] = useState(initial?.code ?? '');
  const [budgetHours, setBudgetHours] = useState(initial ? String(initial.budgetHours) : '40');
  const [memberIds, setMemberIds] = useState<number[]>(initial?.people.map((p) => p.id) ?? []);
  const [status, setStatus] = useState<'active' | 'archived'>(initial?.status ?? 'active');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function toggleMember(id: number) {
    setMemberIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const budget = Number(budgetHours);
    if (!Number.isInteger(budget) || budget < 0) {
      setError('Enter the budget in whole hours, for example 40.');
      return;
    }
    if (!clientId) {
      setError('Choose a client for this project.');
      return;
    }
    setBusy(true);
    try {
      const body = { name, clientId: Number(clientId), code, budgetHours: budget, memberIds, ...(initial ? { status } : {}) };
      if (initial) {
        await api.patch(`/projects/${initial.id}`, body);
      } else {
        await api.post('/projects', body);
      }
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card">
      <h2>{initial ? 'Edit project' : 'New project'}</h2>
      <div className="form-grid">
        <div className="field" style={{ gridColumn: 'span 2' }}>
          <label htmlFor="pf-name">Project name</label>
          <input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Brand refresh and packaging" required maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor="pf-client">Client</label>
          <select id="pf-client" value={clientId} onChange={(e) => setClientId(e.target.value)} required>
            <option value="">Choose a client…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.archived ? ' (archived)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pf-code">Code</label>
          <input id="pf-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="AF-01" maxLength={20} />
        </div>
        <div className="field">
          <label htmlFor="pf-budget">Budget (hours)</label>
          <input id="pf-budget" type="number" min={0} step={1} value={budgetHours} onChange={(e) => setBudgetHours(e.target.value)} required />
        </div>
        {initial && (
          <div className="field">
            <label htmlFor="pf-status">Status</label>
            <select id="pf-status" value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'archived')}>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        )}
      </div>
      <div className="field mt-16">
        <span className="label">People on this project</span>
        <div className="check-list">
          {people.map((p) => (
            <label key={p.id} className="check">
              <input type="checkbox" checked={memberIds.includes(p.id)} onChange={() => toggleMember(p.id)} />
              {p.name}
            </label>
          ))}
        </div>
      </div>
      {error && (
        <div className="error-box mt-16" role="alert">
          {error}
        </div>
      )}
      <div className="row mt-16">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {initial ? 'Save changes' : 'Create project'}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function BudgetHealthStrip({ visible }: { visible: ProjectItem[] }) {
  const health = useMemo(() => {
    const budgeted = visible.filter((p) => p.budgetHours > 0);
    const usedMinutes = visible.reduce((s, p) => s + p.usedMinutes, 0);
    const budgetMinutes = budgeted.reduce((s, p) => s + p.budgetHours * 60, 0);
    const overCount = budgeted.filter((p) => p.usedMinutes > p.budgetHours * 60).length;
    const closest = [...budgeted].sort(
      (a, b) => a.usedMinutes / (a.budgetHours * 60) - b.usedMinutes / (b.budgetHours * 60),
    )[0];
    return { usedMinutes, budgetMinutes, overCount, closest };
  }, [visible]);

  return (
    <section className="card" aria-label="Budget health">
      <div className="stat-strip">
        <div className="stat">
          <div className="stat-label">Projects shown</div>
          <div className="stat-value">{visible.length}</div>
          <div className="stat-sub">{health.overCount} over budget</div>
        </div>
        <div className="stat">
          <div className="stat-label">Time used</div>
          <div className="stat-value">{formatMinutes(health.usedMinutes)}</div>
          <div className="stat-sub">of {formatMinutes(health.budgetMinutes)} budgeted</div>
        </div>
        {health.closest && (
          <div className="stat">
            <div className="stat-label">Closest to budget</div>
            <div className="stat-value health-name">{health.closest.name}</div>
            <div className="stat-sub">
              {Math.round((health.closest.usedMinutes / (health.closest.budgetHours * 60)) * 100)}% used
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function Projects() {
  const { user } = useAuth();
  const isOwner = user?.role === 'owner';
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [scope, setScope] = useState<'studio' | 'own'>('own');
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [people, setPeople] = useState<TeamPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [clientFilter, setClientFilter] = useState('');
  const [budgetFilter, setBudgetFilter] = useState<'all' | 'over' | 'within'>('all');

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ projects: ProjectItem[]; scope: 'studio' | 'own' }>('/projects');
      setProjects(res.projects);
      setScope(res.scope);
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

  useEffect(() => {
    if (!isOwner) return;
    Promise.all([
      api.get<{ clients: ClientOption[] }>('/clients').then((r) => setClients(r.clients)).catch(() => undefined),
      api.get<{ people: TeamPerson[] }>('/team').then((r) => setPeople(r.people)).catch(() => undefined),
    ]);
  }, [isOwner]);

  const clientOptions = useMemo(() => {
    const seen = new Map<number, string>();
    for (const p of projects) if (!seen.has(p.clientId)) seen.set(p.clientId, p.clientName);
    return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [projects]);

  const visible = projects.filter((p) => {
    if (!showArchived && p.status === 'archived') return false;
    if (clientFilter && String(p.clientId) !== clientFilter) return false;
    if (budgetFilter === 'over' && !(p.budgetHours > 0 && p.usedMinutes > p.budgetHours * 60)) return false;
    if (budgetFilter === 'within' && !(p.budgetHours > 0 && p.usedMinutes <= p.budgetHours * 60)) return false;
    return true;
  });
  const archivedCount = projects.filter((p) => p.status === 'archived').length;

  const health = useMemo(() => {
    const budgeted = visible.filter((p) => p.budgetHours > 0);
    const usedMinutes = visible.reduce((s, p) => s + p.usedMinutes, 0);
    const budgetMinutes = budgeted.reduce((s, p) => s + p.budgetHours * 60, 0);
    const overCount = budgeted.filter((p) => p.usedMinutes > p.budgetHours * 60).length;
    const closest = [...budgeted].sort(
      (a, b) => a.usedMinutes / (a.budgetHours * 60) - b.usedMinutes / (b.budgetHours * 60),
    )[0];
    return { usedMinutes, budgetMinutes, overCount, closest };
  }, [visible]);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">Projects</div>
          <h1>Projects</h1>
          <p className="sub">
            {scope === 'studio'
              ? 'Budgets in hours against everyone’s tracked time.'
              : 'Budgets in hours against your own tracked time.'}
          </p>
        </div>
        <div className="head-actions">
          {archivedCount > 0 && (
            <label className="check">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Show archived ({archivedCount})
            </label>
          )}
          {isOwner && (
            <button type="button" className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
              <IconPlus size={16} /> New project
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {!loading && projects.length > 0 && (
        <>
          <div className="filter-bar">
            <div className="field">
              <label htmlFor="pf-filter-client">Client</label>
              <select id="pf-filter-client" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
                <option value="">All clients</option>
                {clientOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pf-filter-budget">Budget</label>
              <select
                id="pf-filter-budget"
                value={budgetFilter}
                onChange={(e) => setBudgetFilter(e.target.value as 'all' | 'over' | 'within')}
              >
                <option value="all">All budgets</option>
                <option value="over">Over budget</option>
                <option value="within">Within budget</option>
              </select>
            </div>
          </div>

          <BudgetHealthStrip visible={visible} />
        </>
      )}

      {isOwner && showForm && (
        <ProjectForm
          clients={clients}
          people={people}
          onSaved={async () => {
            setShowForm(false);
            await load();
          }}
          onCancel={() => setShowForm(false)}
        />
      )}

      {loading ? (
        <p className="muted">Loading projects…</p>
      ) : visible.length === 0 ? (
        <div className="card">
          <p className="muted">
            {projects.length === 0
              ? `No projects yet.${isOwner ? ' Use “New project” to add the first one.' : ' Ask the studio owner to add you to a project.'}`
              : 'No projects match these filters.'}
          </p>
        </div>
      ) : (
        <div className="project-list">
          {visible.map((p) => {
            const usedHours = p.usedMinutes / 60;
            const pct = p.budgetHours > 0 ? Math.min(100, (usedHours / p.budgetHours) * 100) : 100;
            const over = p.budgetHours > 0 && usedHours > p.budgetHours;
            const ratio = p.budgetHours > 0 ? usedHours / p.budgetHours : 0;
            const barClass = over ? 'progress over' : ratio > 0.8 ? 'progress warm' : 'progress';
            return (
              <article key={p.id} className={`project-card${p.status === 'archived' ? ' archived' : ''}`}>
                <div className="top">
                  <div>
                    <h3>
                      <Link to={`/projects/${p.id}`}>{p.name}</Link>
                    </h3>
                    <div className="small muted">
                      {p.clientName}
                      {p.code ? ` · ${p.code}` : ''}
                    </div>
                  </div>
                  {p.status === 'archived' && <span className="badge">Archived</span>}
                </div>
                <div>
                  <div className="meta-row">
                    <span>
                      {p.budgetHours > 0
                        ? `${formatMinutes(p.usedMinutes)} ${scope === 'studio' ? 'used' : 'by you'} of ${p.budgetHours}h`
                        : `${formatMinutes(p.usedMinutes)} ${scope === 'studio' ? 'used' : 'by you'}`}
                    </span>
                    <span>{p.budgetHours > 0 ? `${Math.round(ratio * 100)}%` : ''}</span>
                  </div>
                  <div className={barClass} style={{ marginTop: 6 }} aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  {over && (
                    <div className="small" style={{ color: 'var(--danger)', marginTop: 4 }}>
                      Over budget by {formatMinutes(p.usedMinutes - p.budgetHours * 3600)}
                    </div>
                  )}
                </div>
                <div className="meta-row" style={{ alignItems: 'center' }}>
                  <div className="avatars">
                    {p.people.map((person) => (
                      <span key={person.id} className="avatar" title={person.name}>
                        {initials(person.name)}
                      </span>
                    ))}
                    {p.people.length === 0 && <span className="small muted">No one assigned yet</span>}
                  </div>
                  <Link to={`/projects/${p.id}`} className="small strong">
                    Open →
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
