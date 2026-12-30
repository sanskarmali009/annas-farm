const express = require('express');
const router = express.Router();
const db = require('../database');
const platform=require('../platform-db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { JWT_SECRET } = require('../middleware/auth');
const { authenticateAdmin } = require('../middleware/auth');

// Farmer auth middleware
function authFarmer(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token provided' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'farmer') return res.status(403).json({ error: 'Farmer access required' });
    if (!db.prepare("SELECT id FROM farmers WHERE id=? AND status='active'").get(decoded.id)) return res.status(403).json({error:'Farmer account is inactive'});
    req.user = decoded;
    next();
  } catch (err) { return res.status(401).json({ error: 'Invalid token' }); }
}

// Upload setup
const uploadDir = path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname,'..'), process.env.RAILWAY_VOLUME_MOUNT_PATH ? 'uploads' : 'public/uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'farmer-' + unique + ({ 'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/gif':'.gif' })[file.mimetype]);
  }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (req, file, cb) => {
  if (['image/jpeg','image/png','image/webp','image/gif'].includes(file.mimetype)) cb(null, true);
  else cb(new Error('Only image files allowed'));
}});

// ── FARMER AUTH ─────────────────────────────────

// Register
router.post('/register', (req, res) => {
  const { name, mobile, village, district, password } = req.body;
  if (!name || !mobile || typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'Name, mobile and password required' });
  if(platform.lookup('farmer',mobile))return res.status(409).json({error:'This mobile already has an account. Sign in to connect to this supplier.'});
  const existing = db.prepare('SELECT id FROM farmers WHERE mobile = ?').get(mobile);
  if (existing) return res.status(409).json({ error: 'Mobile number already registered' });
  const hash = bcrypt.hashSync(password, 10);
  const result = db.prepare('INSERT INTO farmers (name, mobile, village, district, password) VALUES (?, ?, ?, ?, ?)').run(name, mobile, village || '', district || '', hash);
  platform.saveIdentity('farmer',mobile,hash,{name,village:village||'',district:district||''});
  res.status(201).json({ message: 'Registration successful! You can now login.', id: result.lastInsertRowid });
});

// Login
router.post('/login', (req, res) => {
  const { mobile, password } = req.body;
  if (!mobile || !password) return res.status(400).json({ error: 'Mobile and password required' });
  const identity=platform.lookup('farmer',mobile);
  if(!identity||typeof password!=='string'||!bcrypt.compareSync(password,identity.password))return res.status(401).json({error:'Invalid mobile or password'});
  let farmer = db.prepare('SELECT * FROM farmers WHERE mobile = ?').get(mobile);
  if(!farmer){
    const x=JSON.parse(identity.profile);
    db.prepare('INSERT INTO farmers(name,mobile,village,district,password) VALUES(?,?,?,?,?)').run(x.name,mobile,x.village||'',x.district||'',identity.password);
    farmer=db.prepare('SELECT * FROM farmers WHERE mobile=?').get(mobile);
  }
  if (farmer.status !== 'active') return res.status(403).json({ error: 'Your account has been blocked. Contact admin.' });
  const token = jwt.sign({ id: farmer.id, name: farmer.name, mobile: farmer.mobile, role: 'farmer', farm: db.currentFarm() }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, name: farmer.name, mobile: farmer.mobile, role: 'farmer', id: farmer.id, farm: db.currentFarm() });
});

// ── FARMER LISTINGS ──────────────────────────────

// Farmer: add listing
router.post('/listings', authFarmer, upload.single('image'), (req, res) => {
  const { vegetable_name, category_id, quantity_kg, expected_price, description, harvest_date } = req.body;
  if (!vegetable_name || !Number.isFinite(Number(quantity_kg)) || Number(quantity_kg) <= 0 || (expected_price && (!Number.isFinite(Number(expected_price)) || Number(expected_price) < 0))) return res.status(400).json({ error: 'Vegetable name and quantity required' });
  const image = req.file ? '/uploads/' + req.file.filename : null;
  const result = db.prepare(`INSERT INTO farmer_listings (farmer_id, vegetable_name, category_id, quantity_kg, expected_price, description, image, harvest_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(req.user.id, vegetable_name, category_id || null, parseFloat(quantity_kg), parseFloat(expected_price) || null, description || '', image, harvest_date || null);
  res.status(201).json({ message: 'Listing submitted successfully!', id: result.lastInsertRowid });
});

// Farmer: get own listings
router.get('/listings/my', authFarmer, (req, res) => {
  const listings = db.prepare(`SELECT fl.*, c.name as category_name FROM farmer_listings fl LEFT JOIN categories c ON fl.category_id = c.id WHERE fl.farmer_id = ? ORDER BY fl.created_at DESC`).all(req.user.id);
  res.json(listings);
});

// Farmer: delete own listing
router.delete('/listings/:id', authFarmer, (req, res) => {
  const listing = db.prepare('SELECT * FROM farmer_listings WHERE id = ? AND farmer_id = ?').get(req.params.id, req.user.id);
  if (!listing) return res.status(404).json({ error: 'Listing not found' });
  if (listing.image) {
    const imgPath = path.join(uploadDir, path.basename( listing.image));
    if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
  }
  db.prepare('DELETE FROM farmer_listings WHERE id = ?').run(req.params.id);
  res.json({ message: 'Listing deleted' });
});

// Farmer: get profile
router.get('/me', authFarmer, (req, res) => {
  const farmer = db.prepare('SELECT id, name, mobile, village, district, status, created_at FROM farmers WHERE id = ?').get(req.user.id);
  if (!farmer) return res.status(404).json({ error: 'Not found' });
  res.json(farmer);
});

// ── ADMIN: FARMER MANAGEMENT ─────────────────────

// Admin: get all farmers
router.get('/', authenticateAdmin, (req, res) => {
  const farmers = db.prepare(`SELECT f.id,f.name,f.mobile,f.village,f.district,f.status,f.created_at, COUNT(fl.id) as total_listings FROM farmers f LEFT JOIN farmer_listings fl ON f.id = fl.farmer_id GROUP BY f.id ORDER BY f.created_at DESC`).all();
  res.json(farmers);
});

// Admin: get all listings
router.get('/listings', authenticateAdmin, (req, res) => {
  const { status, farmer_id } = req.query;
  let query = `SELECT fl.*, f.name as farmer_name, f.mobile as farmer_mobile, f.village, c.name as category_name
    FROM farmer_listings fl JOIN farmers f ON fl.farmer_id = f.id LEFT JOIN categories c ON fl.category_id = c.id WHERE 1=1`;
  const params = [];
  if (status) { query += ' AND fl.status = ?'; params.push(status); }
  if (farmer_id) { query += ' AND fl.farmer_id = ?'; params.push(farmer_id); }
  query += ' ORDER BY fl.created_at DESC';
  res.json(db.prepare(query).all(...params));
});

// Admin: update listing status (approve/reject/seen)
router.patch('/listings/:id', authenticateAdmin, (req, res) => {
  const { status, admin_notes } = req.body;
  if (status && !['pending','seen','approved','rejected'].includes(status)) return res.status(400).json({error:'Invalid listing status'});
  const listing = db.prepare('SELECT * FROM farmer_listings WHERE id = ?').get(req.params.id);
  if (!listing) return res.status(404).json({ error: 'Listing not found' });
  db.prepare('UPDATE farmer_listings SET status = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    status || listing.status, admin_notes !== undefined ? admin_notes : listing.admin_notes, req.params.id
  );
  res.json({ message: 'Listing updated' });
});

// Admin: block/unblock farmer
router.patch('/:id/status', authenticateAdmin, (req, res) => {
  const { status } = req.body;
  if (!['active','blocked'].includes(status)) return res.status(400).json({error:'Invalid status'});
  const result = db.prepare('UPDATE farmers SET status = ? WHERE id = ?').run(status, req.params.id);
  if (!result.changes) return res.status(404).json({error:'Farmer not found'});
  res.json({ message: `Farmer ${status}` });
});

// Admin: get listing counts (for dashboard badge)
router.get('/listings/count', authenticateAdmin, (req, res) => {
  const count = db.prepare("SELECT COUNT(*) as count FROM farmer_listings WHERE status = 'pending'").get();
  res.json(count);
});

module.exports = router;
module.exports.authFarmer = authFarmer;
