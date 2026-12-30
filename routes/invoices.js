const express = require('express');
const router = express.Router();
const db = require('../database');
const PDFDocument = require('pdfkit');
const { authenticateAdmin, authenticateVendor } = require('../middleware/auth');
const path = require('path');
const fs = require('fs');

function generateInvoiceNumber() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth()+1).padStart(2,'0');
  const random = require('crypto').randomBytes(4).toString('hex').toUpperCase();
  return `INV-${year}${month}-${random}`;
}

function getOrCreateInvoice(orderId) {
  let invoice = db.prepare('SELECT * FROM invoices WHERE order_id = ?').get(orderId);
  if (!invoice) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) return null;
    const invNum = generateInvoiceNumber();
    db.prepare('INSERT INTO invoices (invoice_number, order_id, vendor_id) VALUES (?, ?, ?)').run(invNum, orderId, order.vendor_id);
    invoice = db.prepare('SELECT * FROM invoices WHERE order_id = ?').get(orderId);
  }
  return invoice;
}

function generatePDF(res, order, items, vendor, invoice, amountPaid) {
  const doc = new PDFDocument({margin:42,size:'A4'});
  res.setHeader('Content-Type','application/pdf');
  res.setHeader('Content-Disposition',`attachment; filename="Invoice-${invoice.invoice_number}.pdf"`);
  doc.pipe(res);
  const right=doc.page.width-42, width=right-42;
  const money=n=>'INR '+Number(n||0).toFixed(2);
  const date=v=>v?new Date(v).toLocaleDateString('en-IN'):'-';
  const text=(v,x,y,opts={})=>doc.text(String(v??''),x,y,opts);
  const header=()=>{
    doc.rect(0,0,doc.page.width,96).fill('#173e2b');
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(23).text(require('../platform-db').findFarm(db.currentFarm()).name.toUpperCase(),42,22);
    doc.font('Helvetica').fontSize(10).text('Fresh vegetable wholesale',42,53);
    doc.font('Helvetica-Bold').fontSize(14).text('INVOICE',350,24,{width:right-350,align:'right'});
    doc.font('Helvetica').fontSize(10).text(invoice.invoice_number,350,47,{width:right-350,align:'right'});
    doc.fillColor('#263b30');
  };
  const tableHeader=y=>{
    doc.rect(42,y,width,24).fill('#173e2b');doc.fillColor('#fff').font('Helvetica-Bold').fontSize(10);
    text('Product',49,y+7);text('Qty',285,y+7);text('Rate',355,y+7);text('Amount',445,y+7);
    return y+30;
  };
  header();doc.font('Helvetica-Bold').fontSize(11).text('BILL TO',42,116);
  doc.font('Helvetica').fontSize(10).text([vendor.shop_name,vendor.name,vendor.mobile,vendor.address,vendor.city].filter(Boolean).join(' | '),42,134,{width:width});
  doc.moveDown(0.5).text('Order: '+order.order_number+'   |   Date: '+date(invoice.generated_at)+'   |   Status: '+order.order_status.toUpperCase(),{width});
  if(order.delivery_address)doc.text('Delivery: '+order.delivery_address,{width});
  if(order.delivery_date)doc.text('Delivery date: '+date(order.delivery_date),{width});
  let y=tableHeader(doc.y+15);
  for(const item of items){
    const h=Math.max(23,doc.heightOfString(String(item.vegetable_name),{width:225})+10);
    if(y+h>doc.page.height-65){doc.addPage();header();y=tableHeader(115);}
    doc.fillColor('#263b30').font('Helvetica').fontSize(10);
    text(item.vegetable_name,49,y,{width:225});text(item.quantity+' '+item.unit,285,y,{width:65});text(money(item.rate),350,y,{width:90});text(money(item.amount),440,y,{width:right-440,align:'right'});
    y+=h;doc.moveTo(42,y-4).lineTo(right,y-4).strokeColor('#dce5dd').stroke();
  }
  if(y+175>doc.page.height-55){doc.addPage();header();y=115;}
  const cancelled=order.order_status==='cancelled';
  const rows=[['Subtotal',order.subtotal],['Delivery',order.delivery_charges],['Discount',-order.discount],['Total',order.total_amount],['Amount paid',amountPaid],['Balance due',cancelled?0:Math.max(0,order.total_amount-amountPaid)]];
  for(const [label,value] of rows){doc.fillColor('#263b30').font(label==='Total'||label==='Balance due'?'Helvetica-Bold':'Helvetica').fontSize(11);text(label,318,y);text(money(value),420,y,{width:right-420,align:'right'});y+=22;}
  if(cancelled)doc.fillColor('#a43b33').fontSize(10).text('Cancelled order - no balance due. Any received payment remains a customer credit.',42,y+10,{width});
  else if(order.special_instructions)doc.fontSize(10).text('Notes: '+order.special_instructions,42,y+10,{width});
  doc.end();
}

// Admin: Generate/download invoice
router.get('/order/:order_id', authenticateAdmin, (req, res) => {
  const order = db.prepare('SELECT o.*, v.name as vendor_name, v.shop_name, v.mobile, v.address, v.city FROM orders o JOIN vendors v ON o.vendor_id = v.id WHERE o.id = ?').get(req.params.order_id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  const invoice = getOrCreateInvoice(order.id);
  const amountPaid = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE order_id = ?').get(order.id);
  const vendor = { name: order.vendor_name, shop_name: order.shop_name, mobile: order.mobile, address: order.address, city: order.city };
  generatePDF(res, order, items, vendor, invoice, amountPaid.total);
});

// Vendor: Download own invoice
router.get('/my/:order_id', authenticateVendor, (req, res) => {
  const order = db.prepare('SELECT o.*, v.name as vendor_name, v.shop_name, v.mobile, v.address, v.city FROM orders o JOIN vendors v ON o.vendor_id = v.id WHERE o.id = ? AND o.vendor_id = ?').get(req.params.order_id, req.user.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  const invoice = getOrCreateInvoice(order.id);
  const amountPaid = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE order_id = ?').get(order.id);
  const vendor = { name: order.vendor_name, shop_name: order.shop_name, mobile: order.mobile, address: order.address, city: order.city };
  generatePDF(res, order, items, vendor, invoice, amountPaid.total);
});

// Admin: Get all invoices
router.get('/', authenticateAdmin, (req, res) => {
  const { vendor_id, search } = req.query;
  let query = `SELECT i.*, o.order_number, o.total_amount, o.payment_status, o.order_status, v.name as vendor_name, v.shop_name 
    FROM invoices i JOIN orders o ON i.order_id = o.id JOIN vendors v ON i.vendor_id = v.id WHERE 1=1`;
  const params = [];
  if (vendor_id) { query += ' AND i.vendor_id = ?'; params.push(vendor_id); }
  if (search) { query += ' AND (i.invoice_number LIKE ? OR o.order_number LIKE ? OR v.name LIKE ?)'; params.push('%'+search+'%','%'+search+'%','%'+search+'%'); }
  query += ' ORDER BY i.generated_at DESC';
  const invoices = db.prepare(query).all(...params);
  res.json(invoices);
});

module.exports = router;
