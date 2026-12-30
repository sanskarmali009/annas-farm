const express = require('express');
const router = express.Router();
const db = require('../database');
const { authenticateAdmin } = require('../middleware/auth');

// Dashboard stats
router.get('/dashboard', authenticateAdmin, (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  
  const totalSales = db.prepare(`SELECT COALESCE(SUM(total_amount),0) as total FROM orders WHERE order_status != 'cancelled'`).get();
  const todaySales = db.prepare(`SELECT COALESCE(SUM(total_amount),0) as total FROM orders WHERE DATE(created_at) = ? AND order_status != 'cancelled'`).get(today);
  const totalOrders = db.prepare(`SELECT COUNT(*) as count FROM orders`).get();
  const todayOrders = db.prepare(`SELECT COUNT(*) as count FROM orders WHERE DATE(created_at) = ?`).get(today);
  const totalVendors = db.prepare(`SELECT COUNT(*) as count FROM vendors WHERE status = 'approved'`).get();
  const pendingOrders = db.prepare(`SELECT COUNT(*) as count FROM orders WHERE order_status = 'pending'`).get();
  const completedOrders = db.prepare(`SELECT COUNT(*) as count FROM orders WHERE order_status = 'delivered'`).get();
  
  const totalPaid = db.prepare(`SELECT COALESCE(SUM(amount),0) as total FROM payments`).get();
  const totalRevenue = totalSales.total;
  const outstanding = totalRevenue - totalPaid.total + db.prepare('SELECT COALESCE(SUM(opening_balance),0) as total FROM vendors').get().total;
  
  // Daily sales - last 30 days
  const dailySales = db.prepare(`
    SELECT DATE(created_at) as date, COALESCE(SUM(total_amount),0) as total, COUNT(*) as orders
    FROM orders WHERE DATE(created_at) >= DATE('now','-30 days') AND order_status != 'cancelled'
    GROUP BY DATE(created_at) ORDER BY date ASC
  `).all();
  
  // Monthly sales - last 12 months
  const monthlySales = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month, COALESCE(SUM(total_amount),0) as total, COUNT(*) as orders
    FROM orders WHERE created_at >= DATE('now','-12 months') AND order_status != 'cancelled'
    GROUP BY strftime('%Y-%m', created_at) ORDER BY month ASC
  `).all();
  
  // Top vegetables
  const topVegetables = db.prepare(`
    SELECT oi.vegetable_name, SUM(oi.quantity) as total_qty, SUM(oi.amount) as total_amount, COUNT(*) as order_count
    FROM order_items oi JOIN orders o ON oi.order_id = o.id WHERE o.order_status != 'cancelled'
    GROUP BY oi.vegetable_name ORDER BY total_amount DESC LIMIT 10
  `).all();
  
  // Recent orders
  const recentOrders = db.prepare(`SELECT o.*, v.name as vendor_name, v.shop_name FROM orders o JOIN vendors v ON o.vendor_id = v.id ORDER BY o.created_at DESC LIMIT 10`).all();
  
  // Recent vendor registrations
  const recentVendors = db.prepare(`SELECT id, name, shop_name, mobile, status, created_at FROM vendors ORDER BY created_at DESC LIMIT 5`).all();
  
  res.json({
    kpi: {
      total_sales: totalSales.total,
      today_sales: todaySales.total,
      total_orders: totalOrders.count,
      today_orders: todayOrders.count,
      total_vendors: totalVendors.count,
      pending_orders: pendingOrders.count,
      completed_orders: completedOrders.count,
      outstanding_payments: outstanding
    },
    dailySales, monthlySales, topVegetables, recentOrders, recentVendors
  });
});

// Sales report
router.get('/sales', authenticateAdmin, (req, res) => {
  const { period, date_from, date_to, vendor_id, vegetable_id } = req.query;
  let dateFilter = '';
  const params = [];
  
  if (date_from && date_to) {
    dateFilter = `AND DATE(o.created_at) BETWEEN ? AND ?`;
    params.push(date_from, date_to);
  } else if (period === 'today') {
    dateFilter = `AND DATE(o.created_at) = DATE('now')`;
  } else if (period === 'week') {
    dateFilter = `AND DATE(o.created_at) >= DATE('now','-7 days')`;
  } else if (period === 'month') {
    dateFilter = `AND DATE(o.created_at) >= DATE('now','-30 days')`;
  } else if (period === 'year') {
    dateFilter = `AND DATE(o.created_at) >= DATE('now','-365 days')`;
  }
  
  let vendorFilter = vendor_id ? `AND o.vendor_id = ?` : '';
  if (vendor_id) params.push(vendor_id);
  
  const salesSummary = db.prepare(`
    SELECT 
      COUNT(*) as total_orders,
      COALESCE(SUM(CASE WHEN order_status != 'cancelled' THEN total_amount ELSE 0 END),0) as total_sales,
      COALESCE(SUM(CASE WHEN order_status = 'delivered' THEN total_amount ELSE 0 END),0) as delivered_sales,
      COALESCE(SUM(CASE WHEN order_status = 'pending' THEN total_amount ELSE 0 END),0) as pending_sales
    FROM orders o WHERE 1=1 ${dateFilter} ${vendorFilter}
  `).get(...params);
  
  const dailyBreakdown = db.prepare(`
    SELECT DATE(o.created_at) as date, COUNT(*) as orders, 
    COALESCE(SUM(CASE WHEN order_status != 'cancelled' THEN total_amount ELSE 0 END),0) as sales
    FROM orders o WHERE 1=1 ${dateFilter} ${vendorFilter}
    GROUP BY DATE(o.created_at) ORDER BY date DESC
  `).all(...params);
  
  const vegetableWise = db.prepare(`
    SELECT oi.vegetable_name, SUM(oi.quantity) as total_qty, SUM(oi.amount) as total_amount, COUNT(DISTINCT oi.order_id) as order_count
    FROM order_items oi JOIN orders o ON oi.order_id = o.id 
    WHERE o.order_status != 'cancelled' ${dateFilter} ${vendorFilter}
    GROUP BY oi.vegetable_name ORDER BY total_amount DESC
  `).all(...params);
  
  const vendorWise = db.prepare(`
    SELECT v.name, v.shop_name, v.mobile, COUNT(o.id) as total_orders,
    COALESCE(SUM(CASE WHEN o.order_status != 'cancelled' THEN o.total_amount ELSE 0 END),0) as total_purchases
    FROM vendors v LEFT JOIN orders o ON v.id = o.vendor_id
    WHERE 1=1 ${dateFilter} ${vendorFilter}
    GROUP BY v.id ORDER BY total_purchases DESC
  `).all(...params);
  
  res.json({ salesSummary, dailyBreakdown, vegetableWise, vendorWise });
});

// Outstanding payments report
router.get('/outstanding', authenticateAdmin, (req, res) => {
  const outstanding = db.prepare(`
    SELECT v.id, v.name, v.shop_name, v.mobile, v.opening_balance,
      COALESCE(SUM(CASE WHEN o.order_status != 'cancelled' THEN o.total_amount ELSE 0 END),0) as total_purchases,
      COALESCE((SELECT SUM(amount) FROM payments WHERE vendor_id = v.id),0) as total_paid
    FROM vendors v LEFT JOIN orders o ON v.id = o.vendor_id
    WHERE v.status = 'approved'
    GROUP BY v.id HAVING (v.opening_balance + total_purchases - total_paid) > 0
    ORDER BY (v.opening_balance + total_purchases - total_paid) DESC
  `).all();
  outstanding.forEach(v => { v.outstanding = v.opening_balance + v.total_purchases - v.total_paid; });
  res.json(outstanding);
});

// Payment collection report
router.get('/payments', authenticateAdmin, (req, res) => {
  const { date_from, date_to } = req.query;
  let filter = ''; const params = [];
  if (date_from && date_to) { filter = 'AND DATE(p.payment_date) BETWEEN ? AND ?'; params.push(date_from, date_to); }
  
  const payments = db.prepare(`
    SELECT p.*, v.name as vendor_name, v.shop_name 
    FROM payments p JOIN vendors v ON p.vendor_id = v.id WHERE 1=1 ${filter}
    ORDER BY p.payment_date DESC
  `).all(...params);
  
  const summary = db.prepare(`
    SELECT payment_method, COUNT(*) as count, SUM(amount) as total
    FROM payments p WHERE 1=1 ${filter} GROUP BY payment_method
  `).all(...params);
  
  res.json({ payments, summary, total: payments.reduce((s,p) => s + p.amount, 0) });
});

// Weekly sales for chart
router.get('/weekly', authenticateAdmin, (req, res) => {
  const weekly = db.prepare(`
    SELECT strftime('%W-%Y', created_at) as week, DATE(created_at,'weekday 1','-7 days') as week_start,
    COALESCE(SUM(CASE WHEN order_status != 'cancelled' THEN total_amount ELSE 0 END),0) as total,
    COUNT(*) as orders
    FROM orders WHERE created_at >= DATE('now','-12 weeks')
    GROUP BY strftime('%W-%Y', created_at) ORDER BY week ASC
  `).all();
  res.json(weekly);
});

module.exports = router;
