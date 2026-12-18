import Database from 'better-sqlite3';
import { checkAndCreateReplenishment } from '../domain/replenishmentRepo.js';

export function runReplenishmentSweep(db: Database.Database): { createdCount: number } {
  const startedAt = new Date().toISOString();

  try {
    const res = checkAndCreateReplenishment(db);
    if (res.count > 0) {
      try {
        db.prepare(`
          INSERT INTO job_runs (job, started_at, finished_at, status, detail)
          VALUES ('replenishment_sweep', ?, ?, 'OK', ?)
        `).run(startedAt, new Date().toISOString(), JSON.stringify({ createdCount: res.count, tasks: res.created }));
      } catch {
        // ignore
      }
    }
    return { createdCount: res.count };
  } catch (err: any) {
    try {
      db.prepare(`
        INSERT INTO job_runs (job, started_at, finished_at, status, detail)
        VALUES ('replenishment_sweep', ?, ?, 'ERROR', ?)
      `).run(startedAt, new Date().toISOString(), JSON.stringify({ error: err.message }));
    } catch {
      // ignore
    }
    return { createdCount: 0 };
  }
}
