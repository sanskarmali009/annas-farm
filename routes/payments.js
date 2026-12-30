const express = require('express');
const router = express.Router();
const db = require('../database');
const { authenticateAdmin, authenticateVendor } = require('../middleware/auth');

// Admin: Record payment
router.post('/', authenticateAdmin, (req, res) => {
  const { vendor_id, order_id, amount, payment_method, payment_date, reference_number, notes } = req.body;
  if (!vendor_id || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return res.status(400).json({ error: 'Vendor ID and amount are required' });
  const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendor_id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  
  if (order_id && !db.prepare("SELECT id FROM orders WHERE id=? AND vendor_id=? AND order_status!='cancelled'").get(order_id,vendor_id)) return res.status(400).json({error:'Order does not belong to this vendor or is cancelled'});
  const result = db.transaction(() => {
  const inserted = db.prepare(`INSERT INTO payments (vendor_id, order_id, amount, payment_method, payment_date, reference_number, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    vendor_id, order_id || null, parseFloat(amount), payment_method || 'cash',
    payment_date || new Date().toISOString(), reference_number || null, notes || null, req.user.id
  );
  
  // If linked to order, update payment status
  if (order_id) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(order_id);
    if (order) {
      const totalPaid = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE order_id = ?').get(order_id);
      let paymentStatus = 'unpaid';
      if (totalPaid.total >= order.total_amount) paymentStatus = 'paid';
      else if (totalPaid.total > 0) paymentStatus = 'partial';
      db.prepare('UPDATE orders SET payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(paymentStatus, order_id);
    }
  }
  
  // Update vendor ledger
  const lastLedger = db.prepare('SELECT balance FROM vendor_ledger WHERE vendor_id = ? ORDER BY id DESC LIMIT 1').get(vendor_id);
  const prevBalance = lastLedger ? lastLedger.balance : (vendor.opening_balance || 0);
  db.prepare('INSERT INTO vendor_ledger (vendor_id, transaction_type, description, debit, credit, balance, reference_id, reference_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    vendor_id, 'payment', `Payment received - ${payment_method || 'cash'}${reference_number ? ' Ref: ' + reference_number : ''}`,
    0, parseFloat(amount), prevBalance - parseFloat(amount), inserted.lastInsertRowid, 'payment'
  );
  
  return inserted;
  })();
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ message: 'Payment recorded successfully', payment });
});

// Admin: Get all payments
router.get('/', authenticateAdmin, (req, res) => {
  const { vendor_id, date_from, date_to, page = 1, limit = 20 } = req.query;
  let query = `SELECT p.*, v.name as vendor_name, v.shop_name FROM payments p JOIN vendors v ON p.vendor_id = v.id WHERE 1=1`;
  const params = [];
  if (vendor_id) { query += ' AND p.vendor_id = ?'; params.push(vendor_id); }
  if (date_from) { query += ' AND DATE(p.payment_date) >= ?'; params.push(date_from); }
  if (date_to) { query += ' AND DATE(p.payment_date) <= ?'; params.push(date_to); }
  query += ' ORDER BY p.payment_date DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), (parseInt(page)-1)*parseInt(limit));
  const payments = db.prepare(query).all(...params);
  res.json(payments);
});

// Admin: Get vendor payment summary
router.get('/vendor/:vendor_id/summary', authenticateAdmin, (req, res) => {
  const vendor = db.prepare('SELECT id, name, shop_name, opening_balance FROM vendors WHERE id = ?').get(req.params.vendor_id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  
  const orders = db.prepare(`SELECT o.id, o.order_number, o.total_amount, o.payment_status, o.order_status, o.created_at,
    COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = o.id), 0) as amount_paid
    FROM orders o WHERE o.vendor_id = ? AND o.order_status != 'cancelled' ORDER BY o.created_at DESC`).all(req.params.vendor_id);
  
  const totalPurchases = orders.reduce((s, o) => s + o.total_amount, 0);
  const totalPaid = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE vendor_id = ?').get(req.params.vendor_id);
  const ledger = db.prepare('SELECT * FROM vendor_ledger WHERE vendor_id = ? ORDER BY transaction_date ASC').all(req.params.vendor_id);
  const payments = db.prepare('SELECT * FROM payments WHERE vendor_id = ? ORDER BY payment_date DESC').all(req.params.vendor_id);
  
  res.json({
    vendor,
    orders,
    payments,
    ledger,
    summary: {
      opening_balance: vendor.opening_balance,
      total_purchases: totalPurchases,
      total_paid: totalPaid.total,
      outstanding: vendor.opening_balance + totalPurchases - totalPaid.total
    }
  });
});

// Vendor: Get own payment history
router.get('/my', authenticateVendor, (req, res) => {
  const payments = db.prepare('SELECT * FROM payments WHERE vendor_id = ? ORDER BY payment_date DESC').all(req.user.id);
  const vendor = db.prepare('SELECT opening_balance FROM vendors WHERE id = ?').get(req.user.id);
  const totalPurchases = db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM orders WHERE vendor_id = ? AND order_status != 'cancelled'`).get(req.user.id);
  const totalPaid = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE vendor_id = ?').get(req.user.id);
  res.json({
    payments,
    summary: {
      opening_balance: vendor?.opening_balance || 0,
      total_purchases: totalPurchases.total,
      total_paid: totalPaid.total,
      outstanding: (vendor?.opening_balance || 0) + totalPurchases.total - totalPaid.total
    }
  });
});

module.exports = router;
