import { describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { clientPayments } from '../src/services.js';

const studio = {
  id: 1,
  name: 'Test Studio',
  currency: 'GBP' as const,
  weekStart: 1,
  timezone: 'Europe/London',
  paymentTermsDays: 14,
};

function fakeDb(rows: unknown[]): Db {
  return { query: async () => ({ rows }) } as unknown as Db;
}

describe('client payments', () => {
  it('returns an empty list for a client with no paid invoices', async () => {
    const result = await clientPayments(fakeDb([]), studio, 7);
    expect(result).toEqual({
      payments: [],
      totalCents: 0,
      lastPaidOn: null,
    });
  });

  it('lists paid invoices newest first and reports the last payment date', async () => {
    const rows = [
      {
        id: 2,
        number: 'INV-2026-0002',
        period_month: '2026-05-01',
        paid_at: new Date('2026-06-10T12:00:00Z'),
        currency: 'GBP',
        total_cents: 12000,
      },
      {
        id: 1,
        number: 'INV-2026-0001',
        period_month: '2026-04-01',
        paid_at: new Date('2026-05-10T12:00:00Z'),
        currency: 'GBP',
        total_cents: 8000,
      },
    ];
    const result = await clientPayments(fakeDb(rows), studio, 7);
    expect(result.payments).toHaveLength(2);
    expect(result.totalCents).toBe(20000);
    expect(result.lastPaidOn).toBe('2026-06-10');
  });
});
