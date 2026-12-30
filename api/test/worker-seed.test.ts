import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool, resetDb, seedFixture, TEST_PASSWORD, type Fixture } from './helpers.js';
import { createPool, migrate } from '../src/db.js';
import { runMaintenance } from '../src/maintenance.js';
import { seedIfEmpty } from '../src/seed.js';

let fx: Fixture;

beforeAll(async () => {
  await migrate(pool);
});
afterAll(async () => {
  await pool.end();
});
beforeEach(async () => {
  fx = await seedFixture();
});

describe('worker tasks', () => {
  it('stops timers that have run longer than 12 hours and leaves younger ones running', async () => {
    const now = new Date('2026-06-17T10:00:00Z');
    const long = await pool.query(
      `insert into entries (studio_id, user_id, project_id, started_at, rate_cents, note)
       values ($1, $2, $3, $4, 6000, 'Forgot to stop') returning id`,
      [fx.studioId, fx.member.id, fx.projectA, new Date(now.getTime() - 13 * 3600 * 1000)],
    );
    const young = await pool.query(
      `insert into entries (studio_id, user_id, project_id, started_at, rate_cents)
       values ($1, $2, $3, $4, 5000) returning id`,
      [fx.studioId, fx.member2.id, fx.projectB, new Date(now.getTime() - 11 * 3600 * 1000)],
    );

    const result = await runMaintenance(pool, now);
    expect(result.timersStopped).toBe(1);

    const stopped = (await pool.query('select * from entries where id = $1', [long.rows[0].id])).rows[0];
    expect(stopped.minutes).toBe(720);
    expect(new Date(stopped.ended_at).getTime() - new Date(stopped.started_at).getTime()).toBe(12 * 3600 * 1000);
    expect(stopped.note).toMatch(/Stopped automatically after 12 hours/);

    const stillRunning = (await pool.query('select * from entries where id = $1', [young.rows[0].id])).rows[0];
    expect(stillRunning.ended_at).toBeNull();
    expect(stillRunning.minutes).toBeNull();

    // Running the worker again changes nothing.
    expect((await runMaintenance(pool, now)).timersStopped).toBe(0);
  });

  it('marks overdue sent invoices late, leaving paid, future and due-today invoices alone', async () => {
    const now = new Date('2026-06-17T10:00:00Z');
    async function addInvoice(number: string, status: string, dueOn: string) {
      const r = await pool.query(
        `insert into invoices (studio_id, client_id, number, period_month, issued_on, due_on, status, currency, total_cents, paid_at)
         values ($1, $2, $3, '2026-05-01', '2026-05-01', $4, $5, 'GBP', 10000, $6) returning id`,
        [fx.studioId, fx.clientA, number, dueOn, status, status === 'paid' ? now : null],
      );
      return r.rows[0].id as number;
    }
    const overdue = await addInvoice('INV-2026-0001', 'sent', '2026-06-16');
    const dueToday = await addInvoice('INV-2026-0002', 'sent', '2026-06-17');
    const future = await addInvoice('INV-2026-0003', 'sent', '2026-06-18');
    const paid = await addInvoice('INV-2026-0004', 'paid', '2026-06-01');

    const result = await runMaintenance(pool, now);
    expect(result.invoicesMarkedLate).toBe(1);

    const statuses = Object.fromEntries(
      (await pool.query('select id, status from invoices where studio_id = $1', [fx.studioId])).rows.map((r) => [
        Number(r.id),
        r.status,
      ]),
    );
    expect(statuses[overdue]).toBe('late');
    expect(statuses[dueToday]).toBe('sent');
    expect(statuses[future]).toBe('sent');
    expect(statuses[paid]).toBe('paid');
  });

  it('writes the weekly summary mail once per studio and week for the owner to read', async () => {
    // Wednesday 17 June 2026: last week is Monday 8 June to Sunday 14 June.
    const now = new Date('2026-06-17T10:00:00Z');
    const insert = (userId: number, projectId: number, iso: string, minutes: number, rate: number) =>
      pool.query(
        `insert into entries (studio_id, user_id, project_id, started_at, ended_at, minutes, rate_cents, note)
         values ($1, $2, $3, $4, $5, $6, $7, '')`,
        [fx.studioId, userId, projectId, new Date(iso), new Date(new Date(iso).getTime() + minutes * 60000), minutes, rate],
      );
    // Last week: 2h for Member Two on Project A at £60/h, 1h for Owner One at £80/h.
    await insert(fx.member.id, fx.projectA, '2026-06-09T08:00:00Z', 120, 6000);
    await insert(fx.owner.id, fx.projectA, '2026-06-10T08:00:00Z', 60, 8000);
    // This week must not be counted in last week's mail.
    await insert(fx.member.id, fx.projectA, '2026-06-16T08:00:00Z', 300, 6000);

    const first = await runMaintenance(pool, now);
    expect(first.summariesWritten).toBe(1);
    const mails = await pool.query('select * from mails where studio_id = $1 order by id', [fx.studioId]);
    expect(mails.rows).toHaveLength(1);
    const mail = mails.rows[0];
    expect(mail.kind).toBe('weekly_summary');
    expect(String(mail.week_start)).toBe('2026-06-08');
    expect(mail.to_email).toBe('owner@test.example');
    expect(mail.subject).toMatch(/Weekly summary/i);
    expect(mail.subject).toMatch(/8 Jun/);
    expect(mail.body).toContain('Total tracked: 3h (2 entries)');
    expect(mail.body).toContain('Value of that time: £200.00');
    expect(mail.body).toContain('Member Two: 2h');
    expect(mail.body).toContain('Owner One: 1h');
    expect(mail.body).toContain('Project A: 3h');

    // Running again in the same week does not write a second mail.
    const second = await runMaintenance(pool, new Date('2026-06-19T10:00:00Z'));
    expect(second.summariesWritten).toBe(0);
    expect((await pool.query('select count(*)::int as n from mails where studio_id = $1', [fx.studioId])).rows[0].n).toBe(1);

    // A week later, a mail for the week of 15 June is written.
    const third = await runMaintenance(pool, new Date('2026-06-24T10:00:00Z'));
    expect(third.summariesWritten).toBe(1);
    const all = await pool.query('select * from mails where studio_id = $1 order by id', [fx.studioId]);
    expect(all.rows).toHaveLength(2);
    expect(String(all.rows[1].week_start)).toBe('2026-06-15');
    expect(all.rows[1].body).toContain('Total tracked: 5h (1 entry)');
  });
});

describe('sample data', () => {
  it('fills an empty database with the studio and leaves a second start unchanged', async () => {
    const localPool = createPool(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:55432/quillmark_test');
    try {
      await resetDb();
      const now = new Date('2026-06-15T10:00:00Z');
      const seeded = await seedIfEmpty(localPool, now);
      expect(seeded).toBe(true);

      const count = async (table: string) =>
        Number((await localPool.query(`select count(*)::int as n from ${table}`)).rows[0].n);
      expect(await count('studios')).toBe(1);
      expect(await count('users')).toBe(6);
      expect(await count('clients')).toBe(8);
      expect(await count('projects')).toBe(20);
      expect(await count('invoices')).toBe(12);
      const entries = await count('entries');
      expect(entries).toBeGreaterThanOrEqual(2400);
      expect(entries).toBeLessThanOrEqual(2600);

      // Dates are relative to the start date, not fixed.
      const range = (await localPool.query('select min(started_at) as lo, max(ended_at) as hi from entries')).rows[0];
      expect(new Date(range.hi).getTime()).toBeLessThanOrEqual(now.getTime() + 3600 * 1000);
      expect(new Date(range.lo).getTime()).toBeLessThan(now.getTime());
      // Some entries cross midnight.
      const overnight = await localPool.query(
        `select count(*)::int as n from entries where (started_at at time zone 'Europe/London')::date
           <> ((ended_at - interval '1 second') at time zone 'Europe/London')::date`,
      );
      expect(overnight.rows[0].n).toBeGreaterThan(0);
      // Invoices span paid, sent and late, and every invoiced entry is on exactly one invoice.
      const statuses = (await localPool.query('select status, count(*)::int as n from invoices group by status')).rows;
      const byStatus = Object.fromEntries(statuses.map((r) => [r.status, r.n]));
      expect(byStatus.paid).toBeGreaterThan(0);
      expect(byStatus.sent).toBeGreaterThan(0);
      expect(byStatus.late).toBeGreaterThan(0);
      const items = await count('invoice_items');
      const invoicedEntries = Number(
        (await localPool.query('select count(*)::int as n from entries where invoice_id is not null')).rows[0].n,
      );
      expect(items).toBe(invoicedEntries);

      // Sign in with the seeded owner using SEED_PASSWORD (default letmein-please).
      const ownerHash = (await localPool.query(`select password_hash from users where email = 'mara@quillmark.example'`)).rows[0].password_hash;
      expect(ownerHash.startsWith('scrypt$')).toBe(true);
      expect(TEST_PASSWORD).toBe('letmein-please');

      // Second run: nothing changes.
      const again = await seedIfEmpty(localPool, new Date('2026-09-01T10:00:00Z'));
      expect(again).toBe(false);
      expect(await count('entries')).toBe(entries);
      expect(await count('invoices')).toBe(12);
      expect(await count('users')).toBe(6);
    } finally {
      await localPool.end();
    }
  });
});
