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

describe('sign in and sessions', () => {
  it('signs in with email and password and refuses a wrong password', async () => {
    const anon = new Client(server.url);
    expect((await anon.get('/api/today')).status).toBe(401);
    expect((await anon.get('/api/me')).data.user).toBeNull();

    const wrong = await anon.login('owner@test.example', 'not-the-password');
    expect(wrong.status).toBe(401);
    expect(wrong.data.error).toMatch(/do not match/i);

    const owner = new Client(server.url);
    const ok = await owner.login('OWNER@test.example');
    expect(ok.status).toBe(200);
    expect(ok.data.user.role).toBe('owner');
    expect(ok.data.studio.currency).toBe('GBP');

    const me = await owner.get('/api/me');
    expect(me.data.user.email).toBe('owner@test.example');
    expect(me.data.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    await owner.post('/api/auth/logout');
    expect((await owner.get('/api/me')).data.user).toBeNull();
  });
});

describe('timers', () => {
  it('allows one running timer per person and rounds the stopped time to minutes', async () => {
    const member = new Client(server.url);
    await member.login('member@test.example');
    const owner = new Client(server.url);
    await owner.login('owner@test.example');

    const started = await member.post('/api/entries/start', { projectId: fx.projectA, note: 'Sketching' });
    expect(started.status).toBe(201);
    expect(started.data.entry.running).toBe(true);
    expect(started.data.entry.rateCents).toBe(6000);

    // Same person, second timer: refused.
    const second = await member.post('/api/entries/start', { projectId: fx.projectA });
    expect(second.status).toBe(409);
    expect(second.data.error).toMatch(/already have a timer running/i);

    // Someone else can run their own timer at the same time.
    const other = await owner.post('/api/entries/start', { projectId: fx.projectA });
    expect(other.status).toBe(201);

    // Pretend the member's timer started 95 seconds ago: stopping should round to 2 minutes.
    await pool.query(`update entries set started_at = now() - interval '95 seconds' where id = $1`, [
      started.data.entry.id,
    ]);
    const stopped = await member.post(`/api/entries/${started.data.entry.id}/stop`);
    expect(stopped.status).toBe(200);
    expect(stopped.data.entry.running).toBe(false);
    expect(stopped.data.entry.minutes).toBe(2);
    expect(stopped.data.entry.amountCents).toBe(200); // 2 min at £60/h = £2.00

    // Stopping again is refused.
    expect((await member.post(`/api/entries/${started.data.entry.id}/stop`)).status).toBe(409);

    // There is a database-level guarantee too: the owner still has a running timer.
    await expect(
      pool.query(
        `insert into entries (studio_id, user_id, project_id, started_at, rate_cents)
         values ($1, $2, $3, now(), 0)`,
        [fx.studioId, fx.owner.id, fx.projectA],
      ),
    ).rejects.toThrow();
  });

  it('walks the main path: start a timer, see it running on Today, stop it, edit it, delete it', async () => {
    const member = new Client(server.url);
    await member.login('member@test.example');

    const started = await member.post('/api/entries/start', { projectId: fx.projectA, note: 'Main path' });
    expect(started.status).toBe(201);

    const todayRunning = await member.get('/api/today');
    expect(todayRunning.status).toBe(200);
    expect(todayRunning.data.running.id).toBe(started.data.entry.id);
    expect(todayRunning.data.running.projectName).toBe('Project A');
    expect(todayRunning.data.entries).toHaveLength(1);

    const stopped = await member.post(`/api/entries/${started.data.entry.id}/stop`);
    expect(stopped.status).toBe(200);
    expect(stopped.data.entry.minutes).toBe(1);

    const todayAfter = await member.get('/api/today');
    expect(todayAfter.data.running).toBeNull();
    expect(todayAfter.data.entries[0].minutesToday).toBe(1);
    expect(todayAfter.data.totalMinutesToday).toBe(1);

    const edited = await member.patch(`/api/entries/${started.data.entry.id}`, { minutes: 90, note: 'Edited note' });
    expect(edited.status).toBe(200);
    expect(edited.data.entry.minutes).toBe(90);
    expect(edited.data.entry.amountCents).toBe(9000);

    const afterEdit = await member.get('/api/today');
    expect(afterEdit.data.totalMinutesToday).toBe(90);

    const removed = await member.del(`/api/entries/${started.data.entry.id}`);
    expect(removed.status).toBe(200);
    const dbRow = await pool.query('select count(*)::int as n from entries where id = $1', [started.data.entry.id]);
    expect(dbRow.rows[0].n).toBe(0);
  });
});

describe('week grid and entries across midnight', () => {
  it('puts the minutes of an overnight entry on the days they belong to', async () => {
    // Monday 15 June 2026, Europe/London (BST): 23:30 -> 01:00 next day is 30 + 60 minutes.
    await insertEntry(fx, {
      userId: fx.member.id,
      projectId: fx.projectA,
      startedAt: new Date('2026-06-15T22:30:00Z'),
      minutes: 90,
      rateCents: 6000,
      note: 'Late finish',
    });
    await insertEntry(fx, {
      userId: fx.member.id,
      projectId: fx.projectB,
      startedAt: new Date('2026-06-15T08:00:00Z'),
      minutes: 60,
      rateCents: 6000,
    });

    const owner = new Client(server.url);
    await owner.login('owner@test.example');
    const week = await owner.get(`/api/week?start=2026-06-15&userId=${fx.member.id}`);
    expect(week.status).toBe(200);
    expect(week.data.weekStart).toBe('2026-06-15');
    expect(week.data.days).toHaveLength(7);
    expect(week.data.dayTotals['2026-06-15']).toBe(90); // 60 + 30
    expect(week.data.dayTotals['2026-06-16']).toBe(60);
    expect(week.data.totalMinutes).toBe(150);

    const projA = week.data.projects.find((p: any) => p.id === fx.projectA);
    expect(projA.cells['2026-06-15'].minutes).toBe(30);
    expect(projA.cells['2026-06-16'].minutes).toBe(60);
    expect(projA.cells['2026-06-16'].entries[0].invoiced).toBe(false);

    // Adding time from the grid for a chosen person lands on the right day.
    const added = await owner.post('/api/entries', {
      projectId: fx.projectA,
      userId: fx.member.id,
      date: '2026-06-17',
      startTime: '10:00',
      minutes: 45,
      note: 'Grid add',
    });
    expect(added.status).toBe(201);
    const week2 = await owner.get(`/api/week?start=2026-06-15&userId=${fx.member.id}`);
    expect(week2.data.dayTotals['2026-06-17']).toBe(45);
  });
});
