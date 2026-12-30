import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { createPool, hashPassword, migrate, type Db } from '../src/db.js';

export const TEST_PASSWORD = 'letmein-please';

export const pool: Db = createPool(
  process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:55432/quillmark_test',
);

export async function resetDb(): Promise<void> {
  await migrate(pool);
  await pool.query('truncate studios cascade');
}

export interface Fixture {
  studioId: number;
  owner: { id: number; email: string; name: string };
  member: { id: number; email: string; name: string };
  member2: { id: number; email: string; name: string };
  clientA: number;
  clientB: number;
  projectA: number;
  projectB: number;
}

export async function seedFixture(): Promise<Fixture> {
  await resetDb();
  const password = hashPassword(TEST_PASSWORD);
  const studio = await pool.query(
    `insert into studios (name, currency, week_start, timezone) values ('Test Studio', 'GBP', 1, 'Europe/London') returning id`,
  );
  const studioId: number = studio.rows[0].id;

  async function addUser(name: string, email: string, role: 'owner' | 'member', rate: number) {
    const r = await pool.query(
      `insert into users (studio_id, name, email, password_hash, role, hourly_rate_cents)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [studioId, name, email, password, role, rate],
    );
    return { id: r.rows[0].id as number, email, name };
  }
  const owner = await addUser('Owner One', 'owner@test.example', 'owner', 8000);
  const member = await addUser('Member Two', 'member@test.example', 'member', 6000);
  const member2 = await addUser('Member Three', 'member2@test.example', 'member', 5000);

  async function addClient(name: string) {
    const r = await pool.query(
      `insert into clients (studio_id, name, contact_name, email) values ($1, $2, 'Contact', 'client@test.example') returning id`,
      [studioId, name],
    );
    return r.rows[0].id as number;
  }
  const clientA = await addClient('Client A');
  const clientB = await addClient('Client B');

  async function addProject(clientId: number, name: string, budget: number, members: number[]) {
    const r = await pool.query(
      `insert into projects (studio_id, client_id, name, code, budget_hours) values ($1, $2, $3, 'T-1', $4) returning id`,
      [studioId, clientId, name, budget],
    );
    for (const uid of members) {
      await pool.query('insert into project_members (project_id, user_id) values ($1, $2)', [r.rows[0].id, uid]);
    }
    return r.rows[0].id as number;
  }
  const projectA = await addProject(clientA, 'Project A', 100, [owner.id, member.id]);
  const projectB = await addProject(clientB, 'Project B', 50, [member.id, member2.id]);

  return { studioId, owner, member, member2, clientA, clientB, projectA, projectB };
}

export async function insertEntry(
  fx: Fixture,
  opts: {
    userId: number;
    projectId: number;
    startedAt: Date;
    minutes: number;
    rateCents: number;
    note?: string;
    running?: boolean;
    invoiceId?: number | null;
  },
): Promise<number> {
  const endedAt = opts.running ? null : new Date(opts.startedAt.getTime() + opts.minutes * 60000);
  const r = await pool.query(
    `insert into entries (studio_id, user_id, project_id, started_at, ended_at, minutes, note, rate_cents, invoice_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [
      fx.studioId,
      opts.userId,
      opts.projectId,
      opts.startedAt,
      endedAt,
      opts.running ? null : opts.minutes,
      opts.note ?? '',
      opts.rateCents,
      opts.invoiceId ?? null,
    ],
  );
  return Number(r.rows[0].id);
}

export async function startServer(db: Db) {
  const app = createApp(db);
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export class Client {
  cookie = '';
  constructor(private base: string) {}

  async req(method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of setCookies) {
      const pair = c.split(';')[0]!;
      if (pair.startsWith('qm_session=')) {
        this.cookie = pair.endsWith('=') ? '' : pair;
      }
    }
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }
  get(path: string) {
    return this.req('GET', path);
  }
  post(path: string, body: unknown = {}) {
    return this.req('POST', path, body);
  }
  patch(path: string, body: unknown = {}) {
    return this.req('PATCH', path, body);
  }
  del(path: string) {
    return this.req('DELETE', path);
  }
  login(email: string, password: string = TEST_PASSWORD) {
    return this.post('/api/auth/login', { email, password });
  }
}
