const express=require('express'),router=express.Router(),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),crypto=require('crypto');
const p=require('../platform-db'),{JWT_SECRET}=require('../middleware/auth');
function owner(req,res,next){try{const token=req.get('Authorization')?.split(' ')[1];const claims=jwt.verify(token,JWT_SECRET);if(claims.role!=='superadmin'||claims.id!==1)return res.status(403).json({error:'Super Admin only'});next();}catch(e){res.status(401).json({error:'Sign in as Super Admin'});}}
router.get('/farms',(req,res)=>{
 const q=String(req.query.q||'').trim().toLowerCase();
 const rows=p.registry.prepare('SELECT code,name,city,status,expires_at FROM farms ORDER BY name').all().filter(p.isActive).filter(f=>!q||[f.code,f.name,f.city].some(v=>v.toLowerCase().includes(q)));
 res.json(rows.map(({code,name,city})=>({code,name,city})));
});
router.post('/supplier/register',(req,res)=>{
 const name=String(req.body.name||'').trim(),city=String(req.body.city||'').trim(),email=String(req.body.email||'').trim().toLowerCase(),ownerName=String(req.body.owner_name||'').trim(),password=req.body.password;
 if(!name||!ownerName||!email.includes('@')||typeof password!=='string'||password.length<8)return res.status(400).json({error:'Name, owner, email and password (8 characters) required'});
 if(p.registry.prepare('SELECT code FROM farms WHERE owner_email=?').get(email))return res.status(409).json({error:'This email is already registered'});
 let code;do{code='AF-'+crypto.randomBytes(4).toString('hex').toUpperCase()}while(p.findFarm(code));
 p.registry.prepare('INSERT INTO farms(code,name,city,owner_email,status) VALUES(?,?,?,?,?)').run(code,name,city,email,'pending');
 try{p.connection(code).prepare('INSERT INTO admins(name,email,password) VALUES(?,?,?)').run(ownerName,email,bcrypt.hashSync(password,12));}catch(e){p.registry.prepare('DELETE FROM farms WHERE code=?').run(code);throw e;}
 res.status(201).json({code,message:'Application submitted. Save your farm code. Super Admin must approve it.'});
});
router.post('/owner/login',(req,res)=>{
 const x=p.registry.prepare('SELECT * FROM superadmin WHERE id=1').get();
 if(typeof req.body.password!=='string'||String(req.body.email||'').toLowerCase()!==x.email.toLowerCase()||!bcrypt.compareSync(req.body.password,x.password))return res.status(401).json({error:'Invalid credentials'});
 res.json({token:jwt.sign({id:1,role:'superadmin'},JWT_SECRET,{expiresIn:'8h'}),name:'Platform Owner',role:'superadmin'});
});
router.get('/owner/farms',owner,(req,res)=>res.json(p.registry.prepare('SELECT * FROM farms ORDER BY created_at DESC').all()));
router.patch('/owner/farms/:code',owner,(req,res)=>{
 const farm=p.findFarm(req.params.code);if(!farm)return res.status(404).json({error:'Farm not found'});
 const action=req.body.action;
 if(action==='approve'||action==='renew'){
  const days=Number(req.body.days||30);if(!Number.isInteger(days)||days<1||days>366)return res.status(400).json({error:'Days must be between 1 and 366'});
  const start=action==='renew'?Math.max(Date.now(),Date.parse(farm.expires_at)||0):Date.now();
  p.registry.prepare("UPDATE farms SET status='active',expires_at=? WHERE code=?").run(new Date(start+days*86400000).toISOString(),farm.code);
 }else if(action==='suspend'){p.registry.prepare("UPDATE farms SET status='suspended' WHERE code=?").run(farm.code);}
 else return res.status(400).json({error:'Invalid action'});
 res.json(p.findFarm(farm.code));
});
module.exports=router;
