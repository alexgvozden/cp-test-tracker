export const CURRENCY_SYMBOLS: Record<string, string> = { GBP: '£', EUR: '€', USD: '$' };

export const CURRENCY_LABELS: Record<string, string> = {
  GBP: 'British pounds (£)',
  EUR: 'Euros (€)',
  USD: 'US dollars ($)',
};

export function formatMoney(cents: number, currency: string): string {
  const sym = CURRENCY_SYMBOLS[currency] ?? '';
  const negative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  const grouped = whole.toLocaleString('en-GB');
  return `${negative ? '-' : ''}${sym}${grouped}.${rest}`;
}

/** Turns typed money such as "95", "95.50", "£95.50" or "1,250.00" into whole cents. */
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/[£€$,\s]/g, '');
  if (cleaned === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents < 0) return null;
  return cents;
}

/** "2h 30m", "45m", "0m". */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  if (rest === 0) return `${h}h`;
  return `${h}h ${rest}m`;
}

/** "2:30" for grids and compact tables. */
export function formatClock(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return `${h}:${String(rest).padStart(2, '0')}`;
}

export function formatHoursDecimal(minutes: number): string {
  return (minutes / 60).toFixed(1);
}

/**
 * Reads a duration typed by a person: "90" minutes, "1:30", "1h30", "1h 30m" or "2h".
 * Returns whole minutes, or null when it cannot be read.
 */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, '');
  if (s === '') return null;
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 1440 ? n : null;
  }
  let match = /^(\d+):([0-5]\d)$/.exec(s);
  if (match) {
    const n = Number(match[1]) * 60 + Number(match[2]);
    return n >= 1 && n <= 1440 ? n : null;
  }
  match = /^(?:(\d+)h)?(?:(\d+)m?)?$/.exec(s);
  if (match && (match[1] || match[2])) {
    const n = Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0);
    return n >= 1 && n <= 1440 ? n : null;
  }
  return null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function dateParts(date: string): { y: number; m: number; d: number; weekday: number } {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, weekday };
}

/** "Mon 6 Jan" */
export function formatDayShort(date: string): string {
  const { m, d, weekday } = dateParts(date);
  return `${WEEKDAYS[weekday]} ${d} ${MONTHS[m - 1]}`;
}

/** "Monday 6 January 2026" */
export function formatDayLong(date: string): string {
  const { y, m, d, weekday } = dateParts(date);
  return `${WEEKDAYS_LONG[weekday]} ${d} ${MONTHS[m - 1]} ${y}`;
}

/** "6 Jan 2026" */
export function formatDate(date: string): string {
  const { y, m, d } = dateParts(date);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "January 2026" from YYYY-MM or YYYY-MM-DD */
export function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${names[m - 1]} ${y}`;
}

export function addDaysStr(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function addMonthsStr(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function todayLocal(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${day}, ${time}`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}
