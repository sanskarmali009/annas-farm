const express = require('express');
const router = express.Router();
const db = require('../database');
const { authenticateAdmin } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const uploadDir = path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname,'..'), process.env.RAILWAY_VOLUME_MOUNT_PATH ? 'uploads' : 'public/uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'veg-' + unique + ({ 'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/gif':'.gif' })[file.mimetype]);
  }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (req, file, cb) => {
  if (['image/jpeg','image/png','image/webp','image/gif'].includes(file.mimetype)) cb(null, true);
  else cb(new Error('Only image files allowed'));
}});

// Public: Get all available vegetables with category info
router.get('/', (req, res) => {
  const { category, search, featured } = req.query;
  let query = `SELECT v.*, c.name as category_name, c.icon as category_icon 
               FROM vegetables v LEFT JOIN categories c ON v.category_id = c.id 
               WHERE v.is_available = 1`;
  const params = [];
  if (category) { query += ' AND v.category_id = ?'; params.push(category); }
  if (search) { query += ' AND v.name LIKE ?'; params.push('%' + search + '%'); }
  if (featured === '1') { query += ' AND v.is_featured = 1'; }
  query += ' ORDER BY v.is_featured DESC, v.name ASC';
  const vegetables = db.prepare(query).all(...params);
  res.json(vegetables);
});

// Public: Get single vegetable
router.get('/:id', (req, res) => {
  const veg = db.prepare(`SELECT v.*, c.name as category_name FROM vegetables v LEFT JOIN categories c ON v.category_id = c.id WHERE v.id = ? AND v.is_available = 1`).get(req.params.id);
  if (!veg) return res.status(404).json({ error: 'Vegetable not found' });
  res.json(veg);
});

// Admin: Get all vegetables (including unavailable)
router.get('/admin/all', authenticateAdmin, (req, res) => {
  const vegetables = db.prepare(`SELECT v.*, c.name as category_name FROM vegetables v LEFT JOIN categories c ON v.category_id = c.id ORDER BY v.id DESC`).all();
  res.json(vegetables);
});

// Admin: Add vegetable
router.post('/', authenticateAdmin, upload.single('image'), (req, res) => {
  const { name, category_id, description, price_per_kg, price_per_crate, crate_weight_kg, stock_kg, min_order_qty, unit, is_available, is_featured } = req.body;
  if (!name || price_per_kg === undefined || price_per_kg === '' || !Number.isFinite(Number(price_per_kg)) || Number(price_per_kg)<0) return res.status(400).json({ error: 'Name and price are required' });
  if ([price_per_crate,crate_weight_kg,stock_kg,min_order_qty].some(v => v !== undefined && v !== '' && (!Number.isFinite(Number(v)) || Number(v)<0))) return res.status(400).json({error:'Invalid numeric field'});
  const image = req.file ? '/uploads/' + req.file.filename : null;
  const result = db.prepare(`INSERT INTO vegetables (name, category_id, description, price_per_kg, price_per_crate, crate_weight_kg, stock_kg, min_order_qty, unit, image, is_available, is_featured) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(name, category_id || null, description || '', parseFloat(price_per_kg), parseFloat(price_per_crate) || 0, parseFloat(crate_weight_kg) || 0, parseFloat(stock_kg) || 0, parseFloat(min_order_qty) || 1, unit || 'kg', image, is_available === 'false' || is_available === '0' ? 0 : 1, is_featured === 'true' || is_featured === '1' ? 1 : 0);
  
  // Log stock history
  if (parseFloat(stock_kg) > 0) {
    db.prepare('INSERT INTO stock_history (vegetable_id, change_type, quantity_change, previous_stock, new_stock, notes) VALUES (?, ?, ?, ?, ?, ?)').run(result.lastInsertRowid, 'initial', parseFloat(stock_kg) || 0, 0, parseFloat(stock_kg) || 0, 'Initial stock');
  }
  
  const newVeg = db.prepare('SELECT * FROM vegetables WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(newVeg);
});

// Admin: Update vegetable
router.put('/:id', authenticateAdmin, upload.single('image'), (req, res) => {
  const veg = db.prepare('SELECT * FROM vegetables WHERE id = ?').get(req.params.id);
  if (!veg) return res.status(404).json({ error: 'Vegetable not found' });
  const { name, category_id, description, price_per_kg, price_per_crate, crate_weight_kg, stock_kg, min_order_qty, unit, is_available, is_featured } = req.body;
  if ([price_per_kg,price_per_crate,crate_weight_kg,stock_kg,min_order_qty].some(v => v !== undefined && v !== '' && (!Number.isFinite(Number(v)) || Number(v)<0))) return res.status(400).json({error:'Invalid numeric field'});
  let image = veg.image;
  if (req.file) {
    if (veg.image) {
      const oldPath = path.join(uploadDir, path.basename( veg.image));
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    image = '/uploads/' + req.file.filename;
  }
  const oldStock = veg.stock_kg;
  const newStock = stock_kg !== undefined && stock_kg !== '' ? Number(stock_kg) : veg.stock_kg;
  
  db.prepare(`UPDATE vegetables SET name=?, category_id=?, description=?, price_per_kg=?, price_per_crate=?, crate_weight_kg=?, stock_kg=?, min_order_qty=?, unit=?, image=?, is_available=?, is_featured=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(
    name || veg.name, category_id !== undefined ? (category_id || null) : veg.category_id, description !== undefined ? description : veg.description,
    price_per_kg !== undefined && price_per_kg !== '' ? Number(price_per_kg) : veg.price_per_kg, price_per_crate !== undefined ? Number(price_per_crate) : veg.price_per_crate,
    crate_weight_kg !== undefined ? Number(crate_weight_kg) : veg.crate_weight_kg, newStock, parseFloat(min_order_qty) || veg.min_order_qty,
    unit || veg.unit, image, is_available !== undefined ? (is_available === 'true' || is_available === '1' ? 1 : 0) : veg.is_available,
    is_featured !== undefined ? (is_featured === 'true' || is_featured === '1' ? 1 : 0) : veg.is_featured, req.params.id
  );
  
  if (stock_kg !== undefined && newStock !== oldStock) {
    db.prepare('INSERT INTO stock_history (vegetable_id, change_type, quantity_change, previous_stock, new_stock, notes) VALUES (?, ?, ?, ?, ?, ?)').run(req.params.id, 'adjustment', newStock - oldStock, oldStock, newStock, 'Admin stock adjustment');
  }
  
  const updated = db.prepare('SELECT * FROM vegetables WHERE id = ?').get(req.params.id);
  res.json(updated);
});

// Admin: Delete vegetable
router.delete('/:id', authenticateAdmin, (req, res) => {
  const veg = db.prepare('SELECT * FROM vegetables WHERE id = ?').get(req.params.id);
  if (!veg) return res.status(404).json({ error: 'Vegetable not found' });
  if (db.prepare('SELECT id FROM order_items WHERE vegetable_id=? LIMIT 1').get(veg.id)) { db.prepare('UPDATE vegetables SET is_available=0 WHERE id=?').run(veg.id); return res.json({message:'Product archived because it has order history'}); }
  db.prepare('DELETE FROM stock_history WHERE vegetable_id=?').run(veg.id);
  if (veg.image) {
    const imgPath = path.join(uploadDir, path.basename( veg.image));
    if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
  }
  db.prepare('DELETE FROM vegetables WHERE id = ?').run(req.params.id);
  res.json({ message: 'Vegetable deleted successfully' });
});

// Admin: Toggle availability
router.patch('/:id/toggle', authenticateAdmin, (req, res) => {
  const veg = db.prepare('SELECT * FROM vegetables WHERE id = ?').get(req.params.id);
  if (!veg) return res.status(404).json({ error: 'Vegetable not found' });
  db.prepare('UPDATE vegetables SET is_available = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(veg.is_available ? 0 : 1, req.params.id);
  res.json({ message: 'Status updated', is_available: !veg.is_available });
});

// Public: Get categories
router.get('/meta/categories', (req, res) => {
  const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();
  res.json(categories);
});

module.exports = router;
