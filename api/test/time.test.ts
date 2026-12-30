import { describe, expect, it } from 'vitest';
import {
  addDays,
  amountCents,
  localDate,
  localDateTimeToUtc,
  localTime,
  roundMinutes,
  splitAcrossDays,
  weekStartDate,
} from '../src/time.js';

describe('rounding and money', () => {
  it('rounds timer durations to whole minutes, half up, at least one minute', () => {
    const start = new Date('2026-06-15T09:00:00Z');
    expect(roundMinutes(start, new Date('2026-06-15T09:00:29Z'))).toBe(1);
    expect(roundMinutes(start, new Date('2026-06-15T09:01:29Z'))).toBe(1);
    expect(roundMinutes(start, new Date('2026-06-15T09:01:30Z'))).toBe(2);
    expect(roundMinutes(start, new Date('2026-06-15T10:35:00Z'))).toBe(95);
    expect(roundMinutes(start, start)).toBe(1);
  });

  it('values minutes in whole cents, rounding half up', () => {
    expect(amountCents(60, 9500)).toBe(9500);
    expect(amountCents(90, 6000)).toBe(9000);
    expect(amountCents(50, 9500)).toBe(7917); // 7916.666...
    expect(amountCents(30, 1001)).toBe(501); // 500.5 rounds up
    expect(amountCents(1, 1)).toBe(0); // 0.0167 rounds to zero cents
    expect(amountCents(0, 9500)).toBe(0);
    expect(amountCents(60, 0)).toBe(0);
  });
});

describe('local time and entries across midnight', () => {
  it('converts local wall-clock times in the studio timezone', () => {
    const summer = localDateTimeToUtc('2026-06-15', '09:00', 'Europe/London');
    expect(summer.toISOString()).toBe('2026-06-15T08:00:00.000Z');
    expect(localTime(summer, 'Europe/London')).toBe('09:00');
    const winter = localDateTimeToUtc('2026-01-15', '09:00', 'Europe/London');
    expect(winter.toISOString()).toBe('2026-01-15T09:00:00.000Z');
    expect(localDate(winter, 'Europe/London')).toBe('2026-01-15');
  });

  it('splits an entry that runs past midnight over both days, keeping the total', () => {
    const start = localDateTimeToUtc('2026-06-15', '23:40', 'Europe/London');
    const end = localDateTimeToUtc('2026-06-16', '00:20', 'Europe/London');
    expect(splitAcrossDays(start, end, 'Europe/London')).toEqual([
      { date: '2026-06-15', minutes: 20 },
      { date: '2026-06-16', minutes: 20 },
    ]);
    // 23:30 to 01:00 is 90 minutes: 30 before midnight and 60 after.
    const s2 = localDateTimeToUtc('2026-06-15', '23:30', 'Europe/London');
    const e2 = localDateTimeToUtc('2026-06-16', '01:00', 'Europe/London');
    const parts = splitAcrossDays(s2, e2, 'Europe/London');
    expect(parts).toEqual([
      { date: '2026-06-15', minutes: 30 },
      { date: '2026-06-16', minutes: 60 },
    ]);
    expect(parts.reduce((sum, p) => sum + p.minutes, 0)).toBe(90);
  });

  it('keeps a same-day entry on one day and works out week starts', () => {
    const start = localDateTimeToUtc('2026-06-15', '10:00', 'Europe/London');
    expect(splitAcrossDays(start, new Date(start.getTime() + 75 * 60000), 'Europe/London')).toEqual([
      { date: '2026-06-15', minutes: 75 },
    ]);
    expect(weekStartDate('2026-06-17', 1)).toBe('2026-06-15');
    expect(weekStartDate('2026-06-14', 1)).toBe('2026-06-08');
    expect(weekStartDate('2026-06-17', 0)).toBe('2026-06-14');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});
