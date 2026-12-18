const Database = require('better-sqlite3');
const db = new Database('data/warehouse.db', { readonly: true });
console.log('products columns', db.prepare('PRAGMA table_info(products)').all());
console.log('products', db.prepare('SELECT sku,name,barcode,weight_g FROM products LIMIT 30').all());
console.log('totes', db.prepare('SELECT * FROM totes').all());
console.log('orders', db.prepare('SELECT id,ref,status,requested_by,customer_ref FROM orders ORDER BY id DESC LIMIT 12').all());
console.log('pack_sessions', db.prepare('SELECT * FROM pack_sessions ORDER BY id DESC LIMIT 5').all());
console.log('order_lines', db.prepare('SELECT * FROM order_lines WHERE order_id IN (SELECT id FROM orders ORDER BY id DESC LIMIT 3)').all());
