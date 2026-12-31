import { init, instrumentPg } from '@continuous-product/server';
import { createApp } from './app.js';
import { createPool, migrate } from './db.js';
import { seedIfEmpty } from './seed.js';

init({
  key: process.env.CP_SERVER_KEY ?? '',
  endpoint: 'https://continuousproduct.com',
});
instrumentPg((await import('pg')).default);

async function main() {
  const pool = createPool();
  const applied = await migrate(pool);
  if (applied.length > 0) console.log(`[server] migrations applied: ${applied.join(', ')}`);
  const seeded = await seedIfEmpty(pool);
  if (seeded) console.log('[server] sample studio created');

  const app = createApp(pool);
  const port = Number(process.env.PORT ?? 8194);
  const server = app.listen(port, () => {
    console.log(`[server] listening on ${port} (release ${process.env.RELEASE ?? 'dev'})`);
  });

  const shutdown = () => {
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[server] failed to start:', err);
  process.exit(1);
});
