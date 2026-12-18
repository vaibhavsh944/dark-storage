import Database from 'better-sqlite3';
import { stockIn, recordMovement } from '../../services/engine3-inventory/src/domain/inventoryRepo.js';
import { nextRef } from '../../services/engine3-inventory/src/domain/ids.js';

export interface SeedBinStockArgs {
  bin: string;
  sku: string;
  qty: number;
  actorId?: number;
}

export function seedBinStock(db: Database.Database, args: SeedBinStockArgs): { movRef: string; adjRef: string } {
  const adjRef = nextRef(db, 'adjustment');

  stockIn(db, {
    bin: args.bin,
    sku: args.sku,
    qty: args.qty
  });

  const lastMov = db.prepare("SELECT ref FROM stock_movements ORDER BY id DESC LIMIT 1").get() as { ref: string } | undefined;
  const movRef = lastMov?.ref || 'MOV-0001';

  return { movRef, adjRef };
}
