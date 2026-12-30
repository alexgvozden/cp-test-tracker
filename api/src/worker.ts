import { createPool } from './db.js';
import { runMaintenance } from './maintenance.js';

const pool = createPool();
const intervalMs = Number(process.env.WORKER_INTERVAL_MS ?? 5 * 60 * 1000);
let stopping = false;
let timer: NodeJS.Timeout | undefined;

async function tick() {
  if (stopping) return;
  const startedAt = new Date();
  try {
    const result = await runMaintenance(pool, startedAt);
    console.log(
      `[worker ${startedAt.toISOString()}] timers stopped: ${result.timersStopped}, invoices late: ${result.invoicesMarkedLate}, summaries written: ${result.summariesWritten}`,
    );
  } catch (err) {
    console.error(`[worker ${startedAt.toISOString()}] run failed:`, err instanceof Error ? err.message : err);
  }
}

async function shutdown() {
  stopping = true;
  if (timer) clearTimeout(timer);
  await pool.end().catch(() => undefined);
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

async function loop() {
  await tick();
  if (stopping) return;
  timer = setTimeout(loop, intervalMs);
}

console.log(`[worker] started, running every ${Math.round(intervalMs / 1000)}s`);
void loop();
