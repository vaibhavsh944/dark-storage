import express, { Express } from 'express';
import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { openDb } from './db/connection.js';
import { purgeOldIdempotencyKeys } from './domain/idempotency.js';
import { ensureAuditChain } from './audit/appendAudit.js';
import { backfillOpeningLedger } from './ledger/backfillOpeningLedger.js';
import { internalAuth } from './middleware/internalAuth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { createAuthRouter } from './routes/auth.js';
import { createProductsRouter } from './routes/products.js';
import { createIntegrityRouter } from './routes/integrity.js';
import { createInventoryRouter } from './routes/inventory.js';
import { createWarehouseRouter } from './routes/warehouse.js';
import { createReceiptsRouter } from './routes/receipts.js';
import { createCommandsRouter } from './routes/commands.js';
import { createPutawaysRouter } from './routes/putaways.js';
import { createOrdersRouter } from './routes/orders.js';
import { createMissionsRouter } from './routes/missions.js';
import { createPickingRouter } from './routes/picking.js';
import { createPackingRouter } from './routes/packing.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createOutboxRouter } from './routes/outbox.js';
import { createConfigRouter } from './routes/config.js';
import { createAuditRouter } from './routes/audit.js';
import { createLedgerRouter } from './routes/ledger.js';
import { createFloorTasksRouter } from './routes/floorTasks.js';
import { createDispatchRouter } from './routes/dispatch.js';
import { createExceptionsRouter } from './routes/exceptions.js';
import { createAdjustmentsRouter } from './routes/adjustments.js';
import { createPurchaseOrdersRouter } from './routes/purchaseOrders.js';
import { createRtvRouter } from './routes/rtv.js';
import { createReplenishmentRouter } from './routes/replenishment.js';
import { createReslotRouter } from './routes/reslot.js';
import { createCustomerAuthRouter } from './routes/customerAuth.js';
import { createStorefrontRouter } from './routes/storefront.js';
import { createCustomerOrdersRouter } from './routes/customerOrders.js';
import { createCustomerRequestsRouter } from './routes/customerRequests.js';
import { startBackgroundJobs, stopBackgroundJobs } from './jobs/index.js';

export function createApp(db: Database.Database): Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Public health check
  app.use(healthRouter);

  // Protected internal routes
  app.use(internalAuth);
  app.use(createAuthRouter(db));
  app.use(createProductsRouter(db));
  app.use(createIntegrityRouter(db));
  app.use('/internal/v1/inventory', createInventoryRouter(db));
  app.use('/internal/v1/warehouse', createWarehouseRouter(db));
  app.use('/internal/v1/receipts', createReceiptsRouter(db));
  app.use(createCommandsRouter(db));
  app.use('/internal/v1/putaways', createPutawaysRouter(db));
  app.use(createOrdersRouter(db));
  app.use(createMissionsRouter(db));
  app.use(createPickingRouter(db));
  app.use(createFloorTasksRouter(db));
  app.use(createPackingRouter(db));
  app.use(createDashboardRouter(db));
  app.use(createOutboxRouter(db));
  app.use(createConfigRouter(db));
  app.use(createAuditRouter(db));
  app.use(createLedgerRouter(db));
  app.use(createDispatchRouter(db));
  app.use(createExceptionsRouter(db));
  app.use(createAdjustmentsRouter(db));
  app.use('/internal/v1/purchase-orders', createPurchaseOrdersRouter(db));
  app.use('/internal/v1/rtv', createRtvRouter(db));
  app.use(createReplenishmentRouter(db));
  app.use(createReslotRouter(db));
  app.use(createCustomerAuthRouter(db));
  app.use(createStorefrontRouter(db));
  app.use('/internal/v1/customer/orders', createCustomerOrdersRouter(db));
  app.use('/internal/v1/customer', createCustomerRequestsRouter(db));
  app.use('/internal/v1/customer-requests', createCustomerRequestsRouter(db));

  // Error handler
  app.use(errorHandler);

  return app;
}

const isMain = process.argv[1] && (
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) ||
  path.resolve(process.argv[1]).replace(/\\/g, '/').endsWith('services/engine3-inventory/src/server.ts') ||
  path.resolve(process.argv[1]).replace(/\\/g, '/').endsWith('src/server.ts')
);

if (isMain) {
  fs.mkdirSync(path.dirname(config.WAREHOUSE_DB_PATH), { recursive: true });
  const db = openDb(config.WAREHOUSE_DB_PATH);

  try {
    ensureAuditChain(db);
  } catch (e) {
    console.warn('Could not ensure audit chain on startup:', e);
  }

  try {
    backfillOpeningLedger(db);
  } catch (e) {
    console.warn('Could not backfill opening ledger on startup:', e);
  }

  try {
    const purged = purgeOldIdempotencyKeys(db);
    if (purged > 0) {
      console.log(`Purged ${purged} expired idempotency keys on startup.`);
    }
  } catch (e) {
    console.warn('Could not purge idempotency keys on startup:', e);
  }

  const app = createApp(db);
  startBackgroundJobs(db);
  const server = app.listen(config.PORT, config.HOST, () => {
    console.log(`Engine 3 (Inventory) listening on http://${config.HOST}:${config.PORT}`);
  });

  const cleanup = () => {
    stopBackgroundJobs();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.on('SIGTERM', cleanup);
  process.on('SIGINT', cleanup);
}
