const express = require('express');
const router = express.Router();
const db = require('../database');
const { authenticateAdmin, authenticateVendor, authenticateAny } = require('../middleware/auth');

function generateOrderNumber() {
  const now = new Date();
  const date = now.getFullYear().toString().slice(-2) + String(now.getMonth()+1).padStart(2,'0') + String(now.getDate()).padStart(2,'0');
  const random = require('crypto').randomBytes(4).toString('hex').toUpperCase();
  return `AF${date}${random}`;
}

// Vendor: Place order
router.post('/', authenticateVendor, (req, res) => {
  const { items, delivery_address, delivery_date, special_instructions, delivery_charges } = req.body;
  if (!items || !Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Order items are required' });
  
  const vendor = db.prepare('SELECT * FROM vendors WHERE id = ? AND status = ?').get(req.user.id, 'approved');
  if (!vendor) return res.status(403).json({ error: 'Your account is not approved for ordering' });
  
  // Validate items and calculate totals
  let subtotal = 0;
  const validatedItems = [];
  const seen = new Set();
  for (const item of items) {
    if (!item || !Number.isInteger(Number(item.vegetable_id)) || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || seen.has(Number(item.vegetable_id))) return res.status(400).json({error:'Invalid or duplicate order item'});
    seen.add(Number(item.vegetable_id));
    item.quantity = Number(item.quantity);
    const veg = db.prepare('SELECT * FROM vegetables WHERE id = ? AND is_available = 1').get(item.vegetable_id);
    if (!veg) return res.status(400).json({ error: `Vegetable ID ${item.vegetable_id} not found or unavailable` });
    if (item.quantity < veg.min_order_qty) return res.status(400).json({ error: `Minimum order for ${veg.name} is ${veg.min_order_qty} ${veg.unit}` });
    if (item.quantity > veg.stock_kg) return res.status(400).json({ error: `Insufficient stock for ${veg.name}. Available: ${veg.stock_kg} kg` });
    const amount = Math.round(item.quantity * veg.price_per_kg * 100)/100;
    subtotal += amount;
    validatedItems.push({ vegetable_id: veg.id, vegetable_name: veg.name, quantity: item.quantity, unit: veg.unit, rate: veg.price_per_kg, amount });
  }
  
  const deliveryCharges = subtotal > 2000 ? 0 : 50;
  const totalAmount = subtotal + deliveryCharges;
  const orderNumber = generateOrderNumber();
  
  const insertOrder = db.transaction(() => {
    const orderResult = db.prepare(`INSERT INTO orders (order_number, vendor_id, delivery_address, delivery_date, special_instructions, subtotal, delivery_charges, total_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      orderNumber, req.user.id, delivery_address || vendor.address, delivery_date || null, special_instructions || '', subtotal, deliveryCharges, totalAmount
    );
    const orderId = orderResult.lastInsertRowid;
    
    for (const item of validatedItems) {
      db.prepare('INSERT INTO order_items (order_id, vegetable_id, vegetable_name, quantity, unit, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?)').run(orderId, item.vegetable_id, item.vegetable_name, item.quantity, item.unit, item.rate, item.amount);
      // Deduct stock
      db.prepare('UPDATE vegetables SET stock_kg = stock_kg - ? WHERE id = ?').run(item.quantity, item.vegetable_id);
      db.prepare('INSERT INTO stock_history (vegetable_id, change_type, quantity_change, notes) VALUES (?, ?, ?, ?)').run(item.vegetable_id, 'sale', -item.quantity, `Order ${orderNumber}`);
    }
    
    // Add to vendor ledger
    const lastLedger = db.prepare('SELECT balance FROM vendor_ledger WHERE vendor_id = ? ORDER BY id DESC LIMIT 1').get(req.user.id);
    const prevBalance = lastLedger ? lastLedger.balance : (vendor.opening_balance || 0);
    db.prepare('INSERT INTO vendor_ledger (vendor_id, transaction_type, description, debit, credit, balance, reference_id, reference_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      req.user.id, 'order', `Order ${orderNumber}`, totalAmount, 0, prevBalance + totalAmount, orderId, 'order'
    );
    
    return orderId;
  });
  
  const orderId = insertOrder();
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  res.status(201).json({ message: 'Order placed successfully', order_number: orderNumber, order_id: orderId, order });
});

// Vendor: Get own orders
router.get('/my', authenticateVendor, (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  let query = 'SELECT * FROM orders WHERE vendor_id = ?';
  const params = [req.user.id];
  if (status) { query += ' AND order_status = ?'; params.push(status); }
  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), (parseInt(page)-1) * parseInt(limit));
  const orders = db.prepare(query).all(...params);
  orders.forEach(o => { o.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id); });
  const total = db.prepare('SELECT COUNT(*) as count FROM orders WHERE vendor_id = ?' + (status ? ' AND order_status = ?' : '')).get(...[req.user.id, ...(status ? [status] : [])]);
  res.json({ orders, total: total.count, page: parseInt(page), pages: Math.ceil(total.count / parseInt(limit)) });
});

// Vendor: Get specific order
router.get('/my/:id', authenticateVendor, (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND vendor_id = ?').get(req.params.id, req.user.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.json(order);
});

// Admin: Get all orders
router.get('/', authenticateAdmin, (req, res) => {
  const { status, vendor_id, search, date_from, date_to, page = 1, limit = 20 } = req.query;
  let query = `SELECT o.*, v.name as vendor_name, v.shop_name, v.mobile FROM orders o JOIN vendors v ON o.vendor_id = v.id WHERE 1=1`;
  const params = [];
  if (status) { query += ' AND o.order_status = ?'; params.push(status); }
  if (vendor_id) { query += ' AND o.vendor_id = ?'; params.push(vendor_id); }
  if (search) { query += ' AND (o.order_number LIKE ? OR v.name LIKE ? OR v.shop_name LIKE ?)'; params.push('%'+search+'%','%'+search+'%','%'+search+'%'); }
  if (date_from) { query += ' AND DATE(o.created_at) >= ?'; params.push(date_from); }
  if (date_to) { query += ' AND DATE(o.created_at) <= ?'; params.push(date_to); }
  
  const countQuery = query.replace('SELECT o.*, v.name as vendor_name, v.shop_name, v.mobile', 'SELECT COUNT(*) as count');
  const total = db.prepare(countQuery).get(...params);
  
  query += ' ORDER BY o.created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), (parseInt(page)-1) * parseInt(limit));
  
  const orders = db.prepare(query).all(...params);
  orders.forEach(o => { o.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id); });
  res.json({ orders, total: total.count, page: parseInt(page), pages: Math.ceil(total.count / parseInt(limit)) });
});

// Admin: Get single order
router.get('/:id', authenticateAdmin, (req, res) => {
  const order = db.prepare('SELECT o.*, v.name as vendor_name, v.shop_name, v.mobile, v.address FROM orders o JOIN vendors v ON o.vendor_id = v.id WHERE o.id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.json(order);
});

// Admin: Update order status
router.patch('/:id/status', authenticateAdmin, (req, res) => {
  const { order_status, payment_status, notes, discount } = req.body;
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  
  if (order_status && !['pending','accepted','packed','dispatched','delivered','cancelled'].includes(order_status)) return res.status(400).json({error:'Invalid order status'});
  if (order.order_status === 'cancelled' && order_status && order_status !== 'cancelled') return res.status(409).json({error:'Cancelled orders cannot be reopened; create a new order.'});
  let newDiscount = discount !== undefined ? Number(discount) : order.discount;
  if (!Number.isFinite(newDiscount) || newDiscount < 0 || newDiscount > order.subtotal + order.delivery_charges) return res.status(400).json({error:'Invalid discount'});
  if (order.order_status === 'cancelled' && newDiscount !== order.discount) return res.status(409).json({error:'Cancelled order cannot be edited'});
  let newTotal = order.subtotal + order.delivery_charges - newDiscount;
  
  const paid = db.prepare('SELECT COALESCE(SUM(amount),0) total FROM payments WHERE order_id=?').get(order.id).total;
  const computedStatus = paid >= newTotal ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  db.transaction(() => {
  db.prepare(`UPDATE orders SET 
    order_status = COALESCE(?, order_status),
    payment_status = COALESCE(?, payment_status),
    notes = COALESCE(?, notes),
    discount = ?,
    total_amount = ?,
    updated_at = CURRENT_TIMESTAMP
    WHERE id = ?`).run(order_status || null, computedStatus, notes ?? null, newDiscount, newTotal, req.params.id);
  
  const delta = newTotal - order.total_amount;
  if (delta && order_status !== 'cancelled') {
    const last = db.prepare('SELECT balance FROM vendor_ledger WHERE vendor_id=? ORDER BY id DESC LIMIT 1').get(order.vendor_id);
    db.prepare('INSERT INTO vendor_ledger (vendor_id,transaction_type,description,debit,credit,balance,reference_id,reference_type) VALUES (?,?,?,?,?,?,?,?)').run(order.vendor_id,'adjustment','Discount adjustment '+order.order_number,Math.max(0,delta),Math.max(0,-delta),(last?.balance||0)+delta,order.id,'order');
  }
  // If cancelled, restore stock
  if (order_status === 'cancelled' && order.order_status !== 'cancelled') {
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
    items.forEach(item => {
      db.prepare('UPDATE vegetables SET stock_kg = stock_kg + ? WHERE id = ?').run(item.quantity, item.vegetable_id);
    });
    // Update ledger
    const lastLedger = db.prepare('SELECT balance FROM vendor_ledger WHERE vendor_id = ? ORDER BY id DESC LIMIT 1').get(order.vendor_id);
    const prevBalance = lastLedger ? lastLedger.balance : 0;
    db.prepare('INSERT INTO vendor_ledger (vendor_id, transaction_type, description, debit, credit, balance, reference_id, reference_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      order.vendor_id, 'cancellation', `Order ${order.order_number} cancelled`, 0, order.total_amount, prevBalance - order.total_amount, order.id, 'order'
    );
  }
  
  })();
  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  res.json({ message: 'Order updated successfully', order: updated });
});

module.exports = router;
