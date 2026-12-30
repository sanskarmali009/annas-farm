const express = require('express');
const router = express.Router();
const db = require('../database');
const platform=require('../platform-db');
const bcrypt = require('bcryptjs');
const { authenticateAdmin, authenticateVendor } = require('../middleware/auth');

// Admin: Get all vendors
router.get('/', authenticateAdmin, (req, res) => {
  const { search, status } = req.query;
  let query = 'SELECT id, name, shop_name, mobile, email, address, city, status, opening_balance, created_at FROM vendors WHERE 1=1';
  const params = [];
  if (search) { query += ' AND (name LIKE ? OR shop_name LIKE ? OR mobile LIKE ?)'; params.push('%'+search+'%', '%'+search+'%', '%'+search+'%'); }
  if (status) { query += ' AND status = ?'; params.push(status); }
  query += ' ORDER BY created_at DESC';
  const vendors = db.prepare(query).all(...params);
  
  // Add totals
  vendors.forEach(v => {
    const totals = db.prepare(`SELECT 
      COALESCE(SUM(CASE WHEN o.order_status != 'cancelled' THEN o.total_amount ELSE 0 END), 0) as total_purchases,
      COALESCE((SELECT SUM(amount) FROM payments WHERE vendor_id = ?), 0) as total_paid
    FROM orders o WHERE o.vendor_id = ?`).get(v.id, v.id);
    v.total_purchases = totals.total_purchases;
    v.total_paid = totals.total_paid;
    v.outstanding = v.opening_balance + totals.total_purchases - totals.total_paid;
  });
  
  res.json(vendors);
});

// Admin: Get vendor by ID
router.get('/:id', authenticateAdmin, (req, res) => {
  const vendor = db.prepare('SELECT id, name, shop_name, mobile, email, address, city, status, opening_balance, created_at FROM vendors WHERE id = ?').get(req.params.id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  
  const totals = db.prepare(`SELECT 
    COALESCE(SUM(CASE WHEN o.order_status != 'cancelled' THEN o.total_amount ELSE 0 END), 0) as total_purchases,
    COUNT(*) as total_orders
  FROM orders o WHERE o.vendor_id = ?`).get(req.params.id);
  const paid = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE vendor_id = ?').get(req.params.id);
  
  vendor.total_purchases = totals.total_purchases;
  vendor.total_orders = totals.total_orders;
  vendor.total_paid = paid.total;
  vendor.outstanding = vendor.opening_balance + totals.total_purchases - paid.total;
  
  res.json(vendor);
});

// Admin: Update vendor
router.put('/:id', authenticateAdmin, (req, res) => {
  const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(req.params.id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  const { name, shop_name, mobile, email, address, city, status, opening_balance } = req.body;
  if(mobile && String(mobile)!==String(vendor.mobile)) return res.status(400).json({error:'Mobile number is a shared login identity and cannot be changed by suppliers'});
  db.prepare('UPDATE vendors SET name=?, shop_name=?, mobile=?, email=?, address=?, city=?, status=?, opening_balance=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(
    name || vendor.name, shop_name || vendor.shop_name, mobile || vendor.mobile, email !== undefined ? (email || null) : vendor.email,
    address !== undefined ? address : vendor.address, city !== undefined ? city : vendor.city,
    status || vendor.status, opening_balance !== undefined && Number.isFinite(Number(opening_balance)) ? Number(opening_balance) : vendor.opening_balance, req.params.id
  );
  res.json({ message: 'Vendor updated successfully' });
});

// Admin: Approve/block vendor
router.patch('/:id/status', authenticateAdmin, (req, res) => {
  const { status } = req.body;
  if (!['approved', 'pending', 'blocked'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const vendor = db.prepare('SELECT id FROM vendors WHERE id = ?').get(req.params.id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  db.prepare('UPDATE vendors SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(status, req.params.id);
  res.json({ message: `Vendor ${status} successfully` });
});

// Admin: Get vendor orders
router.get('/:id/orders', authenticateAdmin, (req, res) => {
  const orders = db.prepare(`SELECT o.*, v.name as vendor_name, v.shop_name FROM orders o JOIN vendors v ON o.vendor_id = v.id WHERE o.vendor_id = ? ORDER BY o.created_at DESC`).all(req.params.id);
  orders.forEach(o => {
    o.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id);
  });
  res.json(orders);
});

// Admin: Get vendor ledger
router.get('/:id/ledger', authenticateAdmin, (req, res) => {
  const vendor = db.prepare('SELECT id, name, shop_name, opening_balance FROM vendors WHERE id = ?').get(req.params.id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  
  const transactions = db.prepare('SELECT * FROM vendor_ledger WHERE vendor_id = ? ORDER BY transaction_date ASC').all(req.params.id);
  const payments = db.prepare('SELECT * FROM payments WHERE vendor_id = ? ORDER BY payment_date DESC').all(req.params.id);
  
  const totalPurchases = db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM orders WHERE vendor_id = ? AND order_status != 'cancelled'`).get(req.params.id);
  const totalPaid = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE vendor_id = ?').get(req.params.id);
  
  res.json({
    vendor,
    transactions,
    payments,
    summary: {
      opening_balance: vendor.opening_balance,
      total_purchases: totalPurchases.total,
      total_paid: totalPaid.total,
      outstanding: vendor.opening_balance + totalPurchases.total - totalPaid.total
    }
  });
});

// Vendor: Get own profile
router.get('/me/profile', authenticateVendor, (req, res) => {
  const vendor = db.prepare('SELECT id, name, shop_name, mobile, email, address, city, status, opening_balance, created_at FROM vendors WHERE id = ?').get(req.user.id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  res.json(vendor);
});

// Vendor: Update own profile
router.put('/me/profile', authenticateVendor, (req, res) => {
  const { name, shop_name, email, address, city, password } = req.body;
  const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(req.user.id);
  let newPassword = vendor.password;
  if (password && password.length >= 6) { newPassword = bcrypt.hashSync(password, 10); platform.changePassword('vendor',vendor.mobile,newPassword); }
  db.prepare('UPDATE vendors SET name=?, shop_name=?, email=?, address=?, city=?, password=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(
    name || vendor.name, shop_name || vendor.shop_name, email !== undefined ? (email || null) : vendor.email,
    address !== undefined ? address : vendor.address, city !== undefined ? city : vendor.city,
    newPassword, req.user.id
  );
  res.json({ message: 'Profile updated successfully' });
});

// Vendor: Dashboard stats
router.get('/me/dashboard', authenticateVendor, (req, res) => {
  const stats = db.prepare(`SELECT
    COUNT(*) as total_orders,
    COALESCE(SUM(CASE WHEN order_status = 'pending' THEN 1 ELSE 0 END),0) as pending_orders,
    COALESCE(SUM(CASE WHEN order_status = 'delivered' THEN 1 ELSE 0 END),0) as completed_orders,
    COALESCE(SUM(CASE WHEN order_status = 'cancelled' THEN 1 ELSE 0 END),0) as cancelled_orders,
    COALESCE(SUM(CASE WHEN order_status != 'cancelled' THEN total_amount ELSE 0 END), 0) as total_purchases
  FROM orders WHERE vendor_id = ?`).get(req.user.id);
  
  const paid = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE vendor_id = ?').get(req.user.id);
  const vendor = db.prepare('SELECT opening_balance FROM vendors WHERE id = ?').get(req.user.id);
  stats.total_paid = paid.total;
  stats.outstanding = (vendor?.opening_balance || 0) + stats.total_purchases - paid.total;
  
  const recentOrders = db.prepare('SELECT * FROM orders WHERE vendor_id = ? ORDER BY created_at DESC LIMIT 5').all(req.user.id);
  res.json({ stats, recentOrders });
});

module.exports = router;
