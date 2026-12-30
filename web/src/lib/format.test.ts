import { describe, expect, it } from 'vitest';
import {
  addDaysStr,
  formatClock,
  formatMinutes,
  formatMoney,
  formatMonth,
  parseDuration,
  parseMoney,
} from './format';

describe('money', () => {
  it('formats whole cents in the studio currency', () => {
    expect(formatMoney(0, 'GBP')).toBe('£0.00');
    expect(formatMoney(123456, 'GBP')).toBe('£1,234.56');
    expect(formatMoney(9500, 'EUR')).toBe('€95.00');
    expect(formatMoney(5, 'USD')).toBe('$0.05');
  });

  it('reads typed money into cents', () => {
    expect(parseMoney('95')).toBe(9500);
    expect(parseMoney('£95.50')).toBe(9550);
    expect(parseMoney('1,250.5')).toBe(125050);
    expect(parseMoney('12.345')).toBeNull();
    expect(parseMoney('-4')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
  });
});

describe('durations', () => {
  it('shows minutes as hours and minutes', () => {
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(120)).toBe('2h');
    expect(formatMinutes(150)).toBe('2h 30m');
    expect(formatClock(150)).toBe('2:30');
    expect(formatClock(5)).toBe('0:05');
  });

  it('reads typed durations in several shapes', () => {
    expect(parseDuration('90')).toBe(90);
    expect(parseDuration('1:30')).toBe(90);
    expect(parseDuration('1h30')).toBe(90);
    expect(parseDuration('1h 30m')).toBe(90);
    expect(parseDuration('2h')).toBe(120);
    expect(parseDuration('45m')).toBe(45);
    expect(parseDuration('0')).toBeNull();
    expect(parseDuration('1:75')).toBeNull();
    expect(parseDuration('')).toBeNull();
  });
});

describe('dates', () => {
  it('moves calendar dates and names months', () => {
    expect(addDaysStr('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDaysStr('2026-03-01', -1)).toBe('2026-02-28');
    expect(formatMonth('2026-12')).toBe('December 2026');
  });
});
