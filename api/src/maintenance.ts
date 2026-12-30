import type { Db } from './db.js';
import { addDays, amountCents, localDate, localDateTimeToUtc, localMidnight, weekStartDate } from './time.js';

export interface MaintenanceResult {
  timersStopped: number;
  invoicesMarkedLate: number;
  summariesWritten: number;
}

/** Stops any timer that has run longer than 12 hours, capping it at 12 hours. */
export async function stopLongTimers(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - 12 * 3600 * 1000);
  const res = await db.query(
    `update entries
        set ended_at = started_at + interval '12 hours',
            minutes = 720,
            note = case
              when note = '' then 'Stopped automatically after 12 hours.'
              when note like '%Stopped automatically after 12 hours.%' then note
              else left(note, 440) || ' (Stopped automatically after 12 hours.)'
            end
      where ended_at is null and started_at < $1`,
    [cutoff],
  );
  return res.rowCount ?? 0;
}

/** Marks sent invoices whose due date has passed as late. */
export async function markLateInvoices(db: Db, now: Date): Promise<number> {
  const res = await db.query(
    `update invoices i
        set status = 'late'
       from studios s
      where s.id = i.studio_id
        and i.status = 'sent'
        and i.due_on < ($1::timestamptz at time zone s.timezone)::date`,
    [now],
  );
  return res.rowCount ?? 0;
}

function formatHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function money(cents: number, currency: string): string {
  const symbols: Record<string, string> = { GBP: '£', EUR: '€', USD: '$' };
  const sym = symbols[currency] ?? '';
  const whole = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  return `${sym}${whole.toLocaleString('en-GB')}.${rest}`;
}

/**
 * Writes last week's summary mail once per studio into the mails table.
 * Safe to run on every worker tick: an existing mail for that week is left alone.
 */
export async function ensureWeeklySummaries(db: Db, now: Date): Promise<number> {
  const studios = await db.query<{ id: number; name: string; currency: string; week_start: number; timezone: string }>(
    'select id, name, currency, week_start, timezone from studios order by id',
  );
  let written = 0;
  for (const s of studios.rows) {
    const today = localDate(now, s.timezone);
    const thisWeek = weekStartDate(today, s.week_start);
    const weekStart = addDays(thisWeek, -7);
    const weekEnd = thisWeek;
    const exists = await db.query(
      `select 1 from mails where studio_id = $1 and kind = 'weekly_summary' and week_start = $2`,
      [s.id, weekStart],
    );
    if (exists.rows.length > 0) continue;

    const from = localMidnight(weekStart, s.timezone);
    const to = localMidnight(weekEnd, s.timezone);
    const entries = await db.query(
      `select e.user_id, u.name as user_name, e.minutes, e.rate_cents, e.invoice_id, p.name as project_name,
              coalesce(c.name, '') as client_name
         from entries e
         join users u on u.id = e.user_id
         join projects p on p.id = e.project_id
         join clients c on c.id = p.client_id
        where e.studio_id = $1 and e.ended_at is not null
          and e.started_at >= $2 and e.started_at < $3`,
      [s.id, from, to],
    );

    const byPerson = new Map<string, number>();
    const byProject = new Map<string, number>();
    let totalMinutes = 0;
    let valueCents = 0;
    let unbilledCents = 0;
    let unbilledMinutes = 0;
    for (const e of entries.rows) {
      totalMinutes += e.minutes;
      byPerson.set(e.user_name, (byPerson.get(e.user_name) ?? 0) + e.minutes);
      byProject.set(e.project_name, (byProject.get(e.project_name) ?? 0) + e.minutes);
      const amount = amountCents(e.minutes, e.rate_cents);
      valueCents += amount;
      if (e.invoice_id === null) {
        unbilledCents += amount;
        unbilledMinutes += e.minutes;
      }
    }
    const late = await db.query<{ n: number; total: string }>(
      `select count(*)::int as n, coalesce(sum(total_cents), 0) as total
         from invoices where studio_id = $1 and status = 'late'`,
      [s.id],
    );
    const owner = await db.query<{ email: string; name: string }>(
      `select email, name from users where studio_id = $1 and role = 'owner' and active order by id limit 1`,
      [s.id],
    );
    if (owner.rows.length === 0) continue;

    const fmtDay = (d: string) => {
      const [y, m, dd] = d.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    };

    const lines: string[] = [];
    lines.push(`Hi ${owner.rows[0].name.split(' ')[0]},`);
    lines.push('');
    lines.push(`Here is how ${s.name} spent its time in the week of ${fmtDay(weekStart)} to ${fmtDay(addDays(weekEnd, -1))}.`);
    lines.push('');
    const entryWord = entries.rows.length === 1 ? 'entry' : 'entries';
    lines.push(`Total tracked: ${formatHours(totalMinutes)} (${entries.rows.length} ${entryWord})`);
    lines.push(`Value of that time: ${money(valueCents, s.currency)}`);
    lines.push(`Not yet invoiced: ${formatHours(unbilledMinutes)} (${money(unbilledCents, s.currency)})`);
    lines.push('');
    lines.push('By person:');
    if (byPerson.size === 0) lines.push('  No time was tracked last week.');
    for (const [name, minutes] of [...byPerson.entries()].sort((a, b) => b[1] - a[1])) {
      lines.push(`  ${name}: ${formatHours(minutes)}`);
    }
    lines.push('');
    lines.push('By project:');
    if (byProject.size === 0) lines.push('  No project time last week.');
    for (const [name, minutes] of [...byProject.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
      lines.push(`  ${name}: ${formatHours(minutes)}`);
    }
    lines.push('');
    if (late.rows[0].n > 0) {
      lines.push(`Overdue invoices: ${late.rows[0].n} (${money(Number(late.rows[0].total), s.currency)})`);
    } else {
      lines.push('Overdue invoices: none');
    }
    lines.push('');
    lines.push(`— ${s.name}`);

    const subject = `Weekly summary: week of ${fmtDay(weekStart)}`;
    const res = await db.query(
      `insert into mails (studio_id, kind, week_start, to_email, subject, body)
       values ($1, 'weekly_summary', $2, $3, $4, $5)
       on conflict (studio_id, kind, week_start) do nothing`,
      [s.id, weekStart, owner.rows[0].email, subject, lines.join('\n')],
    );
    if ((res.rowCount ?? 0) > 0) written += 1;
  }
  return written;
}

export async function runMaintenance(db: Db, now: Date = new Date()): Promise<MaintenanceResult> {
  const timersStopped = await stopLongTimers(db, now);
  const invoicesMarkedLate = await markLateInvoices(db, now);
  const summariesWritten = await ensureWeeklySummaries(db, now);
  return { timersStopped, invoicesMarkedLate, summariesWritten };
}

export { localDateTimeToUtc };
