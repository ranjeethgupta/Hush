require('dotenv').config();
const express=require('express'),helmet=require('helmet'),rate=require('express-rate-limit'),jwt=require('jsonwebtoken'),crypto=require('crypto'),Database=require('better-sqlite3'),http=require('http'),{Server}=require('socket.io');
const E=process.env,KEY=Buffer.from(E.ENC_KEY||'','hex'),TW=!!E.TWILIO_VERIFY_SID;
if(!E.JWT_SECRET||KEY.length!==32)throw new Error('Set JWT_SECRET and a 64-hex-char ENC_KEY in .env');
if(!TW&&E.NODE_ENV==='production')throw new Error('Twilio Verify is required in production');
const db=new Database(E.DB_PATH||'hush.db');db.pragma('journal_mode=WAL');
db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,ph TEXT UNIQUE,pe TEXT,nick TEXT UNIQUE,age INT,bio TEXT,ints TEXT,lat REAL,lng REAL,seen INT,premium INT DEFAULT 0,role TEXT DEFAULT 'user',banned INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS grps(id INTEGER PRIMARY KEY,name TEXT,descr TEXT,mode TEXT,owner INT);
CREATE TABLE IF NOT EXISTS members(gid INT,uid INT,alias TEXT,ok INT,PRIMARY KEY(gid,uid),UNIQUE(gid,alias));
CREATE TABLE IF NOT EXISTS msgs(id INTEGER PRIMARY KEY,gid INT,uid INT,alias TEXT,text TEXT,hidden INT DEFAULT 0,ts INT);
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY,gid INT,alias TEXT,mid INT,reason TEXT,rby TEXT,status TEXT DEFAULT 'pending',ts INT);
CREATE TABLE IF NOT EXISTS blocks(a INT,b INT,PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS dms(id INTEGER PRIMARY KEY,a INT,b INT,text TEXT,hidden INT DEFAULT 0,rd INT DEFAULT 0,ts INT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,uid INT,act TEXT,detail TEXT,ts INT);`);
// Phone numbers: AES-256-GCM at rest (pe) + keyed HMAC (ph) for lookup/ban checks. Message text is encrypted too.
const enc=t=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',KEY,iv),b=Buffer.concat([c.update(t,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b]).toString('base64')};
const dec=s=>{const b=Buffer.from(s,'base64'),d=crypto.createDecipheriv('aes-256-gcm',KEY,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8')};
const hash=p=>crypto.createHmac('sha256',KEY).update(p).digest('hex');
const hav=(a,b,c,d)=>{const r=x=>x*Math.PI/180,h=Math.sin(r(c-a)/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(r(d-b)/2)**2;return 12742*Math.asin(Math.sqrt(h))};
const sign=u=>jwt.sign({id:u.id},E.JWT_SECRET,{expiresIn:'7d'});
const userOf=t=>{try{const u=db.prepare('SELECT * FROM users WHERE id=?').get(jwt.verify(t||'',E.JWT_SECRET).id);return u&&!u.banned?u:null}catch{return null}};
const pub=u=>({nick:u.nick,age:u.age,bio:u.bio,ints:u.ints,premium:!!u.premium,role:u.role});
const auth=(q,s,n)=>{const u=userOf((q.headers.authorization||'').slice(7));if(!u)return s.status(401).json({error:'Please sign in again.'});q.u=u;db.prepare('UPDATE users SET seen=? WHERE id=?').run(Date.now(),u.id);n()};
const mod=(q,s,n)=>['admin','moderator'].includes(q.u.role)?n():s.status(403).json({error:'Moderators only.'});
const bad=(s,m,c=400)=>s.status(c).json({error:m});
const tw=(p,b)=>fetch(`https://verify.twilio.com/v2/Services/${E.TWILIO_VERIFY_SID}/${p}`,{method:'POST',headers:{Authorization:'Basic '+Buffer.from(E.TWILIO_ACCOUNT_SID+':'+E.TWILIO_AUTH_TOKEN).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(b)}).then(r=>r.json());
async function moderate(t){
 if(E.OPENAI_API_KEY)try{const r=await fetch('https://api.openai.com/v1/moderations',{method:'POST',headers:{Authorization:'Bearer '+E.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'omni-moderation-latest',input:t})}).then(r=>r.json()),x=r.results[0],c=x.category_scores;
  if(c['harassment/threatening']>.5||c['hate/threatening']>.5||c['violence']>.85)return'high';if(x.flagged)return'medium';return'ok'}catch{}
 const l=t.toLowerCase();
 if(/(kill you|hurt you|find where you live|rape)/.test(l))return'high';
 if(/(idiot|stupid|hate you|loser|slut|bitch)/.test(l))return'medium';
 if(/(buy now|free money|click here|http)/.test(l))return'low';return'ok'}

const app=express(),srv=http.createServer(app),io=new Server(srv);
app.set('trust proxy',1);app.use(helmet(),express.json({limit:'20kb'}),'/api',rate({windowMs:6e4,limit:120}));
app.get('/healthz',(q,s)=>s.send('ok'));
app.use(express.static('public'));
const otps=new Map();
app.post('/api/otp/send',rate({windowMs:6e4,limit:3}),async(q,s)=>{const p=String(q.body.phone||'');
 if(!/^\+\d{8,15}$/.test(p))return bad(s,'Use international format, e.g. +919812345678.');
 if(TW){const r=await tw('Verifications',{To:p,Channel:'sms'});if(r.status!=='pending')return bad(s,'Could not send the SMS.',502)}
 else{const c=String(crypto.randomInt(1e5,1e6));otps.set(p,{c,exp:Date.now()+3e5});console.log('DEV OTP',p,c)}
 s.json({ok:true})});
app.post('/api/otp/verify',rate({windowMs:6e4,limit:10}),async(q,s)=>{const p=String(q.body.phone||''),c=String(q.body.code||'');let ok=false;
 if(TW)ok=(await tw('VerificationCheck',{To:p,Code:c})).status==='approved';
 else{const o=otps.get(p);ok=!!o&&o.exp>Date.now()&&o.c===c;if(ok)otps.delete(p)}
 if(!ok)return bad(s,'Wrong or expired code.',401);
 const h=hash(p);let u=db.prepare('SELECT * FROM users WHERE ph=?').get(h);
 if(!u){const r=(E.ADMIN_PHONES||'').split(',').includes(p)?'admin':'user',i=db.prepare('INSERT INTO users(ph,pe,role,seen) VALUES(?,?,?,?)').run(h,enc(p),r,Date.now()).lastInsertRowid;u=db.prepare('SELECT * FROM users WHERE id=?').get(i)}
 if(u.banned)return bad(s,'This account is suspended.',403);
 s.json({token:sign(u),user:pub(u)})});
app.get('/api/me',auth,(q,s)=>s.json(pub(q.u)));
app.put('/api/me',auth,(q,s)=>{const{nick,age,bio,ints}=q.body;
 if(!/^[\w-]{3,20}$/.test(nick||''))return bad(s,'Nickname: 3-20 letters, numbers, _ or -.');
 if(!(age>=18&&age<=99))return bad(s,'You must be 18 or older.');
 try{db.prepare('UPDATE users SET nick=?,age=?,bio=?,ints=? WHERE id=?').run(nick,age|0,String(bio||'').slice(0,140),String(ints||'').slice(0,100),q.u.id)}catch{return bad(s,'That nickname is taken.',409)}
 s.json({ok:true})});
app.get('/api/me/export',auth,(q,s)=>s.json({profile:pub(q.u),messages:db.prepare('SELECT gid,alias,text,ts FROM msgs WHERE uid=?').all(q.u.id).map(x=>({...x,text:dec(x.text)}))}));
app.delete('/api/me',auth,(q,s)=>{for(const t of['msgs WHERE uid','members WHERE uid','blocks WHERE a','blocks WHERE b','dms WHERE a','dms WHERE b','users WHERE id'])db.prepare('DELETE FROM '+t+'=?').run(q.u.id);s.json({ok:true})});
app.post('/api/location',auth,(q,s)=>{const{lat,lng}=q.body;if(!(Math.abs(lat)<=90&&Math.abs(lng)<=180))return bad(s,'Invalid location.');
 db.prepare('UPDATE users SET lat=?,lng=? WHERE id=?').run(Math.round(lat*200)/200,Math.round(lng*200)/200,q.u.id);s.json({ok:true})}); // stored at ~500 m precision
app.get('/api/nearby',auth,(q,s)=>{const m=q.u;let r=[1,5,10,25,50].includes(+q.query.radius)?+q.query.radius:5;if(r===50&&!m.premium)r=25;
 if(m.lat==null)return bad(s,'Share your location first.');
 const bl=new Set(db.prepare('SELECT b x FROM blocks WHERE a=? UNION SELECT a FROM blocks WHERE b=?').all(m.id,m.id).map(x=>x.x));
 s.json(db.prepare('SELECT id,nick,ints,lat,lng,seen FROM users WHERE nick IS NOT NULL AND lat IS NOT NULL AND banned=0 AND id!=? AND seen>?').all(m.id,Date.now()-30*864e5)
  .filter(u=>!bl.has(u.id)).map(u=>({...u,d:hav(m.lat,m.lng,u.lat,u.lng)})).filter(u=>u.d<=r).sort((a,b)=>a.d-b.d).slice(0,50)
  .map(u=>({nick:u.nick,ints:u.ints,km:u.d<1?0:Math.ceil(u.d*2)/2,mins:Math.round((Date.now()-u.seen)/6e4)})))});
app.post('/api/block',auth,(q,s)=>{const t=db.prepare('SELECT id FROM users WHERE nick=?').get(String(q.body.nick||''));if(t)db.prepare('INSERT OR IGNORE INTO blocks VALUES(?,?)').run(q.u.id,t.id);s.json({ok:true})});

const gm=(g,u)=>db.prepare('SELECT * FROM members WHERE gid=? AND uid=?').get(g,u),gp=id=>db.prepare('SELECT * FROM grps WHERE id=?').get(id);
app.get('/api/groups',auth,(q,s)=>s.json(db.prepare('SELECT g.id,g.name,g.descr,g.mode,(SELECT ok FROM members WHERE gid=g.id AND uid=?) st,g.owner=? mine FROM grps g ORDER BY g.id DESC LIMIT 100').all(q.u.id,q.u.id)));
app.post('/api/groups',auth,(q,s)=>{const{name,descr,mode}=q.body;if(!name||name.length<3)return bad(s,'Group name needs 3+ characters.');
 if(!q.u.premium&&db.prepare('SELECT COUNT(*) c FROM grps WHERE owner=?').get(q.u.id).c>=1)return bad(s,'Free plan allows 1 group. Upgrade to Premium for more.',402);
 const id=db.prepare('INSERT INTO grps(name,descr,mode,owner) VALUES(?,?,?,?)').run(String(name).slice(0,40),String(descr||'').slice(0,200),mode==='approval'?'approval':'public',q.u.id).lastInsertRowid;
 db.prepare('INSERT INTO members VALUES(?,?,?,1)').run(id,q.u.id,'Admin');s.json({id})});
app.post('/api/groups/:id/join',auth,(q,s)=>{const g=gp(q.params.id);if(!g)return bad(s,'Group not found.',404);if(gm(g.id,q.u.id))return s.json({ok:true});
 let a;do{a='Member-'+crypto.randomInt(100,1e6)}while(db.prepare('SELECT 1 FROM members WHERE gid=? AND alias=?').get(g.id,a));
 db.prepare('INSERT INTO members VALUES(?,?,?,?)').run(g.id,q.u.id,a,g.mode==='public'?1:0);s.json({ok:true})});
app.get('/api/groups/:id/requests',auth,(q,s)=>{const g=gp(q.params.id);if(!g||g.owner!==q.u.id)return bad(s,'Owners only.',403);s.json(db.prepare('SELECT alias FROM members WHERE gid=? AND ok=0').all(g.id))});
app.post('/api/groups/:id/approve',auth,(q,s)=>{const g=gp(q.params.id);if(!g||g.owner!==q.u.id)return bad(s,'Owners only.',403);db.prepare('UPDATE members SET ok=1 WHERE gid=? AND alias=?').run(g.id,String(q.body.alias));s.json({ok:true})});
app.get('/api/groups/:id/messages',auth,(q,s)=>{const m=gm(q.params.id,q.u.id);if(!m||!m.ok)return bad(s,'Join this group first.',403);
 s.json({me:m.alias,msgs:db.prepare('SELECT id,alias,text,ts FROM msgs WHERE gid=? AND hidden=0 ORDER BY id DESC LIMIT 50').all(q.params.id).reverse().map(x=>({...x,text:dec(x.text)}))})});
app.post('/api/report',auth,(q,s)=>{const{gid,alias,mid,reason}=q.body;db.prepare('INSERT INTO reports(gid,alias,mid,reason,rby,ts) VALUES(?,?,?,?,?,?)').run(gid|0,String(alias||'').slice(0,20),mid|0,String(reason||'Inappropriate content').slice(0,60),'u'+q.u.id,Date.now());s.json({ok:true})});
app.get('/api/admin/reports',auth,mod,(q,s)=>s.json(db.prepare("SELECT id,gid,alias,reason,status FROM reports WHERE status!='resolved' ORDER BY id DESC LIMIT 100").all()));
app.post('/api/admin/resolve',auth,mod,(q,s)=>{const r=db.prepare('SELECT * FROM reports WHERE id=?').get(q.body.id);if(!r)return bad(s,'Report not found.',404);
 if(q.body.ban){const m=r.gid?db.prepare('SELECT uid FROM members WHERE gid=? AND alias=?').get(r.gid,r.alias):(x=>x&&{uid:x.id})(db.prepare('SELECT id FROM users WHERE nick=?').get(r.alias));if(m){db.prepare('UPDATE users SET banned=1 WHERE id=?').run(m.uid);db.prepare('INSERT INTO audit(uid,act,detail,ts) VALUES(?,?,?,?)').run(q.u.id,'ban','report '+r.id,Date.now())}}
 db.prepare("UPDATE reports SET status='resolved' WHERE id=?").run(r.id);s.json({ok:true})});
const blocked=(a,b)=>!!db.prepare('SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)').get(a,b,b,a);
app.get('/api/dm',auth,(q,s)=>{const i=q.u.id;s.json(db.prepare(`SELECT u.id uid,u.nick,MAX(d.ts) ts,SUM(d.b=? AND d.rd=0) unread FROM dms d JOIN users u ON u.id=(CASE WHEN d.a=? THEN d.b ELSE d.a END) WHERE (d.a=? OR d.b=?) AND d.hidden=0 AND u.banned=0 GROUP BY u.id ORDER BY ts DESC LIMIT 50`).all(i,i,i,i).filter(c=>!blocked(i,c.uid)).map(c=>({nick:c.nick,ts:c.ts,unread:c.unread})))});
app.get('/api/dm/:nick',auth,(q,s)=>{const t=db.prepare('SELECT id FROM users WHERE nick=? AND banned=0').get(q.params.nick);if(!t||blocked(q.u.id,t.id))return bad(s,'This chat is unavailable.',404);
 db.prepare('UPDATE dms SET rd=1 WHERE a=? AND b=?').run(t.id,q.u.id);
 s.json(db.prepare('SELECT id,a,text,ts FROM dms WHERE hidden=0 AND ((a=? AND b=?) OR (a=? AND b=?)) ORDER BY id DESC LIMIT 50').all(q.u.id,t.id,t.id,q.u.id).reverse().map(x=>({id:x.id,mine:x.a===q.u.id,text:dec(x.text),ts:x.ts})))});
app.use((e,q,s,n)=>{console.error(e);s.status(500).json({error:'Something went wrong. Try again.'})});

io.use((so,n)=>{const u=userOf(so.handshake.auth.token);if(!u)return n(new Error('auth'));so.u=u;n()});
io.on('connection',so=>{
 so.join('u'+so.u.id);
 so.on('dm',async({to,text}={})=>{text=String(text||'').trim().slice(0,500);const t=db.prepare('SELECT id,nick FROM users WHERE nick=? AND banned=0').get(String(to||''));
  if(!t||!text||t.id===so.u.id||Date.now()-(so.last||0)<500)return;so.last=Date.now();
  if(blocked(so.u.id,t.id))return so.emit('notice','You can\u2019t message this person.');
  const lvl=await moderate(text);
  if(lvl==='high'){db.prepare('INSERT INTO reports(gid,alias,mid,reason,rby,ts) VALUES(?,?,?,?,?,?)').run(0,so.u.nick,0,'AI: threat in DM','ai',Date.now());return so.emit('notice','Message blocked and reported: threats are not allowed.')}
  const id=db.prepare('INSERT INTO dms(a,b,text,hidden,ts) VALUES(?,?,?,?,?)').run(so.u.id,t.id,enc(text),lvl==='medium'?1:0,Date.now()).lastInsertRowid;
  if(lvl==='medium')return so.emit('notice','Message hidden: it looked like harassment.');
  if(lvl==='low')so.emit('notice','Warning: this looks like spam.');
  io.to('u'+so.u.id).to('u'+t.id).emit('dm',{id,from:so.u.nick,to:t.nick,text,ts:Date.now()})});
 so.on('join',(gid,cb)=>{const m=gm(gid,so.u.id);if(m&&m.ok){so.join('g'+gid);cb&&cb(true)}else cb&&cb(false)});
 so.on('msg',async({gid,text}={})=>{const m=gm(gid,so.u.id);text=String(text||'').trim().slice(0,500);
  if(!m||!m.ok||!text||Date.now()-(so.last||0)<500)return;so.last=Date.now();
  const lvl=await moderate(text);
  if(lvl==='high'){db.prepare('INSERT INTO reports(gid,alias,mid,reason,rby,ts) VALUES(?,?,?,?,?,?)').run(gid,m.alias,0,'AI: threat','ai',Date.now());return so.emit('notice','Message blocked and reported: threats are not allowed.')}
  const id=db.prepare('INSERT INTO msgs(gid,uid,alias,text,hidden,ts) VALUES(?,?,?,?,?,?)').run(gid,so.u.id,m.alias,enc(text),lvl==='medium'?1:0,Date.now()).lastInsertRowid;
  if(lvl==='medium')return so.emit('notice','Message hidden: it looked like harassment.');
  if(lvl==='low')so.emit('notice','Warning: this looks like spam.');
  io.to('g'+gid).emit('msg',{gid,id,alias:m.alias,text,ts:Date.now()})})});
srv.listen(E.PORT||3000,()=>console.log('Hush running on :'+(E.PORT||3000)+(TW?'':' (DEV OTP mode)')));
