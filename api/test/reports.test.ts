import { describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { buildWorkloadReport } from '../src/reports.js';

const studio = {
  id: 1,
  name: 'Test Studio',
  currency: 'GBP' as const,
  weekStart: 1,
  timezone: 'Europe/London',
  paymentTermsDays: 14,
};

interface EntryRow {
  id: number;
  user_id: number;
  project_id: number;
  minutes: number;
  rate_cents: number;
  started_at: string;
}

describe('workload report', () => {
  it('builds project and person totals in a single database query', async () => {
    const users = new Map([
      [1, { id: 1, name: 'Owner One', active: true }],
      [2, { id: 2, name: 'Member Two', active: true }],
      [3, { id: 3, name: 'Member Three', active: false }],
    ]);
    const clients = new Map([
      [10, { id: 10, name: 'Client A' }],
      [20, { id: 20, name: 'Client B' }],
    ]);
    const projects = new Map([
      [100, { id: 100, name: 'Project A', client_id: 10 }],
      [200, { id: 200, name: 'Project B', client_id: 20 }],
    ]);
    const entries: EntryRow[] = [
      { id: 1, user_id: 1, project_id: 100, minutes: 60, rate_cents: 8000, started_at: '2026-06-15T09:00:00Z' },
      { id: 2, user_id: 2, project_id: 100, minutes: 90, rate_cents: 6000, started_at: '2026-06-16T09:00:00Z' },
      { id: 3, user_id: 2, project_id: 200, minutes: 30, rate_cents: 6000, started_at: '2026-06-17T09:00:00Z' },
      { id: 4, user_id: 3, project_id: 200, minutes: 60, rate_cents: 5000, started_at: '2026-06-18T09:00:00Z' },
    ];

    let queries = 0;
    const fakeDb = {
      query: async (text: string, params: unknown[] = []) => {
        queries += 1;
        const sql = text.replace(/\s+/g, ' ').trim().toLowerCase();

        if (sql.includes('sum(e.minutes)')) {
          if (sql.includes('u.active')) {
            const minutes = entries
              .filter((e) => users.get(e.user_id)?.active)
              .reduce((sum, e) => sum + e.minutes, 0);
            return { rows: [{ minutes }] };
          }
          if (sql.includes('c.id = $2')) {
            const minutes = entries
              .filter((e) => projects.get(e.project_id)?.client_id === params[1])
              .reduce((sum, e) => sum + e.minutes, 0);
            return { rows: [{ minutes }] };
          }
        }

        if (sql.includes('join users u on u.id = e.user_id')) {
          const rows = entries
            .slice()
            .sort((a, b) => a.started_at.localeCompare(b.started_at))
            .map((e) => {
              const project = projects.get(e.project_id)!;
              const client = clients.get(project.client_id)!;
              const user = users.get(e.user_id)!;
              return {
                ...e,
                user_name: user.name,
                user_active: user.active,
                project_name: project.name,
                client_id: client.id,
                client_name: client.name,
              };
            });
          return { rows };
        }

        if (sql.startsWith('select id, user_id, project_id, minutes, rate_cents from entries')) {
          return { rows: entries.slice().sort((a, b) => a.started_at.localeCompare(b.started_at)) };
        }
        if (sql.startsWith('select id, name, client_id from projects where id = $1')) {
          const project = projects.get(params[0] as number);
          return { rows: project ? [project] : [] };
        }
        if (sql.startsWith('select id, name from clients where id = $1')) {
          const client = clients.get(params[0] as number);
          return { rows: client ? [client] : [] };
        }
        if (sql.startsWith('select id, name from users where id = $1')) {
          const user = users.get(params[0] as number);
          return { rows: user ? [user] : [] };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
    } as unknown as Db;

    const report = await buildWorkloadReport(fakeDb, studio);

    expect(queries).toBe(1);
    expect(report.totalMinutes).toBe(240);
    expect(report.totalCents).toBe(25000);
    expect(report.projects.map((p) => p.name)).toEqual(['Project A', 'Project B']);

    const [projectA, projectB] = report.projects;
    expect(projectA).toMatchObject({ minutes: 150, amountCents: 17000, sharePct: 83.3, clientSharePct: 100 });
    expect(projectA!.people.map((p) => [p.name, p.minutes, p.amountCents, p.sharePct])).toEqual([
      ['Member Two', 90, 9000, 60],
      ['Owner One', 60, 8000, 40],
    ]);
    expect(projectB).toMatchObject({ minutes: 90, amountCents: 8000, sharePct: 50, clientSharePct: 100 });
    expect(projectB!.people.map((p) => [p.name, p.minutes, p.amountCents, p.sharePct])).toEqual([
      ['Member Three', 60, 5000, 66.7],
      ['Member Two', 30, 3000, 33.3],
    ]);
  });
});
