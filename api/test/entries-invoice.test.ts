import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, insertEntry, pool, seedFixture, startServer, type Fixture } from './helpers.js';

let server: { url: string; close: () => Promise<void> };
let fx: Fixture;

beforeAll(async () => {
  server = await startServer(pool);
});
afterAll(async () => {
  await server.close();
  await pool.end();
});
beforeEach(async () => {
  fx = await seedFixture();
});

describe('rates and money', () => {
  it('keeps the rate of the day of the entry when the hourly rate changes later', async () => {
    const member = new Client(server.url);
    await member.login('member@test.example');
    const owner = new Client(server.url);
    await owner.login('owner@test.example');

    const first = await member.post('/api/entries', {
      projectId: fx.projectA,
      date: '2026-06-15',
      startTime: '09:00',
      minutes: 90,
      note: 'Old rate',
    });
    expect(first.status).toBe(201);
    expect(first.data.entry.rateCents).toBe(6000);
    expect(first.data.entry.amountCents).toBe(9000); // 1.5h * £60

    // The owner raises the member's rate.
    const raised = await owner.patch(`/api/team/${fx.member.id}`, { hourlyRateCents: 7500 });
    expect(raised.status).toBe(200);

    const second = await member.post('/api/entries', {
      projectId: fx.projectA,
      date: '2026-06-16',
      startTime: '09:00',
      minutes: 60,
      note: 'New rate',
    });
    expect(second.data.entry.rateCents).toBe(7500);
    expect(second.data.entry.amountCents).toBe(7500);

    // The first entry still carries the old rate and value.
    const list = await owner.get(`/api/projects/${fx.projectA}/entries?pageSize=25`);
    const old = list.data.items.find((i: any) => i.id === first.data.entry.id);
    expect(old.rateCents).toBe(6000);
    expect(old.amountCents).toBe(9000);

    // And editing its minutes re-values it at the stored rate, not the new one.
    const edited = await member.patch(`/api/entries/${first.data.entry.id}`, { minutes: 60 });
    expect(edited.data.entry.amountCents).toBe(6000);
    expect(edited.data.entry.rateCents).toBe(6000);
  });
});

describe('who sees whose hours', () => {
  it('shows members only their own hours and owners everyone’s', async () => {
    await insertEntry(fx, {
      userId: fx.member.id,
      projectId: fx.projectA,
      startedAt: new Date('2026-06-15T08:00:00Z'),
      minutes: 120,
      rateCents: 6000,
      note: 'member work',
    });
    await insertEntry(fx, {
      userId: fx.member2.id,
      projectId: fx.projectA,
      startedAt: new Date('2026-06-15T08:00:00Z'),
      minutes: 60,
      rateCents: 5000,
      note: 'member2 work',
    });
    await insertEntry(fx, {
      userId: fx.owner.id,
      projectId: fx.projectA,
      startedAt: new Date('2026-06-15T08:00:00Z'),
      minutes: 30,
      rateCents: 8000,
      note: 'owner work',
    });

    const member = new Client(server.url);
    await member.login('member@test.example');
    const owner = new Client(server.url);
    await owner.login('owner@test.example');

    const memberView = await member.get(`/api/projects/${fx.projectA}`);
    expect(memberView.status).toBe(200);
    expect(memberView.data.scope).toBe('own');
    expect(memberView.data.usedMinutes).toBe(120);
    expect(memberView.data.byPerson).toBeNull();

    const memberEntries = await member.get(`/api/projects/${fx.projectA}/entries`);
    expect(memberEntries.data.total).toBe(1);
    expect(memberEntries.data.items[0].userName).toBe('Member Two');

    const memberList = await member.get('/api/projects');
    const aForMember = memberList.data.projects.find((p: any) => p.id === fx.projectA);
    expect(aForMember.usedMinutes).toBe(120);

    const ownerView = await owner.get(`/api/projects/${fx.projectA}`);
    expect(ownerView.data.scope).toBe('studio');
    expect(ownerView.data.usedMinutes).toBe(210);
    const byPerson = Object.fromEntries(ownerView.data.byPerson.map((p: any) => [p.name, p.minutes]));
    expect(byPerson['Member Two']).toBe(120);
    expect(byPerson['Member Three']).toBe(60);
    expect(byPerson['Owner One']).toBe(30);

    const ownerEntries = await owner.get(`/api/projects/${fx.projectA}/entries`);
    expect(ownerEntries.data.total).toBe(3);
    expect(ownerEntries.data.items.reduce((s: number, i: any) => s + i.amountCents, 0)).toBe(12000 + 5000 + 4000);

    // A member cannot reach owner pages, nor touch someone else's entry.
    expect((await member.get('/api/clients')).status).toBe(403);
    expect((await member.get('/api/invoices')).status).toBe(403);
    expect((await member.get('/api/team')).status).toBe(403);
    const others = await pool.query(`select id from entries where user_id <> $1 limit 1`, [fx.member.id]);
    expect((await member.patch(`/api/entries/${others.rows[0].id}`, { note: 'nope' })).status).toBe(404);
    expect((await member.del(`/api/entries/${others.rows[0].id}`)).status).toBe(404);
  });
});

describe('invoices', () => {
  async function seedBillableTime() {
    const june = (day: number, hour = 8) => new Date(`2026-06-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`);
    const memberEntry = await insertEntry(fx, {
      userId: fx.member.id,
      projectId: fx.projectA,
      startedAt: june(10),
      minutes: 90,
      rateCents: 6000,
      note: 'Brand work',
    });
    const ownerEntry = await insertEntry(fx, {
      userId: fx.owner.id,
      projectId: fx.projectA,
      startedAt: june(12),
      minutes: 60,
      rateCents: 8000,
      note: 'Review',
    });
    const mayEntry = await insertEntry(fx, {
      userId: fx.member.id,
      projectId: fx.projectA,
      startedAt: new Date('2026-05-20T08:00:00Z'),
      minutes: 60,
      rateCents: 6000,
    });
    const otherClientEntry = await insertEntry(fx, {
      userId: fx.member.id,
      projectId: fx.projectB,
      startedAt: june(11),
      minutes: 100,
      rateCents: 6000,
    });
    return { memberEntry, ownerEntry, mayEntry, otherClientEntry };
  }

  it('makes an invoice from unbilled entries of one client and month, then locks those entries', async () => {
    const { memberEntry, ownerEntry, mayEntry, otherClientEntry } = await seedBillableTime();
    const owner = new Client(server.url);
    await owner.login('owner@test.example');
    const member = new Client(server.url);
    await member.login('member@test.example');

    const preview = await owner.get(`/api/invoices/preview?clientId=${fx.clientA}&month=2026-06`);
    expect(preview.status).toBe(200);
    expect(preview.data.entries).toHaveLength(2);
    expect(preview.data.totalMinutes).toBe(150);
    expect(preview.data.totalCents).toBe(17000); // 90m * £60 + 60m * £80

    const created = await owner.post('/api/invoices', { clientId: fx.clientA, month: '2026-06' });
    expect(created.status).toBe(201);
    const invoiceId = created.data.invoice.id;
    expect(created.data.invoice.number).toMatch(/^INV-\d{4}-\d{4}$/);

    const detail = await owner.get(`/api/invoices/${invoiceId}`);
    expect(detail.status).toBe(200);
    expect(detail.data.invoice.status).toBe('sent');
    expect(detail.data.invoice.totalCents).toBe(17000);
    expect(detail.data.invoice.currency).toBe('GBP');
    expect(detail.data.items).toHaveLength(2);
    expect(detail.data.items.map((i: any) => i.amountCents).sort()).toEqual([8000, 9000]);
    expect(detail.data.items.map((i: any) => i.date).sort()).toEqual(['2026-06-10', '2026-06-12']);

    // The entries are now marked as invoiced.
    const rows = await pool.query('select id, invoice_id from entries where invoice_id = $1 order by id', [invoiceId]);
    expect(rows.rows.map((r) => Number(r.id))).toEqual([memberEntry, ownerEntry]);

    // An entry on an invoice cannot be changed or deleted, by the member or the owner.
    for (const who of [member, owner]) {
      const patch = await who.patch(`/api/entries/${memberEntry}`, { note: 'changed', minutes: 10 });
      expect(patch.status).toBe(409);
      expect(patch.data.error).toMatch(/on an invoice/i);
      const del = await who.del(`/api/entries/${memberEntry}`);
      expect(del.status).toBe(409);
      expect(del.data.error).toMatch(/on an invoice/i);
    }
    // Even a direct SQL update is stopped by the database.
    await expect(pool.query('update entries set note = $1 where id = $2', ['direct', memberEntry])).rejects.toThrow(/invoice/i);

    // Other months and other clients are untouched.
    const again = await owner.post('/api/invoices', { clientId: fx.clientA, month: '2026-06' });
    expect(again.status).toBe(400);
    expect(again.data.error).toMatch(/no unbilled time/i);
    const mayPreview = await owner.get(`/api/invoices/preview?clientId=${fx.clientA}&month=2026-05`);
    expect(mayPreview.data.entries.map((e: any) => e.id)).toEqual([mayEntry]);
    const clientBPreview = await owner.get(`/api/invoices/preview?clientId=${fx.clientB}&month=2026-06`);
    expect(clientBPreview.data.entries.map((e: any) => e.id)).toEqual([otherClientEntry]);

    // Mark as paid; paid invoices cannot be changed again.
    const paid = await owner.patch(`/api/invoices/${invoiceId}`, { status: 'paid' });
    expect(paid.status).toBe(200);
    const afterPaid = await owner.get(`/api/invoices/${invoiceId}`);
    expect(afterPaid.data.invoice.status).toBe('paid');
    expect(afterPaid.data.invoice.paidAt).not.toBeNull();
    expect((await owner.patch(`/api/invoices/${invoiceId}`, { status: 'paid' })).status).toBe(409);

    const list = await owner.get('/api/invoices');
    expect(list.data.invoices).toHaveLength(1);
    expect(list.data.invoices[0].clientName).toBe('Client A');
    expect(list.data.invoices[0].totalCents).toBe(17000);
  });

  it('refuses an invoice when the month has no unbilled time, and a member cannot make one', async () => {
    const owner = new Client(server.url);
    await owner.login('owner@test.example');
    const empty = await owner.post('/api/invoices', { clientId: fx.clientA, month: '2026-06' });
    expect(empty.status).toBe(400);
    expect(empty.data.error).toMatch(/no unbilled time/i);
    expect((await owner.post('/api/invoices', { clientId: fx.clientA, month: 'June' })).status).toBe(400);

    const member = new Client(server.url);
    await member.login('member@test.example');
    expect((await member.post('/api/invoices', { clientId: fx.clientA, month: '2026-06' })).status).toBe(403);
  });
});

describe('team and settings', () => {
  it('lets owners change currency, week start and rates; members cannot; the last owner stays', async () => {
    const member = new Client(server.url);
    await member.login('member@test.example');
    const owner = new Client(server.url);
    await owner.login('owner@test.example');

    expect((await member.patch('/api/settings', { currency: 'EUR' })).status).toBe(403);
    expect((await member.post('/api/team', { name: 'X', email: 'x@test.example', role: 'member', hourlyRateCents: 100, password: 'longenough' })).status).toBe(403);

    const updated = await owner.patch('/api/settings', {
      studioName: 'Renamed Studio',
      currency: 'EUR',
      weekStart: 0,
      rates: [{ userId: fx.member.id, hourlyRateCents: 7000 }],
    });
    expect(updated.status).toBe(200);
    const me = await member.get('/api/me');
    expect(me.data.studio.name).toBe('Renamed Studio');
    expect(me.data.studio.currency).toBe('EUR');
    expect(me.data.studio.weekStart).toBe(0);
    expect(me.data.user.hourlyRateCents).toBe(7000);

    const memberSettings = await member.get('/api/settings');
    expect(memberSettings.data.canEdit).toBe(false);
    expect(memberSettings.data.people).toHaveLength(1);
    expect(memberSettings.data.people[0].id).toBe(fx.member.id);

    // New entries use the new rate; new invoices use the new currency.
    const entry = await member.post('/api/entries', { projectId: fx.projectA, date: '2026-06-15', startTime: '09:00', minutes: 60 });
    expect(entry.data.entry.rateCents).toBe(7000);
    const inv = await owner.post('/api/invoices', { clientId: fx.clientA, month: '2026-06' });
    expect(inv.status).toBe(201);
    const detail = await owner.get(`/api/invoices/${inv.data.invoice.id}`);
    expect(detail.data.invoice.currency).toBe('EUR');
    expect(detail.data.invoice.totalCents).toBe(7000);

    // The only owner cannot be demoted; another owner can be added and then the first may step down.
    expect((await owner.patch(`/api/team/${fx.owner.id}`, { role: 'member' })).status).toBe(409);
    const added = await owner.post('/api/team', {
      name: 'New Owner',
      email: 'new@test.example',
      role: 'owner',
      hourlyRateCents: 9000,
      password: 'a-good-password',
    });
    expect(added.status).toBe(201);
    expect((await owner.post('/api/team', { name: 'Dup', email: 'new@test.example', role: 'member', hourlyRateCents: 1, password: 'a-good-password' })).status).toBe(409);
    const newcomer = new Client(server.url);
    expect((await newcomer.login('new@test.example', 'a-good-password')).status).toBe(200);
    expect((await owner.patch(`/api/team/${fx.owner.id}`, { role: 'member' })).status).toBe(200);
  });
});

describe('paging', () => {
  it('pages a list of 2,000 entries in the database and answers quickly', async () => {
    await pool.query(
      `insert into entries (studio_id, user_id, project_id, started_at, ended_at, minutes, note, rate_cents)
       select $1::int,
              case when g % 2 = 0 then $2::int else $3::int end,
              $4::int,
              timestamptz '2026-01-01 09:00:00+00' + (g * interval '37 minutes'),
              timestamptz '2026-01-01 09:00:00+00' + (g * interval '37 minutes') + interval '30 minutes',
              30,
              'Bulk entry ' || g,
              case when g % 2 = 0 then 6000 else 8000 end
         from generate_series(1, 2000) as g`,
      [fx.studioId, fx.member.id, fx.owner.id, fx.projectA],
    );

    const owner = new Client(server.url);
    await owner.login('owner@test.example');

    const started = performance.now();
    const page2 = await owner.get(`/api/projects/${fx.projectA}/entries?page=2&pageSize=25`);
    const elapsed = performance.now() - started;

    expect(page2.status).toBe(200);
    expect(page2.data.total).toBe(2000);
    expect(page2.data.page).toBe(2);
    expect(page2.data.pageSize).toBe(25);
    expect(page2.data.totalPages).toBe(80);
    expect(page2.data.items).toHaveLength(25);
    // Newest first: page 1 holds the newest 25, so page 2 starts at the 26th newest.
    expect(page2.data.items[0].note).toBe('Bulk entry 1975');
    expect(page2.data.items[24].note).toBe('Bulk entry 1951');
    expect(elapsed).toBeLessThan(1500);

    const lastPage = await owner.get(`/api/projects/${fx.projectA}/entries?page=80&pageSize=25`);
    expect(lastPage.data.items).toHaveLength(25);
    expect(lastPage.data.items[24].note).toBe('Bulk entry 1');

    // Filtering by person is also paged.
    const filtered = await owner.get(`/api/projects/${fx.projectA}/entries?page=1&pageSize=25&userId=${fx.member.id}`);
    expect(filtered.data.total).toBe(1000);
    expect(filtered.data.items.every((i: any) => i.userId === fx.member.id)).toBe(true);
  });
});
