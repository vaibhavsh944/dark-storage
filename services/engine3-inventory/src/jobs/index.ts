import Database from 'better-sqlite3';
import { runLeaseSweep } from './leaseSweep.js';
import { sweepEscalations } from './escalation.js';
import { runReplenishmentSweep } from './replenishment.js';

let sweepTimer: NodeJS.Timeout | null = null;
let escalationTimer: NodeJS.Timeout | null = null;
let replenishmentTimer: NodeJS.Timeout | null = null;

export function startBackgroundJobs(db: Database.Database, intervalMs = 15000): void {
  if (!sweepTimer) {
    sweepTimer = setInterval(() => {
      try {
        runLeaseSweep(db);
      } catch (err) {
        console.error('[jobs] Error running lease sweep:', err);
      }
    }, intervalMs);
    sweepTimer.unref();
  }

  if (!escalationTimer) {
    escalationTimer = setInterval(() => {
      try {
        sweepEscalations(db);
      } catch (err) {
        console.error('[jobs] Error running escalation sweep:', err);
      }
    }, 60000);
    escalationTimer.unref();
  }

  if (!replenishmentTimer) {
    replenishmentTimer = setInterval(() => {
      try {
        runReplenishmentSweep(db);
      } catch (err) {
        console.error('[jobs] Error running replenishment sweep:', err);
      }
    }, 30000);
    replenishmentTimer.unref();
  }
}

export function stopBackgroundJobs(): void {
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
  if (escalationTimer) {
    clearInterval(escalationTimer);
    escalationTimer = null;
  }
  if (replenishmentTimer) {
    clearInterval(replenishmentTimer);
    replenishmentTimer = null;
  }
}

export { runLeaseSweep, sweepEscalations, runReplenishmentSweep };
