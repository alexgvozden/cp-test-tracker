import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool, types } = pg;

// Keep SQL date columns as plain YYYY-MM-DD strings instead of local-time Date objects.
types.setTypeParser(1082, (v: string) => v);

export type Db = pg.Pool;

const here = path.dirname(fileURLToPath(import.meta.url));
// src/db.ts -> ../migrations, dist/db.js -> ../migrations
export const MIGRATIONS_DIR = path.resolve(here, '../migrations');

export function createPool(connectionString?: string): Db {
  const url = connectionString ?? process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/quillmark';
  const pool = new Pool({
    connectionString: url,
    max: Number(process.env.DB_POOL_MAX ?? 8),
    idleTimeoutMillis: 10000,
  });
  pool.on('error', (err) => {
    console.error('database pool error:', err.message);
  });
  return pool;
}

/** Applies any .sql files in api/migrations that have not run yet. */
export async function migrate(pool: Db): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query(`select pg_advisory_lock(4815162342)`);
    await client.query(`
      create table if not exists schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )
    `);
    const done = new Set(
      (await client.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name),
    );
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        await client.query('commit');
        applied.push(file);
      } catch (err) {
        await client.query('rollback');
        throw err;
      }
    }
  } finally {
    try {
      await client.query(`select pg_advisory_unlock(4815162342)`);
    } catch {
      /* connection may already be broken */
    }
    client.release();
  }
  return applied;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
