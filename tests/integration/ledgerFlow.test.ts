import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { ROLE_PERMISSIONS, Role } from '@dark-storage/shared';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import { postLedger, reconcileLedger } from '../../services/engine3-inventory/src/ledger/postLedger.js';
import { backfillOpeningLedger } from '../../services/engine3-inventory/src/ledger/backfillOpeningLedger.js';
import { createReceipt } from '../../services/engine3-inventory/src/domain/receivingRepo.js';
import { executePutaway, executeRelocate } from '../../services/engine3-inventory/src/domain/putawayRepo.js';
import { createLedgerRouter } from '../../services/engine3-inventory/src/routes/ledger.js';
import { createApp as createGatewayApp } from '../../services/gateway/src/server.js';
import { config as gatewayConfig } from '../../services/gateway/src/config.js';

function makeToken(role: Role, id: number = 1, username: string = 'testuser'): string {
  return jwt.sign(
    {
      sub: id,
      role,
      name: username,
      permissions: ROLE_PERMISSIONS[role]
    },
    gatewayConfig.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

describe('Phase 4: Append-Only Stock Ledger & Reconciliation', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);
  });

  describe('1. Backfill Opening Ledger', () => {
    it('backfills existing inventory and staged receipts into ledger_entries idempotently', () => {
      // Setup some opening inventory in bin A-01-01
      db.prepare(`
        UPDATE inventory
        SET sku = 'SKU-001', qty = 25, reserved_qty = 0
        WHERE bin_code = 'A-01-01'
      `).run();

      // Run backfill
      backfillOpeningLedger(db);

      // Verify entries
      const entries = db.prepare('SELECT * FROM ledger_entries WHERE entry_type = \'OPENING\'').all() as any[];
      expect(entries.length).toBeGreaterThanOrEqual(1);

      const entry = entries.find(e => e.to_loc === 'BIN:A-01-01');
      expect(entry).toBeDefined();
      expect(entry.qty).toBe(25);
      expect(entry.sku).toBe('SKU-001');
      expect(entry.from_loc).toBe('EXT');

      // Verify reconciliation
      const rec = reconcileLedger(db);
      expect(rec.ok).toBe(true);
      expect(rec.zeroSumOk).toBe(true);
      expect(rec.mismatches).toHaveLength(0);

      // Idempotency: running again does not duplicate
      backfillOpeningLedger(db);
      const entriesAfter = db.prepare('SELECT * FROM ledger_entries WHERE entry_type = \'OPENING\'').all();
      expect(entriesAfter.length).toBe(entries.length);
    });
  });

  describe('2. Inbound Receiving -> Putaway -> Relocate End-to-End Flow', () => {
    it('executes full flow through postLedger and maintains zero-sum ledger reconciliation', () => {
      const operator = { id: 3, name: 'operator1', display_name: 'Operator 1', role: 'OPERATOR' };

      // Step 1: Inbound Receiving (EXT -> STAGED)
      const receipt = createReceipt(db, {
        supplier: 'Acme Corp',
        reference_no: 'PO-2026-001',
        lines: [{ sku: 'SKU-001', qty: 20 }],
        actor: operator
      });

      expect(receipt.ref).toBeDefined();
      expect(receipt.lines).toHaveLength(1);
      const receiptLine = receipt.lines[0];

      // Check ledger after receive
      const rcvEntries = db.prepare('SELECT * FROM ledger_entries WHERE ref_id = ?').all(receipt.ref) as any[];
      expect(rcvEntries.length).toBe(1);
      expect(rcvEntries[0].from_loc).toBe('EXT');
      expect(rcvEntries[0].to_loc).toBe(`STAGED:${receipt.ref}`);
      expect(rcvEntries[0].qty).toBe(20);

      // Step 2: Putaway (STAGED -> BIN)
      const putawayResult = executePutaway(db, {
        receipt_line_id: receiptLine.line_id,
        dest_bin: 'A-01-01',
        qty: 15,
        actor: operator
      });

      expect(putawayResult.ref).toBeDefined();
      expect(putawayResult.qty).toBe(15);
      expect(putawayResult.dest_bin).toBe('A-01-01');

      // Verify inventory projection
      const invAfterPutaway = db.prepare('SELECT * FROM inventory WHERE bin_code = ?').get('A-01-01') as any;
      expect(invAfterPutaway.qty).toBe(15);
      expect(invAfterPutaway.sku).toBe('SKU-001');

      // Verify bin projection
      const binAfterPutaway = db.prepare('SELECT current_qty, current_sku FROM bins WHERE code = ?').get('A-01-01') as any;
      expect(binAfterPutaway.current_qty).toBe(15);
      expect(binAfterPutaway.current_sku).toBe('SKU-001');

      // Verify location balances
      const stagedBal = db.prepare('SELECT qty FROM location_balances WHERE location_key = ?').get(`STAGED:${receipt.ref}`) as any;
      expect(stagedBal.qty).toBe(5); // 20 - 15 = 5

      const binBal = db.prepare('SELECT qty FROM location_balances WHERE location_key = ?').get('BIN:A-01-01') as any;
      expect(binBal.qty).toBe(15);

      // Step 3: Relocation (BIN:A-01-01 -> BIN:A-01-02)
      const relocateResult = executeRelocate(db, {
        from_bin: 'A-01-01',
        to_bin: 'A-01-02',
        qty: 7,
        actor: operator
      });

      expect(relocateResult.qty).toBe(7);
      expect(relocateResult.from_bin).toBe('A-01-01');
      expect(relocateResult.to_bin).toBe('A-01-02');

      // Verify projections on both bins
      const invSource = db.prepare('SELECT * FROM inventory WHERE bin_code = ?').get('A-01-01') as any;
      expect(invSource.qty).toBe(8); // 15 - 7 = 8

      const invDest = db.prepare('SELECT * FROM inventory WHERE bin_code = ?').get('A-01-02') as any;
      expect(invDest.qty).toBe(7);
      expect(invDest.sku).toBe('SKU-001');

      // Reconcile ledger
      const rec = reconcileLedger(db);
      expect(rec.ok).toBe(true);
      expect(rec.zeroSumOk).toBe(true);
      expect(rec.mismatches).toHaveLength(0);
    });
  });

  describe('3. Engine 3 Internal Ledger API', () => {
    it('GET /internal/v1/ledger and /internal/v1/ledger/reconcile return valid data', async () => {
      // Put stock into bin
      db.transaction(() => {
        postLedger(
          db,
          [
            {
              sku: 'SKU-001',
              lotId: 'LOT-TEST-001',
              qty: 12,
              from: 'EXT',
              to: 'BIN:A-01-01',
              type: 'RECEIVE'
            }
          ],
          { id: 1 }
        );
      })();

      const app = express();
      app.use(createLedgerRouter(db));

      // Test reconcile
      const recRes = await request(app).get('/internal/v1/ledger/reconcile');
      expect(recRes.status).toBe(200);
      expect(recRes.body.ok).toBe(true);
      expect(recRes.body.zeroSumOk).toBe(true);
      expect(recRes.body.mismatches).toHaveLength(0);

      // Test history
      const listRes = await request(app).get('/internal/v1/ledger?sku=SKU-001');
      expect(listRes.status).toBe(200);
      expect(listRes.body.ok).toBe(true);
      expect(listRes.body.data.length).toBeGreaterThanOrEqual(1);
      expect(listRes.body.data[0].sku).toBe('SKU-001');
      expect(listRes.body.balances.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('4. Gateway Ledger Endpoints & RBAC', () => {
    let gwApp: express.Express;

    beforeEach(() => {
      gwApp = createGatewayApp();
    });

    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(gwApp).get('/api/ledger');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');

      const recRes = await request(gwApp).get('/api/ledger/reconcile');
      expect(recRes.status).toBe(401);
      expect(recRes.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('allows Manager and Operator with inventory:view to view ledger history and reconcile', async () => {
      const mgrToken = makeToken('MANAGER', 1, 'manager1');
      const oprToken = makeToken('OPERATOR', 3, 'operator1');

      // Manager
      const mgrRes = await request(gwApp)
        .get('/api/ledger')
        .set('Authorization', `Bearer ${mgrToken}`);
      // Either 200 (if Engine 3 mock/live) or 503 if Engine 3 not running in background
      // Status must not be 401 or 403
      expect([200, 503]).toContain(mgrRes.status);
      expect(mgrRes.status).not.toBe(401);
      expect(mgrRes.status).not.toBe(403);

      // Operator
      const oprRes = await request(gwApp)
        .get('/api/ledger')
        .set('Authorization', `Bearer ${oprToken}`);
      expect([200, 503]).toContain(oprRes.status);
      expect(oprRes.status).not.toBe(401);
      expect(oprRes.status).not.toBe(403);
    });
  });
});
