import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, errorText } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { addDaysStr, formatClock, formatDayShort, formatMinutes, parseDuration } from '../lib/format';
import { IconChevronLeft, IconChevronRight, IconLock, IconPlus } from '../components/Icons';

interface WeekCellEntry {
  id: number;
  minutes: number;
  portion: number;
  note: string;
  invoiced: boolean;
  running: boolean;
  startTime: string;
  userId: number;
  userName: string;
}

interface WeekCell {
  minutes: number;
  entries: WeekCellEntry[];
}

interface WeekProject {
  id: number;
  name: string;
  clientName: string;
  budgetHours: number;
  cells: Record<string, WeekCell>;
  totalMinutes: number;
}

interface WeekPerson {
  id: number;
  name: string;
}

interface WeekData {
  weekStart: string;
  weekEnd: string;
  days: string[];
  today: string;
  targetUser: { id: number; name: string };
  projects: WeekProject[];
  otherProjects: { id: number; name: string; clientName: string }[];
  dayTotals: Record<string, number>;
  totalMinutes: number;
  people: WeekPerson[];
  canEdit: boolean;
}

interface OpenCell {
  projectId: number;
  date: string;
}

function PopEntryRow({
  entry,
  onChanged,
}: {
  entry: WeekCellEntry;
  onChanged: () => Promise<void>;
}) {
  const [minutes, setMinutes] = useState(formatClock(entry.minutes));
  const [note, setNote] = useState(entry.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMinutes(formatClock(entry.minutes));
    setNote(entry.note);
  }, [entry.minutes, entry.note]);

  async function save() {
    setError(null);
    const parsed = parseDuration(minutes);
    if (parsed === null) {
      setError('Enter a duration like 90 or 1:30.');
      return;
    }
    setBusy(true);
    try {
      await api.patch(`/entries/${entry.id}`, { minutes: parsed, note });
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm('Delete this entry? This cannot be undone.')) return;
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/entries/${entry.id}`);
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`pop-entry${entry.invoiced ? ' locked' : ''}`}>
      <div className="small muted">
        {entry.startTime}
        {entry.running ? ' · running' : ''}
        {entry.portion !== entry.minutes ? ` · ${formatMinutes(entry.portion)} this day` : ''}
      </div>
      {entry.invoiced ? (
        <>
          <div className="strong">{formatMinutes(entry.minutes)}</div>
          {entry.note && <div className="small">{entry.note}</div>}
          <div className="small muted mt-8">
            <IconLock size={12} /> On an invoice — locked
          </div>
        </>
      ) : entry.running ? (
        <>
          <div className="strong">{formatMinutes(entry.minutes)} so far</div>
          {entry.note && <div className="small">{entry.note}</div>}
          <div className="small muted mt-8">Stop this timer on the Today page.</div>
        </>
      ) : (
        <>
          <div className="row">
            <div className="field">
              <label htmlFor={`wk-min-${entry.id}`}>Time</label>
              <input
                id={`wk-min-${entry.id}`}
                className="input input-sm"
                style={{ width: 72 }}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void save();
                  }
                }}
              />
            </div>
            <div className="field grow">
              <label htmlFor={`wk-note-${entry.id}`}>Note</label>
              <input
                id={`wk-note-${entry.id}`}
                className="input input-sm"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={200}
              />
            </div>
          </div>
          {error && (
            <div className="error-box mt-8" role="alert">
              {error}
            </div>
          )}
          <div className="pop-actions">
            <button type="button" className="btn btn-small btn-primary" onClick={save} disabled={busy}>
              Save
            </button>
            <button type="button" className="btn btn-small btn-danger" onClick={remove} disabled={busy}>
              Delete
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function CellPopover({
  project,
  date,
  cell,
  canEdit,
  targetUserId,
  onChanged,
  onClose,
}: {
  project: { id: number; name: string; clientName: string };
  date: string;
  cell: WeekCell | undefined;
  canEdit: boolean;
  targetUserId: number;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = parseDuration(minutes);
    if (parsed === null) {
      setError('Enter a duration like 90 or 1:30.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/entries', {
        projectId: project.id,
        userId: targetUserId,
        date,
        startTime,
        minutes: parsed,
        note,
      });
      setMinutes('');
      setNote('');
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const entries = cell?.entries ?? [];

  return (
    <div className="cell-pop" role="dialog" aria-label="Edit time" onClick={(e) => e.stopPropagation()}>
      <h4>
        {project.name}
        <div className="small muted" style={{ fontWeight: 400 }}>
          {formatDayShort(date)} · {project.clientName}
        </div>
      </h4>
      {entries.length === 0 && <p className="small muted mb-12">No time on this day yet.</p>}
      {entries.map((en) => (
        <PopEntryRow key={en.id} entry={en} onChanged={onChanged} />
      ))}
      {canEdit && (
        <form onSubmit={add} className="pop-entry" style={{ marginBottom: 0 }}>
          <div className="label mb-12" style={{ marginBottom: 6 }}>
            Add time
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="pop-mins">Duration</label>
              <input
                id="pop-mins"
                className="input input-sm"
                style={{ width: 72 }}
                placeholder="1:30"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pop-start">Start</label>
              <input
                id="pop-start"
                className="input input-sm"
                style={{ width: 86 }}
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
          </div>
          <div className="field mt-8">
            <label htmlFor="pop-note">Note</label>
            <input
              id="pop-note"
              className="input input-sm"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional"
              maxLength={200}
            />
          </div>
          {error && (
            <div className="error-box mt-8" role="alert">
              {error}
            </div>
          )}
          <div className="pop-actions">
            <button type="submit" className="btn btn-small btn-primary" disabled={busy}>
              <IconPlus size={14} /> Add
            </button>
            <button type="button" className="btn btn-small" onClick={onClose}>
              Close
            </button>
          </div>
        </form>
      )}
      {!canEdit && (
        <button type="button" className="btn btn-small" onClick={onClose}>
          Close
        </button>
      )}
    </div>
  );
}

export function Week() {
  const { user } = useAuth();
  const isOwner = user?.role === 'owner';
  const [start, setStart] = useState<string | null>(null);
  const [userId, setUserId] = useState<number>(user?.id ?? 0);
  const [data, setData] = useState<WeekData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openCell, setOpenCell] = useState<OpenCell | null>(null);
  const [extraRows, setExtraRows] = useState<number[]>([]);
  const [addRowId, setAddRowId] = useState('');

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (start) params.set('start', start);
      if (isOwner && userId) params.set('userId', String(userId));
      const qs = params.toString();
      const d = await api.get<WeekData>(`/week${qs ? `?${qs}` : ''}`);
      setData(d);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [start, userId, isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  function goWeek(offset: number) {
    if (!data) return;
    setOpenCell(null);
    setStart(addDaysStr(data.weekStart, offset * 7));
  }

  function goToday() {
    setOpenCell(null);
    setStart(null);
  }

  function changePerson(id: number) {
    setOpenCell(null);
    setExtraRows([]);
    setUserId(id);
  }

  const rows = useMemo(() => {
    if (!data) return [];
    const list: { id: number; name: string; clientName: string; cells: Record<string, WeekCell>; totalMinutes: number }[] = [
      ...data.projects,
    ];
    for (const id of extraRows) {
      if (list.some((p) => p.id === id)) continue;
      const o = data.otherProjects.find((p) => p.id === id);
      if (o) list.push({ ...o, cells: {}, totalMinutes: 0 });
    }
    return list;
  }, [data, extraRows]);

  if (loading && !data) return <p className="muted">Loading the week…</p>;
  if (!data) {
    return (
      <div className="error-box" role="alert">
        {error ?? 'We could not load the week.'}
      </div>
    );
  }

  const first = data.days[0];
  const last = data.days[data.days.length - 1];
  const openProject:
    | { id: number; name: string; clientName: string; cells?: Record<string, WeekCell> }
    | undefined = openCell
    ? rows.find((p) => p.id === openCell.projectId) ?? data.otherProjects.find((p) => p.id === openCell.projectId)
    : undefined;
  const openCellData = openCell && openProject ? openProject.cells?.[openCell.date] : undefined;

  const availableOther = data.otherProjects.filter((p) => !rows.some((r) => r.id === p.id));

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">Week</div>
          <h1>
            {formatDayShort(first)} – {formatDayShort(last)}
          </h1>
          <p className="sub">
            {data.targetUser.id === user?.id ? 'Your time' : `${data.targetUser.name}'s time`} by project and day. Click
            any cell to edit it in place.
          </p>
        </div>
        {isOwner && data.people.length > 0 && (
          <div className="field" style={{ minWidth: 200 }}>
            <label htmlFor="week-person">Person</label>
            <select id="week-person" value={userId} onChange={(e) => changePerson(Number(e.target.value))}>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.id === user?.id ? ' (you)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <div className="week-toolbar">
          <div className="week-nav">
            <button type="button" className="icon-btn" onClick={() => goWeek(-1)} aria-label="Previous week">
              <IconChevronLeft size={18} />
            </button>
            <button type="button" className="icon-btn" onClick={() => goWeek(1)} aria-label="Next week">
              <IconChevronRight size={18} />
            </button>
            <button type="button" className="btn btn-small" onClick={goToday}>
              This week
            </button>
          </div>
          <div className="small muted">
            Week total: <strong>{formatMinutes(data.totalMinutes)}</strong>
          </div>
        </div>

        <div className="week-scroll">
          <table className="week-grid">
            <thead>
              <tr>
                <th className="proj-col">Project</th>
                {data.days.map((d) => (
                  <th key={d} className={`day-head${d === data.today ? ' today' : ''}`}>
                    <span className="dow">{formatDayShort(d).split(' ')[0]}</span>
                    <span className="dnum">{Number(d.slice(8, 10))}</span>
                  </th>
                ))}
                <th className="row-total">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="muted" style={{ padding: 24 }}>
                    No projects yet. Add a project on the Projects page to start filling in this grid.
                  </td>
                </tr>
              )}
              {rows.map((project) => (
                <tr key={project.id}>
                  <td className="proj-col">
                    <div className="proj-name">{project.name}</div>
                    <div className="proj-client">{project.clientName}</div>
                  </td>
                  {data.days.map((d) => {
                    const cell = project.cells[d];
                    const mins = cell?.minutes ?? 0;
                    const isOpen = openCell?.projectId === project.id && openCell?.date === d;
                    return (
                      <td key={d} className={d === data.today ? 'today' : undefined}>
                        <button
                          type="button"
                          className={`cell-btn${mins > 0 ? ' has-time' : ' empty'}`}
                          onClick={() => (isOpen ? setOpenCell(null) : setOpenCell({ projectId: project.id, date: d }))}
                          aria-expanded={isOpen}
                          aria-label={`${project.name}, ${formatDayShort(d)}: ${mins > 0 ? formatMinutes(mins) : 'no time'}`}
                        >
                          {mins > 0 ? formatClock(mins) : '·'}
                        </button>
                        {isOpen && openCell && (
                          <CellPopover
                            project={project}
                            date={d}
                            cell={cell}
                            canEdit={data.canEdit}
                            targetUserId={data.targetUser.id}
                            onChanged={load}
                            onClose={() => setOpenCell(null)}
                          />
                        )}
                      </td>
                    );
                  })}
                  <td className="row-total">{project.totalMinutes > 0 ? formatClock(project.totalMinutes) : '–'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="proj-col">Day total</td>
                {data.days.map((d) => (
                  <td key={d}>{data.dayTotals[d] > 0 ? formatClock(data.dayTotals[d]) : '–'}</td>
                ))}
                <td className="row-total">{formatClock(data.totalMinutes)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {availableOther.length > 0 && (
          <div className="row mt-16">
            <div className="field grow" style={{ maxWidth: 340 }}>
              <label htmlFor="add-row">Show another project on the grid</label>
              <select id="add-row" value={addRowId} onChange={(e) => setAddRowId(e.target.value)}>
                <option value="">Choose a project…</option>
                {availableOther.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.clientName}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn"
              disabled={!addRowId}
              onClick={() => {
                if (addRowId) setExtraRows((cur) => [...cur, Number(addRowId)]);
                setAddRowId('');
              }}
            >
              <IconPlus size={15} /> Add row
            </button>
          </div>
        )}
      </div>

      <p className="small muted">
        Cells show hours:minutes (1:30 is one hour and thirty minutes). Entries that run past midnight are split over
        the two days. Time on an invoice is locked and cannot be changed here.
      </p>
      {openCell && openProject && !openCellData && (
        <span className="small muted">Editing {openProject.name}.</span>
      )}
    </div>
  );
}
