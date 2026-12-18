import Database from 'better-sqlite3';
import {
  appendAudit,
  appendOrderEvent,
  ensureAuditChain,
  verifyAuditChain,
  type AuditActor,
  type AppendAuditInput,
  type AppendOrderEventInput,
  type AuditVerifyResult
} from '../audit/appendAudit.js';

export {
  appendAudit,
  appendOrderEvent,
  ensureAuditChain,
  verifyAuditChain,
  type AuditActor,
  type AppendAuditInput,
  type AppendOrderEventInput,
  type AuditVerifyResult
};

export interface AuditParams {
  actor: { id: number; role: string; username?: string } | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details?: Record<string, unknown>;
  request_id?: string;
  reason_code?: string;
}

export function audit(db: Database.Database, params: AuditParams): void {
  appendAudit(db, {
    actor: params.actor,
    action: params.action,
    entityType: params.entity_type,
    entityId: params.entity_id,
    details: params.details,
    reasonCode: params.reason_code,
    requestId: params.request_id
  });
}

export function recordAudit(
  db: Database.Database,
  opts: {
    entity_type: string;
    entity_id: string;
    action: string;
    before?: unknown;
    after?: unknown;
    actor_id?: number | null;
    actor_role?: string | null;
    request_id?: string;
    reason_code?: string;
    note?: string;
  }
): void {
  appendAudit(db, {
    actorId: opts.actor_id,
    actorRole: opts.actor_role,
    action: opts.action,
    entityType: opts.entity_type,
    entityId: opts.entity_id,
    before: opts.before,
    after: opts.after,
    reasonCode: opts.reason_code,
    note: opts.note,
    requestId: opts.request_id
  });
}
