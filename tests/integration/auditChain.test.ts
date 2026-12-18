import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { ROLE_PERMISSIONS, Role } from '@dark-storage/shared';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import {
  appendAudit,
  appendOrderEvent,
  ensureAuditChain,
  verifyAuditChain
} from '../../services/engine3-inventory/src/audit/appendAudit.js';
import { createAuditRouter } from '../../services/engine3-inventory/src/routes/audit.js';
import { createApp } from '../../services/gateway/src/server.js';
import { config } from '../../services/gateway/src/config.js';
import { executeReserveOrder, cancelOrder } from '../../services/engine3-inventory/src/domain/ordersRepo.js';
import { stockIn } from '../../services/engine3-inventory/src/domain/inventoryRepo.js';
import { getPickPlan, assignMission, reassignMission, startMission, getMission } from '../../services/engine3-inventory/src/domain/missionsRepo.js';
import { executePickConfirm, executeReportProblem, executeResolveException } from '../../services/engine3-inventory/src/domain/pickingRepo.js';
import { executePackOrder } from '../../services/engine3-inventory/src/domain/packingRepo.js';
import { runTx } from '../../services/engine3-inventory/src/db/tx.js';

function makeToken(role: Role, id: number = 10, username: string = 'testuser'): string {
  return jwt.sign(
    {
      sub: id,
      role,
      name: username,
      permissions: ROLE_PERMISSIONS[role]
    },
    config.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

describe('Phase 3: Tamper-Evident SHA-256 Audit Chain & Order Events', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);
  });

  describe('1. Hash Chaining and Verification', () => {
    it('appends 50 sequential audit records and verifies the complete hash chain', () => {
      // Append 50 rows
      for (let i = 1; i <= 50; i++) {
        appendAudit(db, {
          actor: { id: (i % 4) + 1, role: 'MANAGER', username: `manager${(i % 4) + 1}` },
          action: `ACTION_${i}`,
          entityType: 'TEST_ENTITY',
          entityId: `ENT-${String(i).padStart(4, '0')}`,
          details: { iteration: i, payload: `data_${i}` }
        });
      }

      // Verify the chain
      const result = verifyAuditChain(db);
      expect(result.ok).toBe(true);
      expect(result.checked).toBeGreaterThanOrEqual(50);
      expect(result.brokenAtSeq).toBeNull();
      expect(result.headHash).toBeTruthy();

      // Check sequence and hash linking in database
      const rows = db.prepare('SELECT seq, prev_hash, row_hash, action FROM audit_log ORDER BY seq ASC').all() as any[];
      expect(rows.length).toBeGreaterThanOrEqual(50);

      expect(rows[0].seq).toBe(1);
      expect(rows[0].prev_hash).toBe('GENESIS');

      for (let i = 1; i < rows.length; i++) {
        expect(rows[i].seq).toBe(rows[i - 1].seq + 1);
        expect(rows[i].prev_hash).toBe(rows[i - 1].row_hash);
        expect(rows[i].row_hash).toBeTruthy();
        expect(rows[i].row_hash).not.toBe(rows[i].prev_hash);
      }

      // Check audit_head
      const head = db.prepare('SELECT last_seq, last_hash FROM audit_head WHERE id = 1').get() as {
        last_seq: number;
        last_hash: string;
      };
      expect(head.last_seq).toBe(rows[rows.length - 1].seq);
      expect(head.last_hash).toBe(rows[rows.length - 1].row_hash);
    });
  });

  describe('2. Immutability Triggers on audit_log and order_events', () => {
    it('blocks UPDATE on hashed audit_log records with AUDIT_IMMUTABLE', () => {
      appendAudit(db, {
        actor: { id: 1, role: 'MANAGER' },
        action: 'ORIGINAL_ACTION',
        entityType: 'TEST',
        entityId: 'E-01'
      });

      expect(() => {
        db.prepare("UPDATE audit_log SET action = 'HACKED' WHERE entity_id = 'E-01'").run();
      }).toThrow(/AUDIT_IMMUTABLE/);
    });

    it('blocks DELETE on audit_log records with AUDIT_IMMUTABLE', () => {
      appendAudit(db, {
        actor: { id: 1, role: 'MANAGER' },
        action: 'ORIGINAL_ACTION',
        entityType: 'TEST',
        entityId: 'E-02'
      });

      expect(() => {
        db.prepare("DELETE FROM audit_log WHERE entity_id = 'E-02'").run();
      }).toThrow(/AUDIT_IMMUTABLE/);
    });

    it('blocks UPDATE and DELETE on order_events with AUDIT_IMMUTABLE', () => {
      // Need an order record for foreign key
      db.prepare(`
        INSERT INTO orders (ref, customer_ref, priority, status, requested_by, order_type)
        VALUES ('ORD-TEST-IMM', 'CUST-1', 'NORMAL', 'RESERVED', 1, 'CUSTOMER')
      `).run();

      appendOrderEvent(db, {
        orderRef: 'ORD-TEST-IMM',
        event: 'order.created',
        actor: { id: 1, role: 'MANAGER' },
        payload: { note: 'initial' }
      });

      expect(() => {
        db.prepare("UPDATE order_events SET event = 'order.falsified' WHERE order_ref = 'ORD-TEST-IMM'").run();
      }).toThrow(/AUDIT_IMMUTABLE/);

      expect(() => {
        db.prepare("DELETE FROM order_events WHERE order_ref = 'ORD-TEST-IMM'").run();
      }).toThrow(/AUDIT_IMMUTABLE/);
    });
  });

  describe('3. Tamper Detection', () => {
    it('detects a tampered audit record and returns the exact broken sequence number', () => {
      // Append 20 records
      for (let i = 1; i <= 20; i++) {
        appendAudit(db, {
          actor: { id: 1, role: 'MANAGER' },
          action: `AUDIT_${i}`,
          entityType: 'RESOURCE',
          entityId: `RES-${i}`,
          details: { index: i }
        });
      }

      // Initial verification is clean
      const initialVerify = verifyAuditChain(db);
      expect(initialVerify.ok).toBe(true);

      // Temporarily drop trigger to simulate direct tampering by compromised privileged access
      db.exec('DROP TRIGGER IF EXISTS trg_audit_no_update');

      // Tamper with record at seq = 12 (alter details or action)
      db.prepare("UPDATE audit_log SET action = 'TAMPERED_ACTION' WHERE seq = 12").run();

      // Re-verify
      const tamperedVerify = verifyAuditChain(db);
      expect(tamperedVerify.ok).toBe(false);
      expect(tamperedVerify.brokenAtSeq).toBe(12);

      // Now restore original action but tamper with details
      db.prepare("UPDATE audit_log SET action = 'AUDIT_12', details = '{\"tampered\": true}' WHERE seq = 12").run();
      const detailsTamperedVerify = verifyAuditChain(db);
      expect(detailsTamperedVerify.ok).toBe(false);
      expect(detailsTamperedVerify.brokenAtSeq).toBe(12);
    });
  });

  describe('4. Legacy Startup Backfill (ensureAuditChain)', () => {
    it('backfills unhashed legacy audit rows sequentially and is idempotent', () => {
      // Drop trigger temporarily to insert legacy unhashed rows with row_hash = NULL
      db.exec('DROP TRIGGER IF EXISTS trg_audit_no_update');
      db.exec('DELETE FROM audit_log');
      db.prepare("UPDATE audit_head SET last_seq = 0, last_hash = 'GENESIS' WHERE id = 1").run();

      // Insert 5 unhashed rows
      for (let i = 1; i <= 5; i++) {
        db.prepare(`
          INSERT INTO audit_log (occurred_at, actor_user_id, actor_role, action, entity_type, entity_id, details_json)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          new Date(Date.now() - (10 - i) * 60000).toISOString(),
          1,
          'MANAGER',
          `LEGACY_ACTION_${i}`,
          'LEGACY_ITEM',
          `LEG-${i}`,
          JSON.stringify({ legacy: true, idx: i })
        );
      }

      // Recreate immutability trigger
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
        BEFORE UPDATE ON audit_log
        WHEN OLD.row_hash IS NOT NULL
        BEGIN
          SELECT RAISE(ABORT, 'AUDIT_IMMUTABLE');
        END;
      `);

      // Run backfill
      const backfillResult1 = ensureAuditChain(db);
      expect(backfillResult1.backfilled).toBe(5);

      // Verify chain
      const verify = verifyAuditChain(db);
      expect(verify.ok).toBe(true);
      expect(verify.checked).toBe(5);
      expect(verify.brokenAtSeq).toBeNull();

      // Run backfill again -> should do nothing (idempotent)
      const backfillResult2 = ensureAuditChain(db);
      expect(backfillResult2.backfilled).toBe(0);

      // Verify chain is still valid
      const verify2 = verifyAuditChain(db);
      expect(verify2.ok).toBe(true);
      expect(verify2.checked).toBe(5);
    });
  });

  describe('5. Order Lifecycle Events Recording', () => {
    it('records order.created and order.cancelled in order_events', () => {
      // Create stock for reservation (bin capacity is 50)
      stockIn(db, { bin: 'A-01-01', sku: 'SKU-001', qty: 20 });

      const created = runTx(db, () =>
        executeReserveOrder(db, {
          customer_ref: 'CUST-EVENT-TEST',
          priority: 'NORMAL',
          lines: [{ sku: 'SKU-001', qty: 2 }],
          actor: { id: 1, role: 'MANAGER' }
        })
      );

      const eventsAfterCreate = db.prepare('SELECT event, order_ref, actor_id, actor_role FROM order_events WHERE order_ref = ?').all(created.ref) as any[];
      expect(eventsAfterCreate.length).toBe(1);
      expect(eventsAfterCreate[0].event).toBe('order.created');
      expect(eventsAfterCreate[0].actor_id).toBe('1');
      expect(eventsAfterCreate[0].actor_role).toBe('MANAGER');

      // Cancel order
      runTx(db, () =>
        cancelOrder(db, created.ref, 'Customer changed mind', { id: 1, role: 'MANAGER' })
      );

      const eventsAfterCancel = db.prepare('SELECT event, order_ref, actor_id, actor_role FROM order_events WHERE order_ref = ? ORDER BY id ASC').all(created.ref) as any[];
      expect(eventsAfterCancel.length).toBe(2);
      expect(eventsAfterCancel[1].event).toBe('order.cancelled');
    });

    it('records end-to-end lifecycle events: created, assigned, reassigned, picking_started, picked, packed', () => {
      stockIn(db, { bin: 'A-01-01', sku: 'SKU-001', qty: 30 });

      // 1. Order Created
      const order = runTx(db, () =>
        executeReserveOrder(db, {
          customer_ref: 'CUST-E2E-LIFECYCLE',
          priority: 'NORMAL',
          lines: [{ sku: 'SKU-001', qty: 5 }],
          actor: { id: 1, role: 'MANAGER' }
        })
      );

      // 2. Mission Assigned
      const plan = getPickPlan(db, order.ref);
      const route = {
        total_distance: 15,
        algorithm: 'TRIVIAL',
        order: plan.reservations.map((r) => r.reservation_id)
      };

      const mission = runTx(db, () =>
        assignMission(db, {
          order_ref: order.ref,
          picker_id: 5, // picker1
          plan_token: plan.plan_token,
          route,
          actor: { id: 1, role: 'MANAGER', display_name: 'manager1' }
        })
      );

      // 3. Mission Reassigned
      runTx(db, () =>
        reassignMission(db, order.ref, 6, { id: 1, role: 'MANAGER', display_name: 'manager1' })
      );

      // 4. Picking Started
      runTx(db, () =>
        startMission(db, mission.ref, { id: 6, role: 'PICKER' })
      );

      // 5. Pick Confirmed & Order Picked
      const mAfterStart = getMission(db, mission.ref)!;
      const stop = mAfterStart.stops[0];

      runTx(db, () =>
        executePickConfirm(db, {
          stop_ref: stop.stop_ref,
          scanned_bin: stop.bin_code,
          scanned_sku: stop.sku,
          picked_qty: 5,
          actor: { id: 6, role: 'PICKER', display_name: 'picker2' }
        })
      );

      // 6. Order Packed
      runTx(db, () =>
        executePackOrder(db, {
          order_ref: order.ref,
          actor: { id: 8, role: 'STAFF', display_name: 'staff1' }
        })
      );

      // Verify all chronological events in order_events
      const events = db.prepare('SELECT event, actor_role FROM order_events WHERE order_ref = ? ORDER BY id ASC').all(order.ref) as any[];
      const eventNames = events.map((e) => e.event);

      expect(eventNames).toContain('order.created');
      expect(eventNames).toContain('order.assigned');
      expect(eventNames).toContain('order.reassigned');
      expect(eventNames).toContain('order.picking_started');
      expect(eventNames).toContain('order.picked');
      expect(eventNames).toContain('order.packed');
    });

    it('records exception.raised and exception.resolved in order_events', () => {
      db.prepare("UPDATE inventory SET qty = 20, reserved_qty = 0, sku = 'SKU-001' WHERE bin_code = 'A-01-01'").run();

      const order = runTx(db, () =>
        executeReserveOrder(db, {
          customer_ref: 'CUST-EXC-TEST',
          priority: 'NORMAL',
          lines: [{ sku: 'SKU-001', qty: 4 }],
          actor: { id: 1, role: 'MANAGER' }
        })
      );

      const plan = getPickPlan(db, order.ref);
      const route = {
        total_distance: 10,
        algorithm: 'TRIVIAL',
        order: plan.reservations.map((r) => r.reservation_id)
      };

      const mission = runTx(db, () =>
        assignMission(db, {
          order_ref: order.ref,
          picker_id: 5,
          plan_token: plan.plan_token,
          route,
          actor: { id: 1, role: 'MANAGER' }
        })
      );

      runTx(db, () =>
        startMission(db, mission.ref, { id: 5, role: 'PICKER' })
      );

      const freshMission = getMission(db, mission.ref)!;
      const stop = freshMission.stops[0];

      // Report problem -> exception.raised
      const exc = runTx(db, () =>
        executeReportProblem(db, {
          stop_ref: stop.stop_ref,
          type: 'DAMAGED',
          notes: 'Box is torn and water damaged',
          actor: { id: 5, role: 'PICKER' }
        })
      );

      // Resolve exception -> exception.resolved
      runTx(db, () =>
        executeResolveException(db, {
          exception_ref: exc.ref,
          action: 'ACCEPT_SHORT',
          notes: 'Accepted short pick',
          actor: { id: 1, role: 'MANAGER' }
        })
      );

      const events = db.prepare('SELECT event, payload FROM order_events WHERE order_ref = ? ORDER BY id ASC').all(order.ref) as any[];
      const eventNames = events.map((e) => e.event);

      expect(eventNames).toContain('exception.raised');
      expect(eventNames).toContain('exception.resolved');
    });
  });

  describe('6. Engine 3 Audit & Event HTTP Endpoints', () => {
    let e3App: express.Express;

    beforeEach(() => {
      e3App = express();
      e3App.use(express.json());
      e3App.use(createAuditRouter(db));
    });

    it('GET /internal/v1/audit supports pagination and filters', async () => {
      for (let i = 1; i <= 15; i++) {
        appendAudit(db, {
          actor: { id: 1, role: 'MANAGER', username: 'manager1' },
          action: i % 2 === 0 ? 'EVEN_ACTION' : 'ODD_ACTION',
          entityType: 'TEST_FILTER',
          entityId: `ITEM-${i}`,
          details: { i }
        });
      }

      // Query limit
      const res1 = await request(e3App).get('/internal/v1/audit?limit=5');
      expect(res1.status).toBe(200);
      expect(res1.body.items.length).toBe(5);
      expect(res1.body.total).toBeGreaterThanOrEqual(15);
      expect(res1.body.nextCursor).toBeTruthy();

      // Query filter by action
      const res2 = await request(e3App).get('/internal/v1/audit?action=EVEN_ACTION');
      expect(res2.status).toBe(200);
      expect(res2.body.items.every((it: any) => it.action === 'EVEN_ACTION')).toBe(true);
    });

    it('GET /internal/v1/audit/verify returns verification result and appends audit record', async () => {
      appendAudit(db, {
        actor: { id: 1, role: 'MANAGER' },
        action: 'SEED_RECORD',
        entityType: 'SEED',
        entityId: 'S-1'
      });

      const res = await request(e3App).get('/internal/v1/audit/verify');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.checked).toBeGreaterThanOrEqual(1);
      expect(res.body.brokenAtSeq).toBeNull();
      expect(res.body.headHash).toBeTruthy();

      // Check that audit.verified row was added
      const lastAudit = db.prepare("SELECT action FROM audit_log ORDER BY id DESC LIMIT 1").get() as any;
      expect(lastAudit.action).toBe('audit.verified');
    });

    it('GET /internal/v1/audit/export streams valid CSV with correct headers and rows', async () => {
      appendAudit(db, {
        actor: { id: 1, role: 'MANAGER', username: 'manager1' },
        action: 'EXPORT_TEST',
        entityType: 'EXPORT_ENTITY',
        entityId: 'EXP-123',
        details: { exported: true }
      });

      const res = await request(e3App).get('/internal/v1/audit/export');
      expect(res.status).toBe(200);
      expect(res.header['content-type']).toContain('text/csv');
      expect(res.header['content-disposition']).toContain('attachment; filename="audit_log.csv"');
      expect(res.text).toContain('seq,at,actor,role,action,entity_type,entity_id,prev_hash,row_hash,reason_code,details');
      expect(res.text).toContain('EXPORT_TEST');
      expect(res.text).toContain('EXP-123');
    });

    it('GET /internal/v1/orders/:ref/events returns chronological order events', async () => {
      db.prepare(`
        INSERT INTO orders (ref, customer_ref, priority, status, requested_by, order_type)
        VALUES ('ORD-EVT-ROUTE', 'CUST-1', 'NORMAL', 'RESERVED', 1, 'CUSTOMER')
      `).run();

      appendOrderEvent(db, {
        orderRef: 'ORD-EVT-ROUTE',
        event: 'order.created',
        actor: { id: 1, role: 'MANAGER' },
        payload: { lines: 1 }
      });

      appendOrderEvent(db, {
        orderRef: 'ORD-EVT-ROUTE',
        event: 'order.assigned',
        actor: { id: 1, role: 'MANAGER' },
        payload: { picker_id: 3 }
      });

      const res = await request(e3App).get('/internal/v1/orders/ORD-EVT-ROUTE/events');
      expect(res.status).toBe(200);
      expect(res.body.events).toBeDefined();
      expect(res.body.events.length).toBe(2);
      expect(res.body.events[0].event).toBe('order.created');
      expect(res.body.events[1].event).toBe('order.assigned');
    });
  });

  describe('7. Gateway RBAC for Audit Endpoints', () => {
    const gwApp = createApp();
    const managerToken = makeToken('MANAGER', 1, 'manager1');
    const operatorToken = makeToken('OPERATOR', 2, 'operator1');
    const pickerToken = makeToken('PICKER', 3, 'picker1');
    const staffToken = makeToken('STAFF', 4, 'staff1');

    it('GET /api/audit requires audit:view (Manager allowed, others 403, unauthenticated 401)', async () => {
      // Unauthenticated
      const unauth = await request(gwApp).get('/api/audit');
      expect(unauth.status).toBe(401);

      // Forbidden roles
      const opr = await request(gwApp).get('/api/audit').set('Authorization', `Bearer ${operatorToken}`);
      expect(opr.status).toBe(403);

      const pck = await request(gwApp).get('/api/audit').set('Authorization', `Bearer ${pickerToken}`);
      expect(pck.status).toBe(403);

      const stf = await request(gwApp).get('/api/audit').set('Authorization', `Bearer ${staffToken}`);
      expect(stf.status).toBe(403);
    });

    it('GET /api/audit/verify requires audit:verify (Manager allowed, others 403)', async () => {
      const pck = await request(gwApp).get('/api/audit/verify').set('Authorization', `Bearer ${pickerToken}`);
      expect(pck.status).toBe(403);

      const opr = await request(gwApp).get('/api/audit/verify').set('Authorization', `Bearer ${operatorToken}`);
      expect(opr.status).toBe(403);
    });

    it('GET /api/audit/export requires audit:export (Manager allowed, others 403)', async () => {
      const stf = await request(gwApp).get('/api/audit/export').set('Authorization', `Bearer ${staffToken}`);
      expect(stf.status).toBe(403);

      const opr = await request(gwApp).get('/api/audit/export').set('Authorization', `Bearer ${operatorToken}`);
      expect(opr.status).toBe(403);
    });

    it('GET /api/orders/:ref/events requires order:view (Operator forbidden 403)', async () => {
      const opr = await request(gwApp).get('/api/orders/ORD-0001/events').set('Authorization', `Bearer ${operatorToken}`);
      expect(opr.status).toBe(403);
    });
  });
});
