import { HttpError } from './errors.js';
import type { Db } from './db.js';
import type { Studio } from './auth.js';
import {
  addDays,
  amountCents,
  isValidDate,
  isValidTime,
  localDate,
  localDateTimeToUtc,
  localTime,
  roundMinutes,
  splitAcrossDays,
  weekStartDate,
} from './time.js';

export interface EntryRow {
  id: number;
  studio_id: number;
  user_id: number;
  project_id: number;
  started_at: Date;
  ended_at: Date | null;
  minutes: number | null;
  note: string;
  rate_cents: number;
  invoice_id: number | null;
}

export interface TargetUser {
  id: number;
  name: string;
  hourly_rate_cents: number;
  role: 'owner' | 'member';
}

export async function loadTargetUser(db: Db, studioId: number, userId: number): Promise<TargetUser> {
  const { rows } = await db.query<TargetUser>(
    'select id, name, hourly_rate_cents, role from users where id = $1 and studio_id = $2 and active',
    [userId, studioId],
  );
  if (rows.length === 0) throw new HttpError(404, 'That person was not found.');
  return rows[0];
}

async function loadProject(db: Db, studioId: number, projectId: number) {
  const { rows } = await db.query(
    'select id, name, status, client_id from projects where id = $1 and studio_id = $2',
    [projectId, studioId],
  );
  if (rows.length === 0) throw new HttpError(404, 'That project was not found.');
  if (rows[0].status !== 'active') throw new HttpError(409, 'That project is archived and cannot take new time.');
  return rows[0];
}

export function serializeEntry(e: EntryRow, studio: Studio, now: Date, userName?: string) {
  const end = e.ended_at ?? now;
  const running = e.ended_at === null;
  const minutes = e.minutes ?? roundMinutes(new Date(e.started_at), now);
  return {
    id: Number(e.id),
    userId: e.user_id,
    userName,
    projectId: e.project_id,
    startedAt: new Date(e.started_at).toISOString(),
    endedAt: e.ended_at ? new Date(e.ended_at).toISOString() : null,
    date: localDate(new Date(e.started_at), studio.timezone),
    startTime: localTime(new Date(e.started_at), studio.timezone),
    endTime: localTime(new Date(end), studio.timezone),
    minutes,
    note: e.note,
    rateCents: e.rate_cents,
    amountCents: amountCents(minutes, e.rate_cents),
    invoiced: e.invoice_id !== null,
    invoiceId: e.invoice_id === null ? null : Number(e.invoice_id),
    running,
  };
}

/** Starts a timer for the user. A person can only have one timer running at a time. */
export async function startTimer(
  db: Db,
  studio: Studio,
  user: { id: number; name: string; hourlyRateCents: number },
  projectId: number,
  note: string,
  now: Date = new Date(),
) {
  await loadProject(db, studio.id, projectId);
  try {
    const { rows } = await db.query(
      `insert into entries (studio_id, user_id, project_id, started_at, rate_cents, note)
       values ($1, $2, $3, $4, $5, $6)
       returning *`,
      [studio.id, user.id, projectId, now, user.hourlyRateCents, note.trim().slice(0, 500)],
    );
    return serializeEntry(rows[0], studio, now, user.name);
  } catch (err: unknown) {
    if (isUniqueViolation(err)) {
      throw new HttpError(409, 'You already have a timer running. Stop it before starting another.');
    }
    throw err;
  }
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

export async function stopTimer(
  db: Db,
  studio: Studio,
  actor: { id: number; role: 'owner' | 'member'; name: string },
  entryId: number,
  now: Date = new Date(),
) {
  const { rows } = await db.query<EntryRow>(
    'select * from entries where id = $1 and studio_id = $2',
    [entryId, studio.id],
  );
  if (rows.length === 0) throw new HttpError(404, 'That entry was not found.');
  const entry = rows[0];
  if (actor.role !== 'owner' && entry.user_id !== actor.id) throw new HttpError(404, 'That entry was not found.');
  if (entry.ended_at !== null) throw new HttpError(409, 'That timer is already stopped.');
  const start = new Date(entry.started_at);
  const end = now.getTime() < start.getTime() ? start : now;
  const minutes = roundMinutes(start, end);
  const updated = await db.query<EntryRow>(
    `update entries set ended_at = $1, minutes = $2
      where id = $3 and ended_at is null
      returning *`,
    [end, minutes, entryId],
  );
  if (updated.rows.length === 0) throw new HttpError(409, 'That timer is already stopped.');
  let userName: string | undefined = actor.name;
  if (entry.user_id !== actor.id) {
    const u = await db.query<{ name: string }>('select name from users where id = $1', [entry.user_id]);
    userName = u.rows[0]?.name;
  }
  return serializeEntry(updated.rows[0], studio, now, userName);
}

export interface QuickEntryInput {
  projectId: number;
  date: string;
  startTime: string;
  minutes: number;
  note?: string;
}

/** Adds a finished entry for the target person (quick add or week grid). */
export async function createEntry(
  db: Db,
  studio: Studio,
  target: TargetUser,
  input: QuickEntryInput,
  now: Date = new Date(),
) {
  await loadProject(db, studio.id, input.projectId);
  if (!isValidDate(input.date)) throw new HttpError(400, 'Enter a valid date.');
  if (!isValidTime(input.startTime)) throw new HttpError(400, 'Enter a start time as HH:MM.');
  if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440) {
    throw new HttpError(400, 'Enter a number of minutes between 1 and 1440.');
  }
  const start = localDateTimeToUtc(input.date, input.startTime, studio.timezone);
  const end = new Date(start.getTime() + input.minutes * 60000);
  const { rows } = await db.query<EntryRow>(
    `insert into entries (studio_id, user_id, project_id, started_at, ended_at, minutes, note, rate_cents)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning *`,
    [
      studio.id,
      target.id,
      input.projectId,
      start,
      end,
      input.minutes,
      (input.note ?? '').trim().slice(0, 500),
      target.hourly_rate_cents,
    ],
  );
  return serializeEntry(rows[0], studio, now, target.name);
}

/** The message a member sees when trying to touch an invoiced entry. */
export const INVOICED_LOCK_MESSAGE = "This entry is on an invoice and can't be changed.";

export async function updateEntry(
  db: Db,
  studio: Studio,
  actor: { id: number; role: 'owner' | 'member' },
  entryId: number,
  patch: { minutes?: number; note?: string; projectId?: number },
  now: Date = new Date(),
) {
  const { rows } = await db.query<EntryRow>(
    'select * from entries where id = $1 and studio_id = $2',
    [entryId, studio.id],
  );
  if (rows.length === 0) throw new HttpError(404, 'That entry was not found.');
  const entry = rows[0];
  if (actor.role !== 'owner' && entry.user_id !== actor.id) throw new HttpError(404, 'That entry was not found.');
  if (entry.invoice_id !== null) throw new HttpError(409, INVOICED_LOCK_MESSAGE);

  let minutes = entry.minutes;
  let endedAt = entry.ended_at;
  if (patch.minutes !== undefined) {
    if (!Number.isInteger(patch.minutes) || patch.minutes < 1 || patch.minutes > 1440) {
      throw new HttpError(400, 'Enter a number of minutes between 1 and 1440.');
    }
    if (entry.ended_at === null) {
      throw new HttpError(409, 'Stop the timer before changing how long it ran.');
    }
    minutes = patch.minutes;
    endedAt = new Date(new Date(entry.started_at).getTime() + minutes * 60000);
  }
  let projectId = entry.project_id;
  if (patch.projectId !== undefined && patch.projectId !== entry.project_id) {
    await loadProject(db, studio.id, patch.projectId);
    projectId = patch.projectId;
  }
  const note = patch.note !== undefined ? patch.note.trim().slice(0, 500) : entry.note;

  try {
    const updated = await db.query<EntryRow>(
      `update entries set minutes = $1, ended_at = $2, project_id = $3, note = $4
        where id = $5 and invoice_id is null
        returning *`,
      [minutes, endedAt, projectId, note, entryId],
    );
    if (updated.rows.length === 0) throw new HttpError(409, INVOICED_LOCK_MESSAGE);
    return serializeEntry(updated.rows[0], studio, now);
  } catch (err: unknown) {
    if (isInvoicedTrigger(err)) throw new HttpError(409, INVOICED_LOCK_MESSAGE);
    throw err;
  }
}

function isInvoicedTrigger(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: string }).code === 'P0001' &&
    String((err as { message?: string }).message ?? '').includes('invoice')
  );
}

export async function deleteEntry(
  db: Db,
  studio: Studio,
  actor: { id: number; role: 'owner' | 'member' },
  entryId: number,
) {
  const { rows } = await db.query<EntryRow>(
    'select * from entries where id = $1 and studio_id = $2',
    [entryId, studio.id],
  );
  if (rows.length === 0) throw new HttpError(404, 'That entry was not found.');
  const entry = rows[0];
  if (actor.role !== 'owner' && entry.user_id !== actor.id) throw new HttpError(404, 'That entry was not found.');
  if (entry.invoice_id !== null) throw new HttpError(409, INVOICED_LOCK_MESSAGE);
  try {
    const res = await db.query('delete from entries where id = $1 and invoice_id is null', [entryId]);
    if (res.rowCount === 0) throw new HttpError(409, INVOICED_LOCK_MESSAGE);
  } catch (err: unknown) {
    if (isInvoicedTrigger(err)) throw new HttpError(409, INVOICED_LOCK_MESSAGE);
    throw err;
  }
}

// ---------- Invoicing ----------

/** The paid invoices of one client, newest payment first, for the payments panel. */
export async function clientPayments(db: Db, studio: Studio, clientId: number) {
  const paid = await db.query(
    `select id, number, period_month, paid_at, currency, total_cents
       from invoices
      where studio_id = $1 and client_id = $2 and status = 'paid'
      order by paid_at desc, id desc`,
    [studio.id, clientId],
  );
  const lastPaidAt = paid.rows[0]?.paid_at ?? null;
  return {
    payments: paid.rows.map((r) => ({
      id: Number(r.id),
      number: r.number,
      periodMonth: String(r.period_month).slice(0, 7),
      paidOn: localDate(r.paid_at, studio.timezone),
      currency: r.currency,
      totalCents: Number(r.total_cents),
    })),
    totalCents: paid.rows.reduce((s, r) => s + Number(r.total_cents), 0),
    lastPaidOn: lastPaidAt ? localDate(new Date(lastPaidAt), studio.timezone) : null,
  };
}

export interface UnbilledRow {
  id: number;
  user_name: string;
  project_name: string;
  project_id: number;
  started_at: Date;
  minutes: number;
  rate_cents: number;
  note: string;
  work_date: string;
  amount_cents: number;
}

export async function unbilledForClientMonth(
  db: Db,
  studio: Studio,
  clientId: number,
  month: string,
): Promise<UnbilledRow[]> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, 'Choose a month as YYYY-MM.');
  const monthStart = `${month}-01`;
  const next = addDays(monthStart, 32).slice(0, 7) + '-01';
  const from = localDateTimeToUtc(monthStart, '00:00', studio.timezone);
  const to = localDateTimeToUtc(next, '00:00', studio.timezone);
  const { rows } = await db.query(
    `select e.id, u.name as user_name, p.name as project_name, p.id as project_id,
            e.started_at, e.minutes, e.rate_cents, e.note
       from entries e
       join projects p on p.id = e.project_id
       join users u on u.id = e.user_id
      where e.studio_id = $1 and p.client_id = $2
        and e.invoice_id is null and e.ended_at is not null
        and e.started_at >= $3 and e.started_at < $4
      order by e.started_at, e.id`,
    [studio.id, clientId, from, to],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    user_name: r.user_name,
    project_name: r.project_name,
    project_id: r.project_id,
    started_at: new Date(r.started_at),
    minutes: r.minutes,
    rate_cents: r.rate_cents,
    note: r.note,
    work_date: localDate(new Date(r.started_at), studio.timezone),
    amount_cents: amountCents(r.minutes, r.rate_cents),
  }));
}

export async function createInvoiceForClientMonth(
  db: Db,
  studio: Studio,
  clientId: number,
  month: string,
  now: Date = new Date(),
) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, 'Choose a month as YYYY-MM.');
  const client = await db.query('select id, name from clients where id = $1 and studio_id = $2', [
    clientId,
    studio.id,
  ]);
  if (client.rows.length === 0) throw new HttpError(404, 'That client was not found.');

  const conn = await db.connect();
  try {
    await conn.query('begin');
    const monthStart = `${month}-01`;
    const next = addDays(monthStart, 32).slice(0, 7) + '-01';
    const from = localDateTimeToUtc(monthStart, '00:00', studio.timezone);
    const to = localDateTimeToUtc(next, '00:00', studio.timezone);
    // Lock the entries so two invoice runs cannot pick the same time.
    const { rows } = await conn.query(
      `select e.id, u.name as user_name, p.name as project_name, e.started_at, e.minutes, e.rate_cents
         from entries e
         join projects p on p.id = e.project_id
         join users u on u.id = e.user_id
        where e.studio_id = $1 and p.client_id = $2
          and e.invoice_id is null and e.ended_at is not null
          and e.started_at >= $3 and e.started_at < $4
        order by e.started_at, e.id
        for update of e`,
      [studio.id, clientId, from, to],
    );
    if (rows.length === 0) {
      throw new HttpError(400, 'There is no unbilled time for this client in that month.');
    }
    const items = rows.map((r) => ({
      entry_id: Number(r.id),
      project_name: r.project_name as string,
      user_name: r.user_name as string,
      work_date: localDate(new Date(r.started_at), studio.timezone),
      minutes: r.minutes as number,
      rate_cents: r.rate_cents as number,
      amount_cents: amountCents(r.minutes, r.rate_cents),
    }));
    const total = items.reduce((s, i) => s + i.amount_cents, 0);

    const countRes = await conn.query<{ n: string }>('select count(*) as n from invoices where studio_id = $1', [
      studio.id,
    ]);
    const year = localDate(now, studio.timezone).slice(0, 4);
    let seq = Number(countRes.rows[0].n) + 1;
    let number = `INV-${year}-${String(seq).padStart(4, '0')}`;
    for (let attempt = 0; attempt < 50; attempt++) {
      const exists = await conn.query('select 1 from invoices where studio_id = $1 and number = $2', [
        studio.id,
        number,
      ]);
      if (exists.rows.length === 0) break;
      seq += 1;
      number = `INV-${year}-${String(seq).padStart(4, '0')}`;
    }

    const today = localDate(now, studio.timezone);
    const due = addDays(today, studio.paymentTermsDays);
    const inv = await conn.query(
      `insert into invoices (studio_id, client_id, number, period_month, issued_on, due_on, status, currency, total_cents)
       values ($1, $2, $3, $4, $5, $6, 'sent', $7, $8)
       returning *`,
      [studio.id, clientId, number, monthStart, today, due, studio.currency, total],
    );
    const invoiceId = Number(inv.rows[0].id);
    for (const item of items) {
      await conn.query(
        `insert into invoice_items (invoice_id, entry_id, project_name, user_name, work_date, minutes, rate_cents, amount_cents)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          invoiceId,
          item.entry_id,
          item.project_name,
          item.user_name,
          item.work_date,
          item.minutes,
          item.rate_cents,
          item.amount_cents,
        ],
      );
      await conn.query('update entries set invoice_id = $1 where id = $2', [invoiceId, item.entry_id]);
    }
    await conn.query('commit');
    return { ...inv.rows[0], id: invoiceId, total_cents: Number(total), client_name: client.rows[0].name };
  } catch (err) {
    await conn.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    conn.release();
  }
}

// ---------- Week grid ----------

export interface WeekCellEntry {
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

export async function buildWeek(
  db: Db,
  studio: Studio,
  target: TargetUser,
  weekStartInput: string | undefined,
  now: Date = new Date(),
) {
  const today = localDate(now, studio.timezone);
  const anchor = weekStartInput && isValidDate(weekStartInput) ? weekStartInput : today;
  const weekStart = weekStartDate(anchor, studio.weekStart);
  const weekEnd = addDays(weekStart, 7);
  const dayList = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const from = localMidnightSafe(weekStart, studio.timezone);
  const to = localMidnightSafe(weekEnd, studio.timezone);

  const { rows } = await db.query(
    `select e.*, u.name as user_name, p.name as project_name, c.name as client_name,
            p.budget_hours, p.status as project_status
       from entries e
       join users u on u.id = e.user_id
       join projects p on p.id = e.project_id
       join clients c on c.id = p.client_id
      where e.studio_id = $1 and e.user_id = $2
        and e.started_at < $3
        and (e.ended_at is null or e.ended_at > $4)
      order by e.started_at, e.id`,
    [studio.id, target.id, to, from],
  );

  const projectMeta = new Map<
    number,
    { id: number; name: string; clientName: string; budgetHours: number; cells: Record<string, { minutes: number; entries: WeekCellEntry[] }>; totalMinutes: number }
  >();
  const ensureProject = (id: number, name: string, clientName: string, budgetHours: number) => {
    let p = projectMeta.get(id);
    if (!p) {
      p = { id, name, clientName, budgetHours, cells: {}, totalMinutes: 0 };
      projectMeta.set(id, p);
    }
    return p;
  };

  const dayTotals: Record<string, number> = {};
  for (const d of dayList) dayTotals[d] = 0;
  const daySet = new Set(dayList);

  for (const r of rows) {
    const start = new Date(r.started_at);
    const end = r.ended_at ? new Date(r.ended_at) : now.getTime() < start.getTime() ? start : now;
    const running = r.ended_at === null;
    const totalMinutes = r.minutes ?? roundMinutes(start, end);
    const portions = splitAcrossDays(start, end, studio.timezone, totalMinutes);
    const project = ensureProject(r.project_id, r.project_name, r.client_name, r.budget_hours);
    for (const portion of portions) {
      if (!daySet.has(portion.date)) continue;
      const cell = (project.cells[portion.date] ??= { minutes: 0, entries: [] });
      cell.minutes += portion.minutes;
      cell.entries.push({
        id: Number(r.id),
        minutes: totalMinutes,
        portion: portion.minutes,
        note: r.note,
        invoiced: r.invoice_id !== null,
        running,
        startTime: localTime(start, studio.timezone),
        userId: r.user_id,
        userName: r.user_name,
      });
      project.totalMinutes += portion.minutes;
      dayTotals[portion.date] += portion.minutes;
    }
  }

  // Also list the active projects the person is assigned to, so empty rows are ready to fill.
  const assigned = await db.query(
    `select p.id, p.name, c.name as client_name, p.budget_hours
       from projects p
       join clients c on c.id = p.client_id
       join project_members pm on pm.project_id = p.id and pm.user_id = $2
      where p.studio_id = $1 and p.status = 'active'
      order by c.name, p.name`,
    [studio.id, target.id],
  );
  for (const a of assigned.rows) {
    if (!projectMeta.has(a.id)) ensureProject(a.id, a.name, a.client_name, a.budget_hours);
  }

  const projects = [...projectMeta.values()].sort((a, b) => a.clientName.localeCompare(b.clientName) || a.name.localeCompare(b.name));
  const included = new Set(projects.map((p) => p.id));
  const all = await db.query(
    `select p.id, p.name, c.name as client_name from projects p join clients c on c.id = p.client_id
      where p.studio_id = $1 and p.status = 'active' order by c.name, p.name`,
    [studio.id],
  );
  const otherProjects = all.rows.filter((p) => !included.has(p.id)).map((p) => ({ id: p.id, name: p.name, clientName: p.client_name }));

  return {
    weekStart,
    weekEnd,
    days: dayList,
    today,
    targetUser: { id: target.id, name: target.name },
    projects,
    otherProjects,
    dayTotals,
    totalMinutes: Object.values(dayTotals).reduce((s, n) => s + n, 0),
  };
}

function localMidnightSafe(date: string, tz: string): Date {
  return localDateTimeToUtc(date, '00:00', tz);
}

// ---------- Today ----------

export async function buildToday(db: Db, studio: Studio, user: { id: number; name: string }, now: Date = new Date()) {
  const today = localDate(now, studio.timezone);
  const from = localMidnightSafe(today, studio.timezone);
  const to = localMidnightSafe(addDays(today, 1), studio.timezone);
  const { rows } = await db.query(
    `select e.*, u.name as user_name, p.name as project_name, c.name as client_name
       from entries e
       join users u on u.id = e.user_id
       join projects p on p.id = e.project_id
       join clients c on c.id = p.client_id
      where e.studio_id = $1 and e.user_id = $2
        and e.started_at < $3
        and (e.ended_at is null or e.ended_at > $4)
      order by e.started_at, e.id`,
    [studio.id, user.id, to, from],
  );

  const entries = rows.map((r) => {
    const start = new Date(r.started_at);
    const end = r.ended_at ? new Date(r.ended_at) : now.getTime() < start.getTime() ? start : now;
    const running = r.ended_at === null;
    const totalMinutes = r.minutes ?? roundMinutes(start, end);
    const portions = splitAcrossDays(start, end, studio.timezone, totalMinutes);
    const portion = portions.find((p) => p.date === today)?.minutes ?? 0;
    return {
      ...serializeEntry(r, studio, now, r.user_name),
      minutesToday: portion,
      projectName: r.project_name,
      clientName: r.client_name,
      // startedAt stays as the real start; startTime is already local.
    };
  });
  const running = entries.find((e) => e.running) ?? null;

  // Active projects: assigned ones for quick add, all active as fallback.
  const projectsRes = await db.query(
    `select p.id, p.name, c.name as client_name,
            exists(select 1 from project_members pm where pm.project_id = p.id and pm.user_id = $2) as assigned
       from projects p join clients c on c.id = p.client_id
      where p.studio_id = $1 and p.status = 'active'
      order by c.name, p.name`,
    [studio.id, user.id],
  );
  const projects = projectsRes.rows.map((p) => ({
    id: p.id,
    name: p.name,
    clientName: p.client_name,
    assigned: p.assigned,
  }));
  projects.sort((a, b) => Number(b.assigned) - Number(a.assigned));

  return {
    date: today,
    running: running ? { ...running, minutesLive: roundMinutes(new Date(running.startedAt), now) } : null,
    entries,
    totalMinutesToday: entries.reduce((s, e) => s + e.minutesToday, 0),
    projects,
  };
}
