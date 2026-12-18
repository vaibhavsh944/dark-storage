import Database from 'better-sqlite3';
const db = new Database('./data/warehouse.db');

console.log('PACK SCANS COLUMNS:', db.prepare("PRAGMA table_info(pack_scans)").all().map(c => c.name));
console.log('PACK SCANS:', db.prepare("SELECT * FROM pack_scans WHERE session_id = 1").all());
