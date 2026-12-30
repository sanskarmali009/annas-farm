const Database=require('better-sqlite3');
const path=require('node:path');
const fs=require('node:fs');
const {AsyncLocalStorage}=require('node:async_hooks');
const bcrypt=require('bcryptjs');
const root=process.env.RAILWAY_VOLUME_MOUNT_PATH||__dirname;
fs.mkdirSync(root,{recursive:true});
const registry=new Database(path.join(root,'platform.db'));
registry.pragma('journal_mode=WAL');
registry.exec(`
CREATE TABLE IF NOT EXISTS farms(code TEXT PRIMARY KEY,name TEXT NOT NULL,city TEXT NOT NULL DEFAULT '',owner_email TEXT NOT NULL UNIQUE,status TEXT NOT NULL DEFAULT 'pending',expires_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS identities(role TEXT NOT NULL,mobile TEXT NOT NULL,password TEXT NOT NULL,profile TEXT NOT NULL,PRIMARY KEY(role,mobile));
CREATE TABLE IF NOT EXISTS superadmin(id INTEGER PRIMARY KEY CHECK(id=1),email TEXT NOT NULL,password TEXT NOT NULL);
`);
registry.prepare("INSERT OR IGNORE INTO farms(code,name,city,owner_email,status,expires_at) VALUES('AF001',?,?,'admin@annasfarm.com','active',NULL)").run("Anna's Farm","Satara");
if(!registry.prepare('SELECT id FROM superadmin WHERE id=1').get()){
 registry.prepare('INSERT INTO superadmin VALUES(1,?,?)').run(process.env.SUPER_ADMIN_EMAIL||'owner@annasfarm.com',bcrypt.hashSync(process.env.SUPER_ADMIN_PASSWORD||'owner123',12));
}
const ctx=new AsyncLocalStorage(), connections=new Map();
function isActive(f){return !!f&&f.status==='active'&&(!f.expires_at||Date.parse(f.expires_at)>Date.now());}
function findFarm(code){return registry.prepare('SELECT * FROM farms WHERE code=?').get(String(code||'').trim().toUpperCase());}
function currentFarm(){return ctx.getStore()||'AF001';}
function connection(code=currentFarm()){
 if(!findFarm(code))throw new Error('Unknown farm');
 if(connections.has(code))return connections.get(code);
 const filename=code==='AF001'?'annas_farm.db':code+'.db';
 const db=new Database(path.join(root,filename));db.pragma('journal_mode=WAL');db.pragma('foreign_keys=ON');
 require('./schema')(db,code==='AF001');connections.set(code,db);return db;
}
function run(code,fn){return ctx.run(code,fn);}
function importIdentity(role,row){
 const {password,mobile,id,status,created_at,updated_at,opening_balance,...profile}=row;
 registry.prepare('INSERT OR IGNORE INTO identities(role,mobile,password,profile) VALUES(?,?,?,?)').run(role,mobile,password,JSON.stringify(profile));
}
function lookup(role,mobile){return registry.prepare('SELECT * FROM identities WHERE role=? AND mobile=?').get(role,String(mobile));}
function saveIdentity(role,mobile,password,profile){registry.prepare('INSERT INTO identities(role,mobile,password,profile) VALUES(?,?,?,?)').run(role,String(mobile),password,JSON.stringify(profile));}
function changePassword(role,mobile,password){registry.prepare('UPDATE identities SET password=? WHERE role=? AND mobile=?').run(password,role,mobile);}
const base=connection('AF001');
for(const row of base.prepare('SELECT * FROM vendors').all())importIdentity('vendor',row);
for(const row of base.prepare('SELECT * FROM farmers').all())importIdentity('farmer',row);
module.exports={registry,findFarm,isActive,currentFarm,connection,run,lookup,saveIdentity,changePassword,root};
