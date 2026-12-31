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

/** All tracked time grouped by project and person, for the workload card on the Team page. */
export async function buildWorkloadReport(db: Db, studio: Studio): Promise<WorkloadReport> {
  const entriesRes = await db.query<{
    user_id: number;
    user_name: string;
    user_active: boolean;
    project_id: number;
    project_name: string;
    client_id: number;
    client_name: string;
    minutes: number;
    rate_cents: number;
  }>(
    `select e.user_id, u.name as user_name, u.active as user_active,
            e.project_id, p.name as project_name,
            c.id as client_id, c.name as client_name,
            e.minutes, e.rate_cents
       from entries e
       join projects p on p.id = e.project_id
       join clients c on c.id = p.client_id
       join users u on u.id = e.user_id
      where e.studio_id = $1 and e.ended_at is not null
      order by e.started_at`,
    [studio.id],
  );

  let studioMinutes = 0;
  const clientMinutes = new Map<number, number>();
  for (const e of entriesRes.rows) {
    if (e.user_active) studioMinutes += e.minutes;
    clientMinutes.set(e.client_id, (clientMinutes.get(e.client_id) ?? 0) + e.minutes);
  }

  const byProject = new Map<number, WorkloadProject>();
  for (const e of entriesRes.rows) {
    let row = byProject.get(e.project_id);
    if (!row) {
      row = {
        id: e.project_id,
        name: e.project_name,
        clientName: e.client_name,
        minutes: 0,
        amountCents: 0,
        sharePct: 0,
        clientSharePct: 0,
        people: [],
      };
      byProject.set(e.project_id, row);
    }
    const amount = amountCents(e.minutes, e.rate_cents);
    row.minutes += e.minutes;
    row.amountCents += amount;
    row.sharePct = shareOf(row.minutes, studioMinutes);
    row.clientSharePct = shareOf(row.minutes, clientMinutes.get(e.client_id) ?? 0);

    let person = row.people.find((p) => p.id === e.user_id);
    if (!person) {
      person = { id: e.user_id, name: e.user_name, minutes: 0, amountCents: 0, sharePct: 0 };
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
