import Database from 'better-sqlite3';
import { verifyAuditChain } from '../services/engine3-inventory/src/domain/audit.js';
import { reconcileLedger } from '../services/engine3-inventory/src/ledger/postLedger.js';

const db = new Database('./data/warehouse.db');
const audit = verifyAuditChain(db);
console.log('AUDIT_VERIFY:', JSON.stringify(audit));
const ledger = reconcileLedger(db);
console.log('LEDGER_RECONCILE:', JSON.stringify(ledger));
db.close();
