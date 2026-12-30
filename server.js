const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12 || !process.env.SUPER_ADMIN_PASSWORD || process.env.SUPER_ADMIN_PASSWORD.length < 12)) {
  throw new Error('Production requires JWT_SECRET (32+ characters), ADMIN_PASSWORD and SUPER_ADMIN_PASSWORD (12+ characters each).');
}
const app = express();
app.disable('x-powered-by');
const PORT = process.env.PORT || 3000;

// Create directories
['public/uploads', 'public/vendor', 'public/admin', 'public/farmer'].forEach(dir => {
  const fullPath = path.join(__dirname, dir);
  if (!fs.existsSync(fullPath)) fs.mkdirSync(fullPath, { recursive: true });
});

// Middleware
app.use((req,res,next) => { res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('Referrer-Policy','same-origin'); next(); });
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
// Disable caching for HTML files so changes always load fresh
app.use((req, res, next) => {
  if (req.path === '/' || req.path.endsWith('.html') || req.path === '/admin' || req.path === '/vendor' || req.path === '/farmer') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});
const uploadDir = path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || __dirname, process.env.RAILWAY_VOLUME_MOUNT_PATH ? 'uploads' : 'public/uploads');
fs.mkdirSync(uploadDir,{recursive:true});
app.use('/uploads',express.static(uploadDir));
app.use(express.static(path.join(__dirname, 'public')));

// Platform registry endpoints never have access to another farm's operational API.
app.use('/api/platform', require('./routes/platform'));
const platform = require('./platform-db');
const jwt = require('jsonwebtoken');
const {JWT_SECRET} = require('./middleware/auth');
app.use('/api',(req,res,next)=>{
 const header=String(req.get('X-Farm-Code')||'').trim().toUpperCase();
 const token=req.get('Authorization')?.split(' ')[1];
 let code=header||'AF001';
 if(token){
   try{
     const claims=jwt.verify(token,JWT_SECRET);
     if(!claims.farm||!['admin','farmer','vendor'].includes(claims.role))return res.status(401).json({error:'Please sign in again'});
     if(header&&header!==claims.farm)return res.status(403).json({error:'Incorrect farm context'});
     code=claims.farm;
   }catch(e){return res.status(401).json({error:'Invalid or expired session'});}
 }
 const farm=platform.findFarm(code);
 if(!platform.isActive(farm))return res.status(403).json({error:'Farm unavailable, pending approval, or subscription expired'});
 platform.run(code,next);
});

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/vegetables', require('./routes/vegetables'));
app.use('/api/vendors', require('./routes/vendors'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/farmers', require('./routes/farmers'));

// Categories endpoint shortcut
app.get('/api/categories', (req, res) => {
  const db = require('./database');
  res.json(db.prepare('SELECT * FROM categories ORDER BY name').all());
});

app.use('/api', (req,res) => res.status(404).json({error:'API endpoint not found'}));

// Serve farmer portal
app.get('/farmer', (req, res) => res.sendFile(path.join(__dirname, 'public/farmer/index.html')));
app.get('/farmer/*path', (req, res) => res.sendFile(path.join(__dirname, 'public/farmer/index.html')));

// Serve vendor website
app.get('/vendor', (req, res) => res.sendFile(path.join(__dirname, 'public/vendor/index.html')));
app.get('/vendor/*path', (req, res) => res.sendFile(path.join(__dirname, 'public/vendor/index.html')));

// Serve admin dashboard
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public/admin/index.html')));
app.get('/admin/*path', (req, res) => res.sendFile(path.join(__dirname, 'public/admin/index.html')));

app.get('/hotel', (req,res)=>res.redirect('/vendor/'));

// Default - shared sign-in
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/index.html'));
});

app.use((err,req,res,next) => {
  if (res.headersSent) return next(err);
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({error:'Image exceeds 5 MB'});
  if (err.message === 'Only image files allowed') return res.status(400).json({error:err.message});
  if (err.code?.startsWith('SQLITE_CONSTRAINT')) return res.status(409).json({error:'Conflicting or invalid data'});
  if (err.status && err.status < 500) return res.status(err.status).json({error:'Invalid request'});
  console.error(err); res.status(500).json({error:'Server error. Please try again.'});
});
if (require.main === module) app.listen(PORT, () => {
  console.log(`\n🌿 Anna's Farm Server running on http://localhost:${PORT}`);
  console.log(`📦 Vendor Website:  http://localhost:${PORT}/vendor`);
  console.log(`🌾 Farmer Portal:   http://localhost:${PORT}/farmer`);
  console.log(`🔐 Admin Dashboard: http://localhost:${PORT}/admin`);
  console.log('Admin: admin@annasfarm.com');
});

module.exports = app;
