import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { expressErrors } from '@continuous-product/server';
import type { Db } from './db.js';
import { hashPassword, verifyPassword } from './db.js';
import { HttpError, errorMessage } from './errors.js';
import {
  attachSession,
  clearSessionCookie,
  createSession,
  destroySession,
  COOKIE_NAME,
  publicUser,
  requireAuth,
  requireOwner,
  setSessionCookie,
  type AuthedRequest,
} from './auth.js';
import {
  amountCents,
  CURRENCIES,
  addDays,
  isValidDate,
  localDate,
  localMidnight,
  localTime,
  splitAcrossDays,
  weekStartDate,
} from './time.js';
import {
  buildToday,
  buildWeek,
  clientPayments,
  createEntry,
  createInvoiceForClientMonth,
  deleteEntry,
  INVOICED_LOCK_MESSAGE,
  loadTargetUser,
  startTimer,
  stopTimer,
  unbilledForClientMonth,
  updateEntry,
} from './services.js';
import { buildWorkloadReport } from './reports.js';

const here = path.dirname(fileURLToPath(import.meta.url));

type AsyncHandler = (req: AuthedRequest, res: Response) => Promise<unknown>;

function wrap(fn: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthedRequest, res)).catch(next);
  };
}

function intParam(value: unknown, name: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Enter a valid ${name}.`);
  return n;
}

function str(value: unknown, name: string, opts: { max?: number; allowEmpty?: boolean } = {}): string {
  if (typeof value !== 'string') throw new HttpError(400, `Enter a ${name}.`);
  const v = value.trim();
  if (!opts.allowEmpty && v.length === 0) throw new HttpError(400, `Enter a ${name}.`);
  if (v.length > (opts.max ?? 200)) throw new HttpError(400, `That ${name} is too long.`);
  return v;
}

function cents(value: unknown, name: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 100_000_000) throw new HttpError(400, `Enter a valid ${name}.`);
  return n;
}

export function createApp(db: Db) {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(attachSession(db));

  const api = express.Router();

  // ---------- Auth ----------
  api.post(
    '/auth/login',
    wrap(async (req, res) => {
      const email = str(req.body?.email, 'email address').toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const { rows } = await db.query(
        `select u.id, u.studio_id, u.name, u.email, u.password_hash, u.role, u.hourly_rate_cents,
                s.name as studio_name, s.currency, s.week_start, s.timezone, s.payment_terms_days
           from users u join studios s on s.id = u.studio_id
          where lower(u.email) = $1 and u.active`,
        [email],
      );
      if (rows.length === 0 || !verifyPassword(password, rows[0].password_hash)) {
        throw new HttpError(401, 'That email and password do not match.');
      }
      const r = rows[0];
      const session = await createSession(db, r.id);
      setSessionCookie(req, res, session.token, session.expires);
      res.json({
        user: {
          id: r.id,
          name: r.name,
          email: r.email,
          role: r.role,
          hourlyRateCents: r.hourly_rate_cents,
        },
        studio: {
          id: r.studio_id,
          name: r.studio_name,
          currency: r.currency,
          weekStart: r.week_start,
          timezone: r.timezone,
          paymentTermsDays: r.payment_terms_days,
        },
      });
    }),
  );

  api.post(
    '/auth/logout',
    wrap(async (req, res) => {
      const token: string | undefined = req.cookies?.[COOKIE_NAME];
      if (token) await destroySession(db, token);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    }),
  );

  api.get(
    '/me',
    wrap(async (req, res) => {
      if (!req.user || !req.studio) {
        res.json({ user: null, studio: null });
        return;
      }
      res.json({
        user: publicUser(req.user),
        studio: req.studio,
        today: localDate(new Date(), req.studio.timezone),
      });
    }),
  );

  // ---------- Today and timers ----------
  api.get(
    '/today',
    requireAuth,
    wrap(async (req, res) => {
      res.json(await buildToday(db, req.studio!, req.user!));
    }),
  );

  api.post(
    '/entries/start',
    requireAuth,
    wrap(async (req, res) => {
      const projectId = intParam(req.body?.projectId, 'project');
      const note = typeof req.body?.note === 'string' ? req.body.note : '';
      const entry = await startTimer(db, req.studio!, req.user!, projectId, note);
      res.status(201).json({ entry });
    }),
  );

  api.post(
    '/entries/:id/stop',
    requireAuth,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'entry');
      const entry = await stopTimer(db, req.studio!, req.user!, id);
      res.json({ entry });
    }),
  );

  api.post(
    '/entries',
    requireAuth,
    wrap(async (req, res) => {
      const body = req.body ?? {};
      let target = {
        id: req.user!.id,
        name: req.user!.name,
        hourly_rate_cents: req.user!.hourlyRateCents,
        role: req.user!.role,
      };
      if (body.userId !== undefined && Number(body.userId) !== req.user!.id) {
        if (req.user!.role !== 'owner') throw new HttpError(403, 'You can only add time for yourself.');
        target = await loadTargetUser(db, req.studio!.id, intParam(body.userId, 'person'));
      }
      const entry = await createEntry(db, req.studio!, target, {
        projectId: intParam(body.projectId, 'project'),
        date: body.date,
        startTime: body.startTime,
        minutes: Number(body.minutes),
        note: typeof body.note === 'string' ? body.note : '',
      });
      res.status(201).json({ entry });
    }),
  );

  api.patch(
    '/entries/:id',
    requireAuth,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'entry');
      const body = req.body ?? {};
      const patch: { minutes?: number; note?: string; projectId?: number } = {};
      if (body.minutes !== undefined) patch.minutes = Number(body.minutes);
      if (body.note !== undefined) patch.note = String(body.note);
      if (body.projectId !== undefined) patch.projectId = intParam(body.projectId, 'project');
      const entry = await updateEntry(db, req.studio!, req.user!, id, patch);
      res.json({ entry });
    }),
  );

  api.delete(
    '/entries/:id',
    requireAuth,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'entry');
      await deleteEntry(db, req.studio!, req.user!, id);
      res.json({ ok: true });
    }),
  );

  api.get(
    '/week',
    requireAuth,
    wrap(async (req, res) => {
      const user = req.user!;
      const start = typeof req.query.start === 'string' ? req.query.start : undefined;
      const requestedUserId = req.query.userId !== undefined && req.query.userId !== '' ? intParam(req.query.userId, 'person') : user.id;
      const targetId = user.role === 'owner' ? requestedUserId : user.id;
      const target = await loadTargetUser(db, req.studio!.id, targetId);
      const week = await buildWeek(db, req.studio!, target, start);
      const people =
        user.role === 'owner'
          ? (
              await db.query<{ id: number; name: string }>(
                'select id, name from users where studio_id = $1 and active order by name',
                [req.studio!.id],
              )
            ).rows
          : [];
      res.json({
        ...week,
        people,
        canEdit: user.role === 'owner' || target.id === user.id,
        viewer: { id: user.id, role: user.role },
      });
    }),
  );

  // ---------- Projects ----------
  api.get(
    '/projects',
    requireAuth,
    wrap(async (req, res) => {
      const user = req.user!;
      const scopeUserId = user.role === 'owner' ? null : user.id;
      const { rows } = await db.query(
        `select p.id, p.name, p.code, p.budget_hours, p.status, p.client_id, c.name as client_name,
                coalesce(sum(e.minutes), 0)::int as used_minutes,
                coalesce(
                  (select json_agg(json_build_object('id', u.id, 'name', u.name) order by u.name)
                     from project_members pm join users u on u.id = pm.user_id
                    where pm.project_id = p.id), '[]'::json
                ) as people
           from projects p
           join clients c on c.id = p.client_id
           left join entries e on e.project_id = p.id and e.ended_at is not null and ($2::int is null or e.user_id = $2)
          where p.studio_id = $1
          group by p.id, c.name
          order by (p.status = 'archived'), c.name, p.name`,
        [req.studio!.id, scopeUserId],
      );
      const userId = user.id;
      res.json({
        scope: user.role === 'owner' ? 'studio' : 'own',
        projects: rows.map((r) => ({
          id: r.id,
          name: r.name,
          code: r.code,
          clientId: r.client_id,
          clientName: r.client_name,
          budgetHours: r.budget_hours,
          usedMinutes: r.used_minutes,
          usedCents: r.used_minutes,
          status: r.status,
          people: r.people,
          mine: (r.people as { id: number }[]).some((p) => p.id === userId),
        })),
      });
    }),
  );

  api.post(
    '/projects',
    requireOwner,
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const name = str(body.name, 'project name');
      const code = typeof body.code === 'string' ? body.code.trim().slice(0, 20) : '';
      const clientId = intParam(body.clientId, 'client');
      const budgetHours = Number(body.budgetHours ?? 0);
      if (!Number.isInteger(budgetHours) || budgetHours < 0 || budgetHours > 100000) {
        throw new HttpError(400, 'Enter the budget in whole hours.');
      }
      const client = await db.query('select id from clients where id = $1 and studio_id = $2', [
        clientId,
        req.studio!.id,
      ]);
      if (client.rows.length === 0) throw new HttpError(400, 'Choose a client.');
      const memberIds: number[] = Array.isArray(body.memberIds) ? body.memberIds.map((v: unknown) => Number(v)) : [];
      const conn = await db.connect();
      try {
        await conn.query('begin');
        const proj = await conn.query(
          `insert into projects (studio_id, client_id, name, code, budget_hours) values ($1, $2, $3, $4, $5) returning id`,
          [req.studio!.id, clientId, name, code, budgetHours],
        );
        const projectId = proj.rows[0].id;
        for (const uid of memberIds) {
          await conn.query(
            `insert into project_members (project_id, user_id)
             select $1, id from users where id = $2 and studio_id = $3
             on conflict do nothing`,
            [projectId, uid, req.studio!.id],
          );
        }
        await conn.query('commit');
        res.status(201).json({ id: projectId });
      } catch (err) {
        await conn.query('rollback');
        throw err;
      } finally {
        conn.release();
      }
    }),
  );

  api.patch(
    '/projects/:id',
    requireOwner,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'project');
      const body = req.body ?? {};
      const existing = await db.query('select * from projects where id = $1 and studio_id = $2', [id, req.studio!.id]);
      if (existing.rows.length === 0) throw new HttpError(404, 'That project was not found.');
      const p = existing.rows[0];
      const name = body.name !== undefined ? str(body.name, 'project name') : p.name;
      const code = body.code !== undefined ? String(body.code).trim().slice(0, 20) : p.code;
      let budgetHours = p.budget_hours;
      if (body.budgetHours !== undefined) {
        budgetHours = Number(body.budgetHours);
        if (!Number.isInteger(budgetHours) || budgetHours < 0 || budgetHours > 100000) {
          throw new HttpError(400, 'Enter the budget in whole hours.');
        }
      }
      let status = p.status;
      if (body.status !== undefined) {
        if (body.status !== 'active' && body.status !== 'archived') throw new HttpError(400, 'Unknown project status.');
        status = body.status;
      }
      let clientId = p.client_id;
      if (body.clientId !== undefined && Number(body.clientId) !== p.client_id) {
        clientId = intParam(body.clientId, 'client');
        const client = await db.query('select id from clients where id = $1 and studio_id = $2', [
          clientId,
          req.studio!.id,
        ]);
        if (client.rows.length === 0) throw new HttpError(400, 'Choose a client.');
      }
      const conn = await db.connect();
      try {
        await conn.query('begin');
        await conn.query(
          'update projects set name = $1, code = $2, budget_hours = $3, status = $4, client_id = $5 where id = $6',
          [name, code, budgetHours, status, clientId, id],
        );
        if (Array.isArray(body.memberIds)) {
          await conn.query('delete from project_members where project_id = $1', [id]);
          for (const raw of body.memberIds) {
            await conn.query(
              `insert into project_members (project_id, user_id)
               select $1, id from users where id = $2 and studio_id = $3
               on conflict do nothing`,
              [id, Number(raw), req.studio!.id],
            );
          }
        }
        await conn.query('commit');
      } catch (err) {
        await conn.query('rollback');
        throw err;
      } finally {
        conn.release();
      }
      res.json({ ok: true });
    }),
  );

  api.get(
    '/projects/:id',
    requireAuth,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'project');
      const user = req.user!;
      const studio = req.studio!;
      const scopeUserId = user.role === 'owner' ? null : user.id;

      const proj = await db.query(
        `select p.id, p.name, p.code, p.budget_hours, p.status, p.client_id, c.name as client_name,
                c.contact_name, c.email as client_email
           from projects p join clients c on c.id = p.client_id
          where p.id = $1 and p.studio_id = $2`,
        [id, studio.id],
      );
      if (proj.rows.length === 0) throw new HttpError(404, 'That project was not found.');
      const p = proj.rows[0];

      const peopleRes = await db.query(
        `select u.id, u.name, u.role, u.hourly_rate_cents
           from project_members pm join users u on u.id = pm.user_id
          where pm.project_id = $1 order by u.name`,
        [id],
      );

      const totals = await db.query(
        `select coalesce(sum(minutes), 0)::int as minutes
           from entries
          where project_id = $1 and ended_at is not null and ($2::int is null or user_id = $2)`,
        [id, scopeUserId],
      );
      const usedMinutes: number = totals.rows[0].minutes;

      let byPerson: { id: number; name: string; minutes: number }[] | undefined;
      if (user.role === 'owner') {
        const bp = await db.query(
          `select u.id, u.name, coalesce(sum(e.minutes), 0)::int as minutes
             from users u
             left join entries e on e.user_id = u.id and e.project_id = $2 and e.ended_at is not null
            where u.studio_id = $1 and u.active
            group by u.id, u.name
            order by minutes desc, u.name`,
          [studio.id, id],
        );
        byPerson = bp.rows.filter((r) => r.minutes > 0 || peopleRes.rows.some((pr) => pr.id === r.id));
      }

      // Chart: hours per week for the last 8 weeks (studio week start).
      const todayStr = localDate(new Date(), studio.timezone);
      const thisWeek = weekStartDate(todayStr, studio.weekStart);
      const firstWeek = addDays(thisWeek, -7 * 7);
      const rangeStart = localMidnight(firstWeek, studio.timezone);
      const rangeEnd = localMidnight(addDays(thisWeek, 7), studio.timezone);
      const weekEntries = await db.query(
        `select user_id, started_at, ended_at, minutes
           from entries
          where project_id = $1 and ended_at is not null
            and started_at < $2 and ended_at > $3
            and ($4::int is null or user_id = $4)`,
        [id, rangeEnd, rangeStart, scopeUserId],
      );
      const buckets = new Map<string, number>();
      for (let i = 0; i < 8; i++) buckets.set(addDays(firstWeek, i * 7), 0);
      for (const r of weekEntries.rows) {
        const s = new Date(r.started_at);
        const e = new Date(r.ended_at);
        for (const portion of splitAcrossDays(s, e, studio.timezone, r.minutes)) {
          const ws = weekStartDate(portion.date, studio.weekStart);
          if (buckets.has(ws)) buckets.set(ws, (buckets.get(ws) ?? 0) + portion.minutes);
        }
      }
      const chart = [...buckets.entries()].map(([weekStart, minutes]) => ({ weekStart, minutes }));

      res.json({
        scope: user.role === 'owner' ? 'studio' : 'own',
        project: {
          id: p.id,
          name: p.name,
          code: p.code,
          budgetHours: p.budget_hours,
          status: p.status,
          clientId: p.client_id,
          clientName: p.client_name,
          clientContact: p.contact_name,
          clientEmail: p.client_email,
        },
        people: peopleRes.rows.map((r) => ({ id: r.id, name: r.name, role: r.role })),
        usedMinutes,
        usedCents: amountCents(usedMinutes, 0),
        byPerson: byPerson ?? null,
        chart,
      });
    }),
  );

  api.get(
    '/projects/:id/entries',
    requireAuth,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'project');
      const user = req.user!;
      const proj = await db.query('select id, name from projects where id = $1 and studio_id = $2', [id, req.studio!.id]);
      if (proj.rows.length === 0) throw new HttpError(404, 'That project was not found.');

      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize) || 25));
      let filterUserId: number | null = null;
      if (user.role === 'owner') {
        if (req.query.userId !== undefined && req.query.userId !== '' && Number(req.query.userId) !== 0) {
          filterUserId = intParam(req.query.userId, 'person');
        }
      } else {
        filterUserId = user.id;
      }

      const where = `e.project_id = $1 and e.studio_id = $2 and e.ended_at is not null and ($3::int is null or e.user_id = $3)`;
      const params: unknown[] = [id, req.studio!.id, filterUserId];
      const countRes = await db.query(`select count(*)::int as n from entries e where ${where}`, params);
      const total: number = countRes.rows[0].n;
      const offset = (page - 1) * pageSize;
      const rows = await db.query(
        `select e.*, u.name as user_name
           from entries e join users u on u.id = e.user_id
          where ${where}
          order by e.started_at desc, e.id desc
          limit $4 offset $5`,
        [...params, pageSize, offset],
      );
      const studio = req.studio!;
      const now = new Date();
      const items = rows.rows.map((r) => ({
        id: Number(r.id),
        userId: r.user_id,
        userName: r.user_name,
        date: localDate(new Date(r.started_at), studio.timezone),
        startTime: localTime(new Date(r.started_at), studio.timezone),
        endTime: r.ended_at ? localTime(new Date(r.ended_at), studio.timezone) : '',
        minutes: r.minutes,
        note: r.note,
        rateCents: r.rate_cents,
        amountCents: amountCents(r.minutes, r.rate_cents),
        invoiced: r.invoice_id !== null,
        invoiceId: r.invoice_id === null ? null : Number(r.invoice_id),
        sortStartedAt: new Date(r.started_at).getTime(),
      }));
      void now;
      res.json({ items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) });
    }),
  );

  // ---------- Clients ----------
  api.get(
    '/clients',
    requireOwner,
    wrap(async (req, res) => {
      const { rows } = await db.query(
        `select c.id, c.name, c.contact_name, c.email, c.phone, c.address, c.archived,
                (select count(*) from projects p where p.client_id = c.id)::int as project_count,
                (select coalesce(sum(e.minutes), 0) from entries e join projects p on p.id = e.project_id
                  where p.client_id = c.id and e.invoice_id is null and e.ended_at is not null)::int as unbilled_minutes
           from clients c
          where c.studio_id = $1
          order by c.archived, c.name`,
        [req.studio!.id],
      );
      res.json({
        clients: rows.map((r) => ({
          id: r.id,
          name: r.name,
          contactName: r.contact_name,
          email: r.email,
          phone: r.phone,
          address: r.address,
          archived: r.archived,
          projectCount: r.project_count,
          unbilledMinutes: r.unbilled_minutes,
        })),
      });
    }),
  );

  api.post(
    '/clients',
    requireOwner,
    wrap(async (req, res) => {
      const b = req.body ?? {};
      const name = str(b.name, 'client name');
      const contactName = str(b.contactName ?? '', 'contact name', { allowEmpty: true, max: 120 });
      const email = str(b.email ?? '', 'email', { allowEmpty: true, max: 120 });
      const phone = str(b.phone ?? '', 'phone', { allowEmpty: true, max: 40 });
      const address = str(b.address ?? '', 'address', { allowEmpty: true, max: 300 });
      const { rows } = await db.query(
        `insert into clients (studio_id, name, contact_name, email, phone, address)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [req.studio!.id, name, contactName, email, phone, address],
      );
      res.status(201).json({ id: rows[0].id });
    }),
  );

  api.get(
    '/clients/:id/payments',
    requireOwner,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'client');
      const client = await db.query('select id, name from clients where id = $1 and studio_id = $2', [
        id,
        req.studio!.id,
      ]);
      if (client.rows.length === 0) throw new HttpError(404, 'That client was not found.');
      res.json({
        client: { id: client.rows[0].id, name: client.rows[0].name },
        ...(await clientPayments(db, req.studio!, id)),
      });
    }),
  );

  api.patch(
    '/clients/:id',
    requireOwner,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'client');
      const existing = await db.query('select * from clients where id = $1 and studio_id = $2', [id, req.studio!.id]);
      if (existing.rows.length === 0) throw new HttpError(404, 'That client was not found.');
      const c = existing.rows[0];
      const b = req.body ?? {};
      const name = b.name !== undefined ? str(b.name, 'client name') : c.name;
      const contactName = b.contactName !== undefined ? str(b.contactName, 'contact name', { allowEmpty: true, max: 120 }) : c.contact_name;
      const email = b.email !== undefined ? str(b.email, 'email', { allowEmpty: true, max: 120 }) : c.email;
      const phone = b.phone !== undefined ? str(b.phone, 'phone', { allowEmpty: true, max: 40 }) : c.phone;
      const address = b.address !== undefined ? str(b.address, 'address', { allowEmpty: true, max: 300 }) : c.address;
      const archived = b.archived !== undefined ? Boolean(b.archived) : c.archived;
      await db.query(
        'update clients set name = $1, contact_name = $2, email = $3, phone = $4, address = $5, archived = $6 where id = $7',
        [name, contactName, email, phone, address, archived, id],
      );
      res.json({ ok: true });
    }),
  );

  // ---------- Invoices ----------
  api.get(
    '/invoices',
    requireOwner,
    wrap(async (req, res) => {
      const { rows } = await db.query(
        `select i.id, i.number, i.period_month, i.issued_on, i.due_on, i.status, i.currency, i.total_cents,
                i.paid_at, i.client_id, c.name as client_name,
                (select count(*) from invoice_items it where it.invoice_id = i.id)::int as item_count
           from invoices i join clients c on c.id = i.client_id
          where i.studio_id = $1
          order by i.issued_on desc, i.id desc`,
        [req.studio!.id],
      );
      res.json({
        invoices: rows.map(serializeInvoice),
      });
    }),
  );

  api.get(
    '/invoices/preview',
    requireOwner,
    wrap(async (req, res) => {
      const clientId = intParam(req.query.clientId, 'client');
      const month = typeof req.query.month === 'string' ? req.query.month : '';
      const client = await db.query('select id, name from clients where id = $1 and studio_id = $2', [
        clientId,
        req.studio!.id,
      ]);
      if (client.rows.length === 0) throw new HttpError(404, 'That client was not found.');
      const unbilled = await unbilledForClientMonth(db, req.studio!, clientId, month);
      res.json({
        client: { id: client.rows[0].id, name: client.rows[0].name },
        month,
        entries: unbilled.map((u) => ({
          id: u.id,
          date: u.work_date,
          projectName: u.project_name,
          userName: u.user_name,
          minutes: u.minutes,
          rateCents: u.rate_cents,
          amountCents: u.amount_cents,
          note: u.note,
        })),
        totalMinutes: unbilled.reduce((s, u) => s + u.minutes, 0),
        totalCents: unbilled.reduce((s, u) => s + u.amount_cents, 0),
      });
    }),
  );

  api.post(
    '/invoices',
    requireOwner,
    wrap(async (req, res) => {
      const clientId = intParam(req.body?.clientId, 'client');
      const month = typeof req.body?.month === 'string' ? req.body.month : '';
      const invoice = await createInvoiceForClientMonth(db, req.studio!, clientId, month);
      res.status(201).json({ invoice: { id: Number(invoice.id), number: invoice.number } });
    }),
  );

  api.get(
    '/invoices/:id',
    requireOwner,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'invoice');
      const inv = await db.query(
        `select i.*, c.name as client_name, c.contact_name, c.email as client_email, c.address as client_address,
                s.name as studio_name
           from invoices i
           join clients c on c.id = i.client_id
           join studios s on s.id = i.studio_id
          where i.id = $1 and i.studio_id = $2`,
        [id, req.studio!.id],
      );
      if (inv.rows.length === 0) throw new HttpError(404, 'That invoice was not found.');
      const items = await db.query(
        `select it.*, e.note
           from invoice_items it join entries e on e.id = it.entry_id
          where it.invoice_id = $1
          order by it.work_date, it.id`,
        [id],
      );
      res.json({
        invoice: {
          ...serializeInvoice(inv.rows[0]),
          contactName: inv.rows[0].contact_name,
          clientEmail: inv.rows[0].client_email,
          clientAddress: inv.rows[0].client_address,
          studioName: inv.rows[0].studio_name,
        },
        items: items.rows.map((r) => ({
          id: Number(r.id),
          entryId: Number(r.entry_id),
          projectName: r.project_name,
          userName: r.user_name,
          date: String(r.work_date).slice(0, 10),
          minutes: r.minutes,
          rateCents: r.rate_cents,
          amountCents: Number(r.amount_cents),
          note: r.note,
        })),
      });
    }),
  );

  api.patch(
    '/invoices/:id',
    requireOwner,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'invoice');
      const status = req.body?.status;
      if (status !== 'paid' && status !== 'sent') throw new HttpError(400, 'Choose paid or sent.');
      const inv = await db.query('select * from invoices where id = $1 and studio_id = $2', [id, req.studio!.id]);
      if (inv.rows.length === 0) throw new HttpError(404, 'That invoice was not found.');
      if (inv.rows[0].status === 'paid') throw new HttpError(409, 'This invoice is already paid.');
      if (status === 'sent') {
        // Re-opening a late invoice to sent keeps it as it was.
        if (inv.rows[0].status !== 'late') throw new HttpError(409, 'This invoice is already sent.');
        await db.query(`update invoices set status = 'sent' where id = $1`, [id]);
      } else {
        await db.query(`update invoices set status = 'paid', paid_at = now() where id = $1`, [id]);
      }
      res.json({ ok: true });
    }),
  );

  // ---------- Reports ----------
  api.get(
    '/reports/workload',
    requireOwner,
    wrap(async (req, res) => {
      res.json(await buildWorkloadReport(db, req.studio!));
    }),
  );

  // ---------- Team ----------
  api.get(
    '/team',
    requireOwner,
    wrap(async (req, res) => {
      const { rows } = await db.query(
        `select id, name, email, role, hourly_rate_cents,
                exists(select 1 from entries e where e.user_id = users.id and e.ended_at is null) as running
           from users where studio_id = $1 and active
          order by (role <> 'owner'), name`,
        [req.studio!.id],
      );
      res.json({
        people: rows.map((r) => ({
          id: r.id,
          name: r.name,
          email: r.email,
          role: r.role,
          hourlyRateCents: r.hourly_rate_cents,
          running: r.running,
        })),
      });
    }),
  );

  api.post(
    '/team',
    requireOwner,
    wrap(async (req, res) => {
      const b = req.body ?? {};
      const name = str(b.name, 'name', { max: 120 });
      const email = str(b.email, 'email address').toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
      const role = b.role === 'owner' ? 'owner' : 'member';
      const hourlyRateCents = cents(b.hourlyRateCents ?? 0, 'hourly rate');
      const password = typeof b.password === 'string' ? b.password : '';
      if (password.length < 8) throw new HttpError(400, 'Give them a password of at least 8 characters.');
      try {
        const { rows } = await db.query(
          `insert into users (studio_id, name, email, password_hash, role, hourly_rate_cents)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [req.studio!.id, name, email, hashPassword(password), role, hourlyRateCents],
        );
        res.status(201).json({ id: rows[0].id });
      } catch (err: unknown) {
        if (typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505') {
          throw new HttpError(409, 'That email address is already in use.');
        }
        throw err;
      }
    }),
  );

  api.patch(
    '/team/:id',
    requireOwner,
    wrap(async (req, res) => {
      const id = intParam(req.params.id, 'person');
      const existing = await db.query('select * from users where id = $1 and studio_id = $2', [id, req.studio!.id]);
      if (existing.rows.length === 0) throw new HttpError(404, 'That person was not found.');
      const u = existing.rows[0];
      const b = req.body ?? {};
      const name = b.name !== undefined ? str(b.name, 'name', { max: 120 }) : u.name;
      const role = b.role !== undefined ? b.role : u.role;
      if (role !== 'owner' && role !== 'member') throw new HttpError(400, 'Choose owner or member.');
      const hourlyRateCents =
        b.hourlyRateCents !== undefined ? cents(b.hourlyRateCents, 'hourly rate') : u.hourly_rate_cents;
      if (u.role === 'owner' && role === 'member') {
        const owners = await db.query(
          `select count(*)::int as n from users where studio_id = $1 and role = 'owner' and active and id <> $2`,
          [req.studio!.id, id],
        );
        if (owners.rows[0].n === 0) throw new HttpError(409, 'A studio needs at least one owner.');
      }
      await db.query('update users set name = $1, role = $2, hourly_rate_cents = $3 where id = $4', [
        name,
        role,
        hourlyRateCents,
        id,
      ]);
      res.json({ ok: true });
    }),
  );

  // ---------- Settings ----------
  api.get(
    '/settings',
    requireAuth,
    wrap(async (req, res) => {
      const user = req.user!;
      const { rows } = await db.query(
        `select id, name, role, hourly_rate_cents from users
          where studio_id = $1 and active and ($2 = 'owner' or id = $3)
          order by (role <> 'owner'), name`,
        [req.studio!.id, user.role, user.id],
      );
      res.json({
        studio: req.studio!,
        people: rows.map((r) => ({ id: r.id, name: r.name, role: r.role, hourlyRateCents: r.hourly_rate_cents })),
        canEdit: user.role === 'owner',
      });
    }),
  );

  api.patch(
    '/settings',
    requireOwner,
    wrap(async (req, res) => {
      const b = req.body ?? {};
      const studio = req.studio!;
      const name = b.studioName !== undefined ? str(b.studioName, 'studio name', { max: 120 }) : studio.name;
      let currency = studio.currency;
      if (b.currency !== undefined) {
        if (!CURRENCIES.includes(b.currency)) throw new HttpError(400, 'Choose pounds, euros or dollars.');
        currency = b.currency;
      }
      let weekStart = studio.weekStart;
      if (b.weekStart !== undefined) {
        if (b.weekStart !== 0 && b.weekStart !== 1) throw new HttpError(400, 'Choose Monday or Sunday.');
        weekStart = b.weekStart;
      }
      const conn = await db.connect();
      try {
        await conn.query('begin');
        await conn.query('update studios set name = $1, currency = $2, week_start = $3 where id = $4', [
          name,
          currency,
          weekStart,
          studio.id,
        ]);
        if (Array.isArray(b.rates)) {
          for (const r of b.rates) {
            const uid = intParam(r?.userId, 'person');
            const rate = cents(r?.hourlyRateCents, 'hourly rate');
            await conn.query('update users set hourly_rate_cents = $1 where id = $2 and studio_id = $3', [
              rate,
              uid,
              studio.id,
            ]);
          }
        }
        await conn.query('commit');
      } catch (err) {
        await conn.query('rollback');
        throw err;
      } finally {
        conn.release();
      }
      res.json({ ok: true });
    }),
  );

  // ---------- Summary mails ----------
  api.get(
    '/mails',
    requireOwner,
    wrap(async (req, res) => {
      const { rows } = await db.query(
        `select id, kind, week_start, to_email, subject, body, created_at
           from mails where studio_id = $1 order by created_at desc, id desc limit 50`,
        [req.studio!.id],
      );
      res.json({
        mails: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          weekStart: r.week_start ? String(r.week_start).slice(0, 10) : null,
          toEmail: r.to_email,
          subject: r.subject,
          body: r.body,
          createdAt: new Date(r.created_at).toISOString(),
        })),
      });
    }),
  );

  api.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use('/api', api);

  // Built site (in the image and after `npm run build`).
  const webDist = path.resolve(here, '../../web/dist');
  app.use(express.static(webDist, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api')) return next();
    // Files that are not there (images, scripts) should answer 404, not the app page.
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(webDist, 'index.html'), (err) => {
      if (err) next();
    });
  });

  app.use(expressErrors());

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'The request could not be read.' });
      return;
    }
    console.error('request failed:', errorMessage(err));
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });

  return app;
}

function serializeInvoice(r: Record<string, unknown>) {
  const d = (v: unknown) => String(v).slice(0, 10);
  return {
    id: Number(r.id),
    number: r.number as string,
    clientId: r.client_id as number,
    clientName: r.client_name as string,
    periodMonth: r.period_month ? d(r.period_month).slice(0, 7) : '',
    issuedOn: d(r.issued_on),
    dueOn: d(r.due_on),
    status: r.status as 'sent' | 'late' | 'paid',
    currency: r.currency as string,
    totalCents: Number(r.total_cents),
    paidAt: r.paid_at ? new Date(r.paid_at as string).toISOString() : null,
    itemCount: r.item_count !== undefined ? Number(r.item_count) : undefined,
  };
}

export { INVOICED_LOCK_MESSAGE };
export { addDays, isValidDate };
