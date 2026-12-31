import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Db } from './db.js';

export const COOKIE_NAME = 'qm_session';
const SESSION_DAYS = 30;

export interface SessionUser {
  id: number;
  studioId: number;
  name: string;
  email: string;
  role: 'owner' | 'member';
  hourlyRateCents: number;
}

export interface Studio {
  id: number;
  name: string;
  currency: 'GBP' | 'EUR' | 'USD';
  weekStart: number;
  timezone: string;
  paymentTermsDays: number;
}

export interface AuthedRequest extends Request {
  user?: SessionUser;
  studio?: Studio;
}

export function sessionHash(token: string): string {
  const secret = process.env.SECRET_KEY ?? 'quillmark-dev-secret';
  return crypto.createHash('sha256').update(`${token}:${secret}`).digest('hex');
}

export async function createSession(db: Db, userId: number): Promise<{ token: string; expires: Date }> {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
  await db.query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [
    sessionHash(token),
    userId,
    expires,
  ]);
  return { token, expires };
}

export async function destroySession(db: Db, token: string): Promise<void> {
  await db.query('delete from sessions where token_hash = $1', [sessionHash(token)]);
}

export function setSessionCookie(req: Request, res: Response, token: string, expires: Date): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    path: '/',
    expires,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });
}

/** Loads the signed-in user and their studio onto the request, if any. */
export function attachSession(db: Db) {
  return async (req: AuthedRequest, _res: Response, next: NextFunction) => {
    try {
      const token: string | undefined = req.cookies?.[COOKIE_NAME];
      if (!token) return next();
      const { rows } = await db.query(
        `select u.id, u.studio_id, u.name, u.email, u.role, u.hourly_rate_cents,
                s.name as studio_name, s.currency, s.week_start, s.timezone, s.payment_terms_days
           from sessions ss
           join users u on u.id = ss.user_id
           join studios s on s.id = u.studio_id
          where ss.token_hash = $1 and ss.expires_at > now() and u.active`,
        [sessionHash(token)],
      );
      if (rows.length > 0) {
        const r = rows[0];
        req.user = {
          id: r.id,
          studioId: r.studio_id,
          name: r.name,
          email: r.email,
          role: r.role,
          hourlyRateCents: r.hourly_rate_cents,
        };
        req.studio = {
          id: r.studio_id,
          name: r.studio_name,
          currency: r.currency,
          weekStart: r.week_start,
          timezone: r.timezone,
          paymentTermsDays: r.payment_terms_days,
        };
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || !req.studio) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  next();
}

export function requireOwner(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || !req.studio) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  if (req.user.role !== 'owner') {
    res.status(403).json({ error: 'Only the studio owner can do that.' });
    return;
  }
  next();
}

export function publicUser(u: SessionUser) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    hourlyRateCents: u.hourlyRateCents,
  };
}
