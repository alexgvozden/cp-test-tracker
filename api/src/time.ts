// Pure time and money helpers. Kept free of database imports so they can be
// unit tested on their own.

export const CURRENCIES = ['GBP', 'EUR', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

/** Rounds a timer duration to whole minutes (half up), at least one minute. */
export function roundMinutes(start: Date, end: Date): number {
  const ms = end.getTime() - start.getTime();
  if (ms <= 0) return 1;
  return Math.max(1, Math.round(ms / 60000));
}

/** Money for a number of minutes at an hourly rate, in whole cents (half up). */
export function amountCents(minutes: number, rateCents: number): number {
  if (minutes <= 0 || rateCents <= 0) return 0;
  return Math.floor((minutes * rateCents + 30) / 60);
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function zonedParts(date: Date, tz: string): ZonedParts {
  const out: Record<string, number> = {};
  for (const p of partsFormatter(tz).formatToParts(date)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour === 24 ? 0 : out.hour,
    minute: out.minute,
    second: out.second,
  };
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Local calendar date (YYYY-MM-DD) of an instant in a timezone. */
export function localDate(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Local wall clock time (HH:MM) of an instant in a timezone. */
export function localTime(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

function tzOffsetMs(instant: Date, tz: string): number {
  const p = zonedParts(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** UTC instant of local midnight at the start of a YYYY-MM-DD date. */
export function localMidnight(date: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let offset = tzOffsetMs(new Date(guess), tz);
  let ts = guess - offset;
  offset = tzOffsetMs(new Date(ts), tz);
  ts = guess - offset;
  return new Date(ts);
}

/** UTC instant of a local wall-clock date and time (YYYY-MM-DD, HH:MM). */
export function localDateTimeToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0);
  let offset = tzOffsetMs(new Date(guess), tz);
  let ts = guess - offset;
  offset = tzOffsetMs(new Date(ts), tz);
  ts = guess - offset;
  return new Date(ts);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Day of week for a YYYY-MM-DD date, 0 = Sunday .. 6 = Saturday. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** The date a week begins on, given any date in it and the studio's week start. */
export function weekStartDate(date: string, weekStart: number): string {
  const diff = (weekdayOf(date) - weekStart + 7) % 7;
  return addDays(date, -diff);
}

export function isValidDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTime(time: unknown): time is string {
  return typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export interface DayPortion {
  date: string;
  minutes: number;
}

/**
 * Splits an entry's rounded minutes across the local days it touches.
 * The portions always add up to the entry's total minutes.
 */
export function splitAcrossDays(start: Date, end: Date, tz: string, totalMinutes?: number): DayPortion[] {
  const total = totalMinutes ?? roundMinutes(start, end);
  const startDay = localDate(start, tz);
  if (end.getTime() <= start.getTime()) return [{ date: startDay, minutes: total }];
  const endDay = localDate(new Date(Math.max(start.getTime(), end.getTime() - 1)), tz);
  if (startDay === endDay) return [{ date: startDay, minutes: total }];

  const days: string[] = [];
  let cursor = startDay;
  // Safety cap: no real entry spans more than a few days.
  for (let i = 0; i < 60 && cursor <= endDay; i++) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }

  const spanMs = Math.max(1, end.getTime() - start.getTime());
  const raw = days.map((date) => {
    const dayStart = localMidnight(date, tz).getTime();
    const dayEnd = localMidnight(addDays(date, 1), tz).getTime();
    const overlap = Math.max(0, Math.min(end.getTime(), dayEnd) - Math.max(start.getTime(), dayStart));
    return { date, overlap };
  });

  const totalOverlap = raw.reduce((s, r) => s + r.overlap, 0) || spanMs;
  const portions = raw.map((r) => {
    const exact = (total * r.overlap) / totalOverlap;
    return { date: r.date, overlap: r.overlap, minutes: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let remaining = total - portions.reduce((s, p) => s + p.minutes, 0);
  const order = portions
    .map((p, i) => ({ i, frac: p.frac, overlap: p.overlap }))
    .sort((a, b) => b.frac - a.frac || b.overlap - a.overlap || a.i - b.i);
  for (let k = 0; remaining > 0 && order.length > 0; k++) {
    portions[order[k % order.length].i].minutes += 1;
    remaining -= 1;
  }
  return portions
    .filter((p) => p.minutes > 0 || p.overlap > 0)
    .map((p) => ({ date: p.date, minutes: p.minutes }));
}
