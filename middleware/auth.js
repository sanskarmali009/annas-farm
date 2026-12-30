const jwt = require('jsonwebtoken');
const db = require('../database');
const JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(48).toString('hex');

function authenticateAdmin(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token provided' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    if (decoded.role === 'admin' && !db.prepare('SELECT id FROM admins WHERE id=?').get(decoded.id)) return res.status(401).json({error:'Account not found'});
    if (decoded.role === 'vendor' && !db.prepare("SELECT id FROM vendors WHERE id=? AND status='approved'").get(decoded.id)) return res.status(403).json({error:'Account not approved'});
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function authenticateVendor(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token provided' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'vendor') return res.status(403).json({ error: 'Vendor access required' });
    if (decoded.role === 'admin' && !db.prepare('SELECT id FROM admins WHERE id=?').get(decoded.id)) return res.status(401).json({error:'Account not found'});
    if (decoded.role === 'vendor' && !db.prepare("SELECT id FROM vendors WHERE id=? AND status='approved'").get(decoded.id)) return res.status(403).json({error:'Account not approved'});
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function authenticateAny(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token provided' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role === 'admin' && !db.prepare('SELECT id FROM admins WHERE id=?').get(decoded.id)) return res.status(401).json({error:'Account not found'});
    if (decoded.role === 'vendor' && !db.prepare("SELECT id FROM vendors WHERE id=? AND status='approved'").get(decoded.id)) return res.status(403).json({error:'Account not approved'});
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

module.exports = { authenticateAdmin, authenticateVendor, authenticateAny, JWT_SECRET };
