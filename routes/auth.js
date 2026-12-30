const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../database');
const platform = require('../platform-db');
const { JWT_SECRET } = require('../middleware/auth');

// Admin login
router.post('/admin/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(String(email).trim().toLowerCase());
  if (!admin) return res.status(401).json({ error: 'Invalid credentials' });
  const valid = bcrypt.compareSync(password, admin.password);
  if (!valid) return res.status(401).json({ error: 'Invalid credentials' });
  const token = jwt.sign({ id: admin.id, name: admin.name, email: admin.email, role: 'admin', farm: db.currentFarm() }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, name: admin.name, email: admin.email, role: 'admin', farm: db.currentFarm() });
});

// Vendor registration
router.post('/vendor/register', (req, res) => {
  const { name, shop_name, mobile, email, address, city, password } = req.body;
  if (!name || !shop_name || !mobile || typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'Name, shop name, mobile and password are required' });
  if(platform.lookup('vendor',mobile))return res.status(409).json({error:'This mobile already has an account. Sign in to connect to this supplier.'});
  const existing = db.prepare('SELECT id FROM vendors WHERE mobile = ?').get(mobile);
  if (existing) return res.status(409).json({ error: 'Mobile number already registered' });
  if (email) {
    const existingEmail = db.prepare('SELECT id FROM vendors WHERE email = ?').get(email);
    if (existingEmail) return res.status(409).json({ error: 'Email already registered' });
  }
  const hash = bcrypt.hashSync(password, 10);
  const result = db.prepare('INSERT INTO vendors (name, shop_name, mobile, email, address, city, password, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(name, shop_name, mobile, email || null, address || '', city || '', hash, 'pending');
  platform.saveIdentity('vendor',mobile,hash,{name,shop_name,email:email||null,address:address||'',city:city||''});
  res.status(201).json({ message: 'Registration successful. Please wait for admin approval.', id: result.lastInsertRowid });
});

// Vendor login
router.post('/vendor/login', (req, res) => {
  const { mobile, password } = req.body;
  if (!mobile || !password) return res.status(400).json({ error: 'Mobile and password required' });
  const identity=platform.lookup('vendor',mobile);
  if(!identity||typeof password!=='string'||!bcrypt.compareSync(password,identity.password))return res.status(401).json({error:'Invalid mobile number or password'});
  let vendor = db.prepare('SELECT * FROM vendors WHERE mobile = ?').get(mobile);
  if(!vendor){
    const x=JSON.parse(identity.profile);
    db.prepare("INSERT INTO vendors(name,shop_name,mobile,email,address,city,password,status) VALUES(?,?,?,?,?,?,?,'pending')").run(x.name,x.shop_name,mobile,null,x.address||'',x.city||'',identity.password);
    return res.status(403).json({error:'Your request to join this supplier has been sent. Please wait for supplier approval.'});
  }
  if (vendor.status === 'pending') return res.status(403).json({ error: 'Your account is pending admin approval' });
  if (vendor.status !== 'approved') return res.status(403).json({ error: 'Your account has been blocked. Contact admin.' });
  const token = jwt.sign({ id: vendor.id, name: vendor.name, shop_name: vendor.shop_name, mobile: vendor.mobile, role: 'vendor', farm: db.currentFarm() }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, name: vendor.name, shop_name: vendor.shop_name, mobile: vendor.mobile, role: 'vendor', id: vendor.id, farm: db.currentFarm() });
});

module.exports = router;
