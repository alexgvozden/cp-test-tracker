import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorText } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatClock, formatDate, formatMinutes, formatMoney, initials } from '../lib/format';
import { WeeklyChart, type ChartPoint } from '../components/Chart';
import { EmptySketch, IconArrowLeft, IconLock } from '../components/Icons';
import { ProjectForm, type ProjectItem } from './Projects';

interface DetailResponse {
  scope: 'studio' | 'own';
  project: {
    id: number;
    name: string;
    code: string;
    budgetHours: number;
    status: 'active' | 'archived';
    clientId: number;
    clientName: string;
    clientContact: string;
    clientEmail: string;
  };
  people: { id: number; name: string; role: string }[];
  usedMinutes: number;
  byPerson: { id: number; name: string; minutes: number }[] | null;
  chart: ChartPoint[];
}

interface EntryItem {
  id: number;
  userId: number;
  userName: string;
  date: string;
  startTime: string;
  endTime: string;
  minutes: number;
  note: string;
  rateCents: number;
  amountCents: number;
  invoiced: boolean;
  invoiceId: number | null;
}

interface EntriesResponse {
  items: EntryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const PAGE_SIZE = 25;

export function ProjectDetail() {
  const { id } = useParams();
  const { user, studio } = useAuth();
  const isOwner = user?.role === 'owner';
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [entries, setEntries] = useState<EntriesResponse | null>(null);
  const [page, setPage] = useState(1);
  const [personFilter, setPersonFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [clients, setClients] = useState<{ id: number; name: string; archived: boolean }[]>([]);
  const [team, setTeam] = useState<{ id: number; name: string; role: string }[]>([]);

  const loadDetail = useCallback(async () => {
    try {
      const d = await api.get<DetailResponse>(`/projects/${id}`);
      setDetail(d);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [id]);

  const loadEntries = useCallback(async () => {
    setEntriesLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (isOwner && personFilter) params.set('userId', personFilter);
      const res = await api.get<EntriesResponse>(`/projects/${id}/entries?${params.toString()}`);
      setEntries(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setEntriesLoading(false);
      setLoading(false);
    }
  }, [id, page, personFilter, isOwner]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  async function openEdit() {
    if (!detail) return;
    setEditing(true);
    if (clients.length === 0) {
      const [c, t] = await Promise.all([
        api.get<{ clients: { id: number; name: string; archived: boolean }[] }>('/clients').catch(() => ({ clients: [] })),
        api.get<{ people: { id: number; name: string; role: string }[] }>('/team').catch(() => ({ people: [] })),
      ]);
      setClients(c.clients);
      setTeam(t.people);
    }
  }

  if (loading && !detail) return <p className="muted">Loading project…</p>;
  if (!detail) {
    return (
      <div className="stack">
        <div className="error-box" role="alert">
          {error ?? 'That project could not be found.'}
        </div>
        <Link to="/projects" className="btn btn-small">
          <IconArrowLeft size={15} /> Back to projects
        </Link>
      </div>
    );
  }

  const p = detail.project;
  const usedHours = detail.usedMinutes / 60;
  const remainingMinutes = p.budgetHours * 60 - detail.usedMinutes;
  const over = p.budgetHours > 0 && remainingMinutes < 0;
  const ratio = p.budgetHours > 0 ? usedHours / p.budgetHours : 0;
  const barClass = over ? 'progress over' : ratio > 0.8 ? 'progress warm' : 'progress';
  const maxPerson = Math.max(1, ...(detail.byPerson ?? []).map((x) => x.minutes));

  const formInitial: ProjectItem = {
    id: p.id,
    name: p.name,
    code: p.code,
    clientId: p.clientId,
    clientName: p.clientName,
    budgetHours: p.budgetHours,
    usedMinutes: detail.usedMinutes,
    status: p.status,
    people: detail.people.map((x) => ({ id: x.id, name: x.name })),
    mine: true,
  };

  return (
    <div className="stack">
      <div>
        <Link to="/projects" className="small muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <IconArrowLeft size={14} /> All projects
        </Link>
      </div>

      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">
            {p.clientName}
            {p.clientContact ? ` · ${p.clientContact}` : ''}
          </div>
          <h1>{p.name}</h1>
          <p className="sub">
            {p.code ? `Code ${p.code} · ` : ''}
            {p.status === 'archived' ? 'Archived project' : 'Active project'}
            {!isOwner ? ' · showing your own hours' : ''}
          </p>
        </div>
        {isOwner && !editing && (
          <button type="button" className="btn" onClick={openEdit}>
            Edit project
          </button>
        )}
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {editing && (
        <ProjectForm
          initial={formInitial}
          clients={clients}
          people={team}
          onSaved={async () => {
            setEditing(false);
            await Promise.all([loadDetail(), loadEntries()]);
          }}
          onCancel={() => setEditing(false)}
        />
      )}

      <div className="stat-strip">
        <div className="stat">
          <div className="stat-label">Budget</div>
          <div className="stat-value">{p.budgetHours > 0 ? `${p.budgetHours}h` : 'None'}</div>
          <div className="stat-sub">{p.budgetHours > 0 ? 'in hours' : 'no budget set'}</div>
        </div>
        <div className="stat">
          <div className="stat-label">{detail.scope === 'studio' ? 'Used (everyone)' : 'Used by you'}</div>
          <div className="stat-value">{formatMinutes(detail.usedMinutes)}</div>
          <div className="stat-sub">{p.budgetHours > 0 ? `${Math.round(ratio * 100)}% of budget` : 'tracked so far'}</div>
        </div>
        <div className="stat">
          <div className="stat-label">{over ? 'Over budget' : 'Remaining'}</div>
          <div className="stat-value" style={{ color: over ? 'var(--danger)' : undefined }}>
            {p.budgetHours > 0 ? formatMinutes(Math.abs(remainingMinutes)) : '–'}
          </div>
          <div className="stat-sub">{p.budgetHours > 0 ? (over ? 'past the budget' : 'left to use') : 'set a budget to track this'}</div>
        </div>
        <div className="stat">
          <div className="stat-label">People</div>
          <div className="stat-value">{detail.people.length}</div>
          <div className="stat-sub">on this project</div>
        </div>
      </div>

      {p.budgetHours > 0 && (
        <div className="card" style={{ padding: '16px 22px' }}>
          <div className="meta-row" style={{ marginBottom: 6 }}>
            <span className="small strong">{over ? 'Over budget' : 'Budget used'}</span>
            <span className="small muted">
              {formatMinutes(detail.usedMinutes)} of {p.budgetHours}h
            </span>
          </div>
          <div className={barClass} style={{ height: 10 }}>
            <span style={{ width: `${Math.min(100, ratio * 100)}%` }} />
          </div>
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <h2>Hours by week</h2>
          <WeeklyChart data={detail.chart} title={detail.scope === 'studio' ? 'Everyone’s hours on this project' : 'Your hours on this project'} />
        </section>
        <section className="card">
          <h2>People</h2>
          <div className="avatars mb-12">
            {detail.people.map((person) => (
              <span key={person.id} className="person-line" style={{ marginRight: 12 }}>
                <span className="avatar">{initials(person.name)}</span>
                <span>{person.name}</span>
              </span>
            ))}
            {detail.people.length === 0 && <span className="muted small">No one is assigned to this project yet.</span>}
          </div>
          {detail.byPerson && (
            <>
              <hr className="hr" />
              <h3>Time by person</h3>
              <div className="bar-list">
                {detail.byPerson.map((row) => (
                  <div key={row.id} className="bar-list-row">
                    <span>{row.name}</span>
                    <div className="progress">
                      <span style={{ width: `${(row.minutes / maxPerson) * 100}%` }} />
                    </div>
                    <span className="small strong">{formatMinutes(row.minutes)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      <section className="card">
        <div className="page-head" style={{ marginBottom: 10 }}>
          <div>
            <h2>Entries</h2>
            <p className="small muted">
              {entries ? `${entries.total} ${entries.total === 1 ? 'entry' : 'entries'}` : ''}
              {detail.scope === 'own' ? ' · your time only' : ''}, newest first, a page at a time.
            </p>
          </div>
          {isOwner && (
            <div className="field" style={{ minWidth: 190 }}>
              <label htmlFor="person-filter">Show</label>
              <select
                id="person-filter"
                value={personFilter}
                onChange={(e) => {
                  setPersonFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Everyone</option>
                {[...detail.people]
                  .filter((x) => detail.byPerson?.some((bp) => bp.id === x.id) || x.role === 'owner')
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>

        {!entries || entries.items.length === 0 ? (
          <EmptySketch label={entriesLoading ? 'Loading entries…' : 'No time has been logged on this project yet.'} />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    {isOwner && <th>Person</th>}
                    <th>Time</th>
                    <th className="num">Duration</th>
                    <th>Note</th>
                    {isOwner && <th className="num">Amount</th>}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {entries.items.map((en) => (
                    <tr key={en.id} className={en.invoiced ? 'invoiced' : undefined}>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(en.date)}</td>
                      {isOwner && <td>{en.userName}</td>}
                      <td className="small" style={{ whiteSpace: 'nowrap' }}>
                        {en.startTime}–{en.endTime}
                      </td>
                      <td className="num">{formatMinutes(en.minutes)}</td>
                      <td className="note-cell" title={en.note}>
                        {en.note || <span className="muted">—</span>}
                      </td>
                      {isOwner && <td className="num">{formatMoney(en.amountCents, studio?.currency ?? 'GBP')}</td>}
                      <td>
                        {en.invoiced && (
                          <span className="badge badge-lock">
                            <IconLock size={12} /> Invoiced
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <span className="small muted">
                Page {entries.page} of {entries.totalPages} · {entries.total} entries
              </span>
              <div className="pager-btns">
                <button type="button" className="btn btn-small" disabled={page <= 1 || entriesLoading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={page >= entries.totalPages || entriesLoading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <p className="small muted">
        Showing {formatClock(detail.usedMinutes)} total. Entries on an invoice are locked and cannot be edited or deleted.
      </p>
    </div>
  );
}
