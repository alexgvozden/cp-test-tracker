import type { Db } from './db.js';
import { hashPassword } from './db.js';
import { addDays, localDate, localDateTimeToUtc, weekStartDate } from './time.js';
import { createInvoiceForClientMonth } from './services.js';

/** Small deterministic PRNG so the sample studio looks the same for a given start date. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PEOPLE = [
  { name: 'Mara Ellison', email: 'mara@quillmark.example', role: 'owner', rate: 9500 },
  { name: 'Theo Nakamura', email: 'theo@quillmark.example', role: 'member', rate: 7000 },
  { name: 'Priya Shah', email: 'priya@quillmark.example', role: 'member', rate: 6500 },
  { name: 'Callum Reid', email: 'callum@quillmark.example', role: 'member', rate: 6000 },
  { name: 'Sofia Marchetti', email: 'sofia@quillmark.example', role: 'member', rate: 7500 },
  { name: 'Jonah Adeyemi', email: 'jonah@quillmark.example', role: 'member', rate: 5500 },
] as const;

const CLIENTS = [
  { name: 'Alder & Finch Coffee Roasters', contact: 'Hattie Coleman', email: 'hattie@alderfinch.example', phone: '01632 960114', address: '14 Kiln Yard, Bristol BS1 4QT' },
  { name: 'Bracken Hill Books', contact: 'Oliver Pryce', email: 'oliver@brackenhillbooks.example', phone: '01632 960227', address: '3 Market Row, Bath BA1 1LN' },
  { name: 'Cove Lane Dental', contact: 'Dr Amara Okafor', email: 'amara@covelanedental.example', phone: '01632 960331', address: '52 Cove Lane, Exeter EX2 8HB' },
  { name: 'Dunmore Ceramics', contact: 'Ewan Dunmore', email: 'ewan@dunmoreceramics.example', phone: '07700 900412', address: 'The Old Pottery, Cardigan SA43 1EL' },
  { name: 'Elmsworth Gallery', contact: 'Ruth Aldridge', email: 'ruth@elmsworthgallery.example', phone: '01632 960548', address: '9 Chapel Street, Cardiff CF10 2DP' },
  { name: 'Fern & Fable Bakery', contact: 'Noor Haddad', email: 'noor@fernandfable.example', phone: '07700 900663', address: '21 Bridge Street, Frome BA11 1AR' },
  { name: 'Gorseway Outdoor Co.', contact: 'Tomasz Wilk', email: 'tomasz@gorsewayoutdoor.example', phone: '01632 960772', address: 'Unit 6, Moor Park, Plymouth PL4 0RN' },
  { name: 'Harbour Light Hotel', contact: 'Colette Vane', email: 'colette@harbourlighthotel.example', phone: '01632 960885', address: '1 Quay Parade, Falmouth TR11 3QT' },
] as const;

const PROJECTS: { client: number; name: string; code: string; budget: number; team: number[] }[] = [
  { client: 0, name: 'Brand refresh and packaging', code: 'AF-01', budget: 120, team: [0, 1, 4] },
  { client: 0, name: 'Cafe signage and menus', code: 'AF-02', budget: 40, team: [2, 3] },
  { client: 1, name: 'Bookshop identity', code: 'BH-01', budget: 80, team: [0, 4, 5] },
  { client: 1, name: 'Autumn events programme', code: 'BH-02', budget: 35, team: [1, 3] },
  { client: 1, name: 'Reading room wayfinding', code: 'BH-03', budget: 30, team: [2, 5] },
  { client: 2, name: 'Practice rebrand', code: 'CL-01', budget: 90, team: [0, 2, 4] },
  { client: 2, name: 'Patient welcome pack', code: 'CL-02', budget: 25, team: [3, 5] },
  { client: 3, name: 'Online shop design', code: 'DC-01', budget: 100, team: [1, 2, 4] },
  { client: 3, name: 'Studio photography direction', code: 'DC-02', budget: 30, team: [0, 5] },
  { client: 4, name: 'Exhibition catalogue', code: 'EG-01', budget: 70, team: [0, 3, 4] },
  { client: 4, name: 'Membership leaflet', code: 'EG-02', budget: 20, team: [2, 5] },
  { client: 4, name: 'Gallery website refresh', code: 'EG-03', budget: 60, team: [1, 2, 5] },
  { client: 5, name: 'Shopfront and window graphics', code: 'FF-01', budget: 45, team: [0, 3] },
  { client: 5, name: 'Seasonal gift boxes', code: 'FF-02', budget: 30, team: [2, 4] },
  { client: 6, name: 'Trail map and guide', code: 'GO-01', budget: 85, team: [1, 3, 5] },
  { client: 6, name: 'Trade show stand', code: 'GO-02', budget: 50, team: [0, 2, 5] },
  { client: 6, name: 'Product catalogue', code: 'GO-03', budget: 65, team: [1, 4] },
  { client: 7, name: 'Hotel brand identity', code: 'HL-01', budget: 140, team: [0, 1, 4, 5] },
  { client: 7, name: 'Restaurant menus and signage', code: 'HL-02', budget: 40, team: [2, 3] },
  { client: 7, name: 'Wedding brochure', code: 'HL-03', budget: 25, team: [3, 4] },
];

const NOTES = [
  'Concept sketches', 'Client call and notes', 'Layout revisions', 'Type and colour tests',
  'Print checks with printer', 'Image retouching', 'Feedback round', 'Final artwork prep',
  'Website build', 'Copy edits', 'Presenting options', 'Packaging dielines',
  'Photography selects', 'Motion tests', 'Production files', 'Sign-off meeting',
];

/** Fills an empty database with a believable small studio. Returns false if already seeded. */
export async function seedIfEmpty(pool: Db, now: Date = new Date()): Promise<boolean> {
  const conn = await pool.connect();
  try {
    await conn.query('select pg_advisory_lock(4815162343)');
    const existing = await conn.query<{ n: number }>('select count(*)::int as n from studios');
    if (existing.rows[0].n > 0) return false;

    const tz = 'Europe/London';
    const password = process.env.SEED_PASSWORD || 'letmein-please';
    const passwordHash = hashPassword(password);
    const rnd = mulberry32(20260401);

    await conn.query('begin');

    const studioRes = await conn.query(
      `insert into studios (name, currency, week_start, timezone) values ('Quillmark Studio', 'GBP', 1, $1) returning id`,
      [tz],
    );
    const studioId: number = studioRes.rows[0].id;

    const userIds: number[] = [];
    for (const p of PEOPLE) {
      const r = await conn.query(
        `insert into users (studio_id, name, email, password_hash, role, hourly_rate_cents)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [studioId, p.name, p.email, passwordHash, p.role, p.rate],
      );
      userIds.push(r.rows[0].id);
    }

    const clientIds: number[] = [];
    for (const c of CLIENTS) {
      const r = await conn.query(
        `insert into clients (studio_id, name, contact_name, email, phone, address)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [studioId, c.name, c.contact, c.email, c.phone, c.address],
      );
      clientIds.push(r.rows[0].id);
    }

    const projectIds: number[] = [];
    const projectTeam: number[][] = [];
    for (const p of PROJECTS) {
      const r = await conn.query(
        `insert into projects (studio_id, client_id, name, code, budget_hours) values ($1, $2, $3, $4, $5) returning id`,
        [studioId, clientIds[p.client], p.name, p.code, p.budget],
      );
      const pid: number = r.rows[0].id;
      projectIds.push(pid);
      projectTeam.push(p.team);
      for (const member of p.team) {
        await conn.query('insert into project_members (project_id, user_id) values ($1, $2)', [pid, userIds[member]]);
      }
    }

    // Person -> projects they work on.
    const personProjects: number[][] = userIds.map(() => []);
    PROJECTS.forEach((p, i) => {
      for (const m of p.team) personProjects[m].push(i);
    });

    const today = localDate(now, tz);
    const firstDay = addDays(today, -119);
    interface SeedEntry {
      userId: number;
      projectIdx: number;
      startedAt: Date;
      endedAt: Date;
      minutes: number;
      note: string;
      rate: number;
    }
    const entries: SeedEntry[] = [];

    let dayIdx = 0;
    for (let d = firstDay; d <= today; d = addDays(d, 1), dayIdx++) {
      const [y, m, dd] = d.split('-').map(Number);
      const weekday = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      for (let person = 0; person < PEOPLE.length; person++) {
        const pool = personProjects[person];
        let cursorMin = 9 * 60 + Math.floor(rnd() * 5) * 10; // 9:00 - 9:40
        const count = 4 + (rnd() < 0.85 ? 1 : 0);
        for (let k = 0; k < count; k++) {
          const projectIdx = pool[Math.floor(rnd() * pool.length)];
          const pick = rnd();
          const minutes = pick < 0.15 ? 30 : pick < 0.55 ? 60 : pick < 0.8 ? 90 : pick < 0.94 ? 120 : 180;
          const start = localDateTimeToUtc(d, `${String(Math.floor(cursorMin / 60)).padStart(2, '0')}:${String(cursorMin % 60).padStart(2, '0')}`, tz);
          const end = new Date(start.getTime() + minutes * 60000);
          if (d === today && end.getTime() > now.getTime()) break;
          entries.push({
            userId: userIds[person],
            projectIdx,
            startedAt: start,
            endedAt: end,
            minutes,
            note: NOTES[Math.floor(rnd() * NOTES.length)],
            rate: PEOPLE[person].rate,
          });
          cursorMin += minutes + 10 + Math.floor(rnd() * 3) * 15; // short gaps between entries
          if (cursorMin >= 18 * 60) break;
        }
        // Every so often someone finishes late and an entry runs past midnight.
        if (rnd() < 0.022) {
          const projectIdx = pool[Math.floor(rnd() * pool.length)];
          const minutes = 75 + Math.floor(rnd() * 4) * 15; // 75 - 120
          const start = localDateTimeToUtc(d, '23:10', tz);
          const end = new Date(start.getTime() + minutes * 60000);
          if (d !== today || end.getTime() <= now.getTime()) {
            entries.push({
              userId: userIds[person],
              projectIdx,
              startedAt: start,
              endedAt: end,
              minutes,
              note: 'Late push before deadline',
              rate: PEOPLE[person].rate,
            });
          }
        }
        if (entries.length >= 2500) break;
      }
      if (entries.length >= 2500) break;
    }

    // Batch insert entries.
    const CHUNK = 400;
    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK);
      const values: unknown[] = [];
      const tuples: string[] = [];
      chunk.forEach((e, idx) => {
        const b = idx * 8;
        tuples.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8})`);
        values.push(studioId, e.userId, projectIds[e.projectIdx], e.startedAt, e.endedAt, e.minutes, e.note, e.rate);
      });
      await conn.query(
        `insert into entries (studio_id, user_id, project_id, started_at, ended_at, minutes, note, rate_cents)
         values ${tuples.join(', ')}`,
        values,
      );
    }

    await conn.query('commit');

    // 12 invoices across the three months before this one, so this month stays ready to invoice.
    const [ty, tm] = today.split('-').map(Number);
    const monthStarts = [1, 2, 3].map((back) => {
      const dt = new Date(Date.UTC(ty, tm - 1 - back, 1));
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-01`;
    });
    const plan: { client: number; month: string; status: 'paid' | 'late' | 'sent' }[] = [
      { client: 0, month: monthStarts[2], status: 'paid' },
      { client: 1, month: monthStarts[2], status: 'paid' },
      { client: 3, month: monthStarts[2], status: 'paid' },
      { client: 7, month: monthStarts[2], status: 'paid' },
      { client: 2, month: monthStarts[1], status: 'paid' },
      { client: 4, month: monthStarts[1], status: 'paid' },
      { client: 5, month: monthStarts[1], status: 'paid' },
      { client: 6, month: monthStarts[1], status: 'late' },
      { client: 0, month: monthStarts[0], status: 'paid' },
      { client: 3, month: monthStarts[0], status: 'late' },
      { client: 7, month: monthStarts[0], status: 'sent' },
      { client: 4, month: monthStarts[0], status: 'sent' },
    ];
    const studioRow = { id: studioId, name: 'Quillmark Studio', currency: 'GBP' as const, weekStart: 1, timezone: tz, paymentTermsDays: 14 };
    for (const item of plan) {
      // Issue the invoice on the first days of the following month.
      const following = addDays(item.month, 32).slice(0, 7) + '-01';
      const issued = addDays(following, 1);
      const due = addDays(issued, 14);
      let invoiceNow: Date;
      if (item.status === 'sent') {
        // Recent invoice: issued a few days ago, due in a little over a week.
        invoiceNow = now;
      } else {
        invoiceNow = localDateTimeToUtc(issued, '10:00', tz);
      }
      const inv = await createInvoiceForClientMonth(pool, studioRow, clientIds[item.client], item.month.slice(0, 7), invoiceNow);
      await conn.query('select 1');
      const id = Number(inv.id);
      if (item.status === 'paid') {
        const paidOn = addDays(issued, 5 + Math.floor(rnd() * 5));
        await conn.query(
          `update invoices set status = 'paid', issued_on = $1, due_on = $2, paid_at = $3 where id = $4`,
          [issued, due, localDateTimeToUtc(paidOn, '14:00', tz), id],
        );
      } else if (item.status === 'late') {
        await conn.query(`update invoices set status = 'late', issued_on = $1, due_on = $2 where id = $3`, [issued, due, id]);
      } else {
        await conn.query(
          `update invoices set status = 'sent', issued_on = $1, due_on = $2 where id = $3`,
          [addDays(today, -3), addDays(today, 11), id],
        );
      }
    }
    void weekStartDate;
    return true;
  } catch (err) {
    try {
      await conn.query('rollback');
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    try {
      await conn.query('select pg_advisory_unlock(4815162343)');
    } catch {
      /* ignore */
    }
    conn.release();
  }
}
