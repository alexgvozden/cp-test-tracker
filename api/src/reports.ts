import type { Studio } from './auth.js';
import type { Db } from './db.js';
import { amountCents } from './time.js';

export interface WorkloadPerson {
  id: number;
  name: string;
  minutes: number;
  amountCents: number;
  sharePct: number;
}

export interface WorkloadProject {
  id: number;
  name: string;
  clientName: string;
  minutes: number;
  amountCents: number;
  sharePct: number;
  clientSharePct: number;
  people: WorkloadPerson[];
}

export interface WorkloadReport {
  projects: WorkloadProject[];
  totalMinutes: number;
  totalCents: number;
}

function shareOf(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

/** All tracked minutes in the studio. */
async function studioTrackedMinutes(db: Db, studioId: number): Promise<number> {
  const { rows } = await db.query(
    `select coalesce(sum(e.minutes), 0)::int as minutes
       from entries e
       join projects p on p.id = e.project_id
       join clients c on c.id = p.client_id
       join users u on u.id = e.user_id
      where e.studio_id = $1 and e.ended_at is not null and u.active`,
    [studioId],
  );
  return rows[0].minutes as number;
}

/** Tracked minutes of one client across all its projects. */
async function clientTrackedMinutes(db: Db, studioId: number, clientId: number): Promise<number> {
  const { rows } = await db.query(
    `select coalesce(sum(e.minutes), 0)::int as minutes
       from entries e
       join projects p on p.id = e.project_id
       join clients c on c.id = p.client_id
       join users u on u.id = e.user_id
      where e.studio_id = $1 and c.id = $2 and e.ended_at is not null`,
    [studioId, clientId],
  );
  return rows[0].minutes as number;
}

/** All tracked time grouped by project and person, for the workload card on the Team page. */
export async function buildWorkloadReport(db: Db, studio: Studio): Promise<WorkloadReport> {
  const entriesRes = await db.query(
    `select id, user_id, project_id, minutes, rate_cents
       from entries
      where studio_id = $1 and ended_at is not null
      order by started_at`,
    [studio.id],
  );

  const byProject = new Map<number, WorkloadProject>();
  for (const e of entriesRes.rows) {
    const projectRes = await db.query('select id, name, client_id from projects where id = $1', [e.project_id]);
    if (projectRes.rows.length === 0) continue;
    const project = projectRes.rows[0];
    const clientRes = await db.query('select id, name from clients where id = $1', [project.client_id]);
    const userRes = await db.query('select id, name from users where id = $1', [e.user_id]);
    if (clientRes.rows.length === 0 || userRes.rows.length === 0) continue;

    const studioMinutes = await studioTrackedMinutes(db, studio.id);
    const clientMinutes = await clientTrackedMinutes(db, studio.id, project.client_id);

    let row = byProject.get(project.id);
    if (!row) {
      row = {
        id: project.id,
        name: project.name,
        clientName: clientRes.rows[0].name,
        minutes: 0,
        amountCents: 0,
        sharePct: 0,
        clientSharePct: 0,
        people: [],
      };
      byProject.set(project.id, row);
    }
    const amount = amountCents(e.minutes, e.rate_cents);
    row.minutes += e.minutes;
    row.amountCents += amount;
    row.sharePct = shareOf(row.minutes, studioMinutes);
    row.clientSharePct = shareOf(row.minutes, clientMinutes);

    let person = row.people.find((p) => p.id === e.user_id);
    if (!person) {
      person = { id: userRes.rows[0].id, name: userRes.rows[0].name, minutes: 0, amountCents: 0, sharePct: 0 };
      row.people.push(person);
    }
    person.minutes += e.minutes;
    person.amountCents += amount;
  }

  const projects = [...byProject.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
  for (const p of projects) {
    p.people.sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
    for (const person of p.people) person.sharePct = shareOf(person.minutes, p.minutes);
  }
  return {
    projects,
    totalMinutes: projects.reduce((s, p) => s + p.minutes, 0),
    totalCents: projects.reduce((s, p) => s + p.amountCents, 0),
  };
}
