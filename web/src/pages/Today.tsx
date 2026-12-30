import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, errorText } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatClock, formatDayLong, formatMinutes, parseDuration } from '../lib/format';
import { EmptySketch, IconLock, IconPlay, IconPlus, IconStop } from '../components/Icons';

interface TodayEntry {
  id: number;
  userId: number;
  projectId: number;
  projectName: string;
  clientName: string;
  startedAt: string;
  startTime: string;
  endTime: string;
  date: string;
  minutes: number;
  minutesToday: number;
  note: string;
  invoiced: boolean;
  running: boolean;
}

interface TodayProject {
  id: number;
  name: string;
  clientName: string;
  assigned: boolean;
}

interface TodayData {
  date: string;
  running: (TodayEntry & { minutesLive: number }) | null;
  entries: TodayEntry[];
  totalMinutesToday: number;
  projects: TodayProject[];
}

export function Today() {
  const { user, studio } = useAuth();
  const [data, setData] = useState<TodayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [startProject, setStartProject] = useState('');
  const [startNote, setStartNote] = useState('');

  const [qProject, setQProject] = useState('');
  const [qDuration, setQDuration] = useState('1:00');
  const [qStartTime, setQStartTime] = useState('09:00');
  const [qNote, setQNote] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDuration, setEditDuration] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const d = await api.get<TodayData>('/today');
      setData(d);
      setError(null);
      setStartProject((cur) => cur || String(d.projects[0]?.id ?? ''));
      setQProject((cur) => cur || String(d.projects[0]?.id ?? ''));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasRunning = Boolean(data?.running);
  const tickRef = useRef<number | null>(null);
  useEffect(() => {
    if (!hasRunning) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 15000);
    tickRef.current = id;
    return () => window.clearInterval(id);
  }, [hasRunning]);

  const liveMs = useMemo(() => {
    if (!data?.running) return 0;
    const started = new Date(data.running.startedAt).getTime();
    return Math.max(0, nowMs - started);
  }, [data?.running, nowMs]);

  async function handleStart(e: FormEvent) {
    e.preventDefault();
    if (!startProject) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/entries/start', { projectId: Number(startProject), note: startNote });
      setStartNote('');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleStop(id: number) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/entries/${id}/stop`);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickAdd(e: FormEvent) {
    e.preventDefault();
    setQuickError(null);
    const minutes = parseDuration(qDuration);
    if (minutes === null) {
      setQuickError('Enter a duration such as 90, 1:30 or 1h 30m.');
      return;
    }
    if (!qProject) {
      setQuickError('Choose a project.');
      return;
    }
    if (!data) return;
    setBusy(true);
    try {
      await api.post('/entries', {
        projectId: Number(qProject),
        date: data.date,
        startTime: qStartTime,
        minutes,
        note: qNote,
      });
      setQNote('');
      setQDuration('1:00');
      await load();
    } catch (err) {
      setQuickError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function beginEdit(entry: TodayEntry) {
    setEditingId(entry.id);
    setEditDuration(formatClock(entry.minutes));
    setEditNote(entry.note);
    setEditError(null);
  }

  async function saveEdit(id: number) {
    setEditError(null);
    const minutes = parseDuration(editDuration);
    if (minutes === null) {
      setEditError('Enter a duration such as 90, 1:30 or 1h 30m.');
      return;
    }
    setBusy(true);
    try {
      await api.patch(`/entries/${id}`, { minutes, note: editNote });
      setEditingId(null);
      await load();
    } catch (err) {
      setEditError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry(id: number) {
    if (!window.confirm('Delete this entry? This cannot be undone.')) return;
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/entries/${id}`);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <p className="muted">Loading your day…</p>;
  }
  if (!data) {
    return (
      <div className="error-box" role="alert">
        {error ?? 'We could not load your day.'}
      </div>
    );
  }

  const grouped = [
    { label: 'Your projects', items: data.projects.filter((p) => p.assigned) },
    { label: 'Other projects', items: data.projects.filter((p) => !p.assigned) },
  ].filter((g) => g.items.length > 0);

  const running = data.running;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">Today</div>
          <h1>{formatDayLong(data.date)}</h1>
          <p className="sub">Start a timer or add time you have already worked.</p>
        </div>
        <div className="day-total">
          {formatMinutes(data.totalMinutesToday)} <span className="muted small">tracked today</span>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      <section className="card timer-card" aria-label="Timer">
        {running ? (
          <div className="timer-live">
            <div>
              <div className="small muted">
                <span className="pulse-dot" />
                Timer running · started {running.startTime}
                {running.date !== data.date ? ` on ${running.date}` : ''}
              </div>
              <h2 className="mt-8">{running.projectName}</h2>
              <p className="muted small">
                {running.clientName}
                {running.note ? ` · ${running.note}` : ''}
              </p>
            </div>
            <div className="timer-live">
              <div className="timer-clock" aria-live="off">
                {formatClock(Math.floor(liveMs / 60000))}
              </div>
              <button type="button" className="btn btn-primary" onClick={() => handleStop(running.id)} disabled={busy}>
                <IconStop size={17} /> Stop timer
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleStart}>
            <h2>Start a timer</h2>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="timer-project">Project</label>
                <select id="timer-project" value={startProject} onChange={(e) => setStartProject(e.target.value)} required>
                  {grouped.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.items.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.clientName}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="timer-note">What are you working on?</label>
                <input
                  id="timer-note"
                  value={startNote}
                  onChange={(e) => setStartNote(e.target.value)}
                  placeholder="Optional note"
                  maxLength={200}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={busy || !startProject}>
                <IconPlay size={16} /> Start timer
              </button>
            </div>
          </form>
        )}
      </section>

      <div className="grid-2">
        <section className="card" aria-label="Today's entries">
          <h2>Today&apos;s entries</h2>
          {data.entries.length === 0 ? (
            <EmptySketch label="Nothing tracked yet today. Start the timer or add time on the right." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Time</th>
                    <th className="num">Duration</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((entry) => (
                    <tr key={entry.id} className={entry.invoiced ? 'invoiced' : undefined}>
                      <td>
                        <div className="strong">{entry.projectName}</div>
                        <div className="small muted">
                          {entry.clientName}
                          {entry.note ? ` · ${entry.note}` : ''}
                        </div>
                        {editingId === entry.id && (
                          <div className="edit-panel">
                            <div className="row">
                              <div className="field">
                                <label htmlFor={`edit-dur-${entry.id}`}>Duration</label>
                                <input
                                  id={`edit-dur-${entry.id}`}
                                  className="input input-sm"
                                  value={editDuration}
                                  onChange={(e) => setEditDuration(e.target.value)}
                                  size={8}
                                />
                              </div>
                              <div className="field grow">
                                <label htmlFor={`edit-note-${entry.id}`}>Note</label>
                                <input
                                  id={`edit-note-${entry.id}`}
                                  className="input input-sm"
                                  value={editNote}
                                  onChange={(e) => setEditNote(e.target.value)}
                                  maxLength={200}
                                />
                              </div>
                            </div>
                            {editError && (
                              <div className="error-box mt-8" role="alert">
                                {editError}
                              </div>
                            )}
                            <div className="pop-actions">
                              <button type="button" className="btn btn-small btn-primary" onClick={() => saveEdit(entry.id)} disabled={busy}>
                                Save
                              </button>
                              <button type="button" className="btn btn-small" onClick={() => setEditingId(null)}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="small">
                        {entry.startTime}
                        {entry.running ? ' → now' : ` – ${entry.endTime}`}
                        {entry.date !== data.date && <div className="muted">from {entry.date}</div>}
                      </td>
                      <td className="num">
                        {formatMinutes(entry.minutesToday)}
                        {entry.minutesToday !== entry.minutes && (
                          <div className="small muted">of {formatMinutes(entry.minutes)}</div>
                        )}
                      </td>
                      <td>
                        {entry.running ? (
                          <div className="entry-actions">
                            <button type="button" className="btn btn-small btn-primary" onClick={() => handleStop(entry.id)} disabled={busy}>
                              Stop
                            </button>
                          </div>
                        ) : entry.invoiced ? (
                          <div className="entry-actions">
                            <span className="badge badge-lock">
                              <IconLock size={12} /> Invoiced
                            </span>
                          </div>
                        ) : (
                          <div className="entry-actions">
                            <button type="button" className="btn btn-small" onClick={() => beginEdit(entry)}>
                              Edit
                            </button>
                            <button type="button" className="btn btn-small btn-danger" onClick={() => removeEntry(entry.id)} disabled={busy}>
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card" aria-label="Quick add">
          <h2>Quick add</h2>
          <p className="muted small mb-12">
            Add a finished piece of work for today. Durations like <strong>90</strong>, <strong>1:30</strong> or{' '}
            <strong>2h</strong> all work.
          </p>
          <form onSubmit={handleQuickAdd} className="stack" style={{ gap: 12 }}>
            <div className="field">
              <label htmlFor="quick-project">Project</label>
              <select id="quick-project" value={qProject} onChange={(e) => setQProject(e.target.value)} required>
                {grouped.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.items.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {p.clientName}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="row">
              <div className="field grow">
                <label htmlFor="quick-duration">Duration</label>
                <input
                  id="quick-duration"
                  value={qDuration}
                  onChange={(e) => setQDuration(e.target.value)}
                  placeholder="1:30"
                  inputMode="text"
                  required
                />
              </div>
              <div className="field grow">
                <label htmlFor="quick-start">Start time</label>
                <input
                  id="quick-start"
                  type="time"
                  value={qStartTime}
                  onChange={(e) => setQStartTime(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="quick-note">Note</label>
              <input
                id="quick-note"
                value={qNote}
                onChange={(e) => setQNote(e.target.value)}
                placeholder="Optional note"
                maxLength={200}
              />
            </div>
            {quickError && (
              <div className="error-box" role="alert">
                {quickError}
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <IconPlus size={16} /> Add time
            </button>
            <p className="small muted">
              Signed in as {user?.name}. Your hourly rate is billed from {studio?.currency ?? 'GBP'} on the day you log
              the time.
            </p>
          </form>
        </section>
      </div>
    </div>
  );
}
