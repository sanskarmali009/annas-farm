// Every query is tied to the request's verified farm context.
const platform=require('./platform-db');
module.exports=new Proxy({},{
 get(_target,key){if(key==='currentFarm')return platform.currentFarm;const db=platform.connection();const value=db[key];return typeof value==='function'?value.bind(db):value;}
});
