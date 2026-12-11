import http from 'node:http';
import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {privateControl} from './private-control.mjs';
import {privateMailPath} from './private-mail-db.mjs';
const derive=promisify(scrypt);
export async function passwordRecord(password){
 if(typeof password!=='string'||password.length<16||password.length>200)throw new Error('PASSWORD_LENGTH');
 const salt=randomBytes(32).toString('hex');return {salt,hash:(await derive(password,salt,64)).toString('hex')};
}
export function createManagementServer({credential,snapshot,publicOrigin=null,now=()=>Date.now()}={}){
 if(!credential||!/^[a-f0-9]{64}$/.test(credential.salt)||!/^[a-f0-9]{128}$/.test(credential.hash)||typeof snapshot!=='function')throw new Error('MANAGEMENT_CONFIG_REQUIRED');
 if(publicOrigin){const u=new URL(publicOrigin);if(u.protocol!=='https:'||u.origin!==publicOrigin)throw new Error('HTTPS_ORIGIN_REQUIRED');}
 const sessions=new Map();let failures=0,blockedUntil=0,checking=false;
 const server=http.createServer(async(req,res)=>{
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
  const json=(status,data,extra={})=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers,...extra});res.end(JSON.stringify(data));};
  // Bind only to loopback. Remote mode requires an explicitly configured HTTPS proxy origin.
  const origin=publicOrigin||`http://127.0.0.1:${server.address().port}`;
  if(req.headers.host!==new URL(origin).host)return json(403,{error:'Adres doğrulanamadı'});
  if(publicOrigin&&(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||req.headers['x-forwarded-proto']!=='https'))return json(403,{error:'Güvenli bağlantı gerekli'});
  if(publicOrigin)res.setHeader('Strict-Transport-Security','max-age=31536000');
  const p=new URL(req.url,origin).pathname;
  if(['POST','PUT','PATCH','DELETE'].includes(req.method)&&(req.headers.origin!==origin||!String(req.headers['content-type']).startsWith('application/json')))return json(403,{error:'İşlem kaynağı doğrulanamadı'});
  const staticFiles={'/':'management.html','/management.js':'management.js','/management.css':'management.css'};
  if(req.method==='GET'&&staticFiles[p]){try{const f=staticFiles[p],body=await readFile(new URL('./public/'+f,import.meta.url));res.writeHead(200,{...headers,'Content-Type':f.endsWith('.html')?'text/html; charset=utf-8':f.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});return res.end(body);}catch{return json(404,{error:'Bulunamadı'});}}
  const cookie=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('ra_management='))?.slice(14)||'';
  for(const [key,s]of sessions)if(s.until<=now()||s.idle<=now())sessions.delete(key);
  const session=sessions.get(cookie);
  if(p==='/api/login'&&req.method==='POST'){
   if(blockedUntil>now()||checking)return json(429,{error:'Giriş deneme sınırı; daha sonra tekrar deneyin'});
   checking=true;let input;
   try{
    let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>2048)throw new Error();chunks.push(c);}
    try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}finally{for(const c of chunks)c.fill(0);}
    if(typeof input?.password!=='string'||input.password.length>200||Object.keys(input).some(k=>k!=='password'))throw new Error();
    const hash=await derive(input.password,credential.salt,64);
    if(!timingSafeEqual(hash,Buffer.from(credential.hash,'hex'))){failures++;if(failures>=5){blockedUntil=now()+15*60000;failures=0;}return json(401,{error:'Giriş bilgisi doğrulanamadı'});}
    failures=0;if(cookie)sessions.delete(cookie);if(sessions.size>=20)sessions.delete(sessions.keys().next().value);
    const token=randomBytes(32).toString('hex');sessions.set(token,{until:now()+8*3600000,idle:now()+30*60000});
    return json(200,{ok:true},{'Set-Cookie':`ra_management=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${publicOrigin?'; Secure':''}`});
   }catch{return json(400,{error:'Giriş isteği geçersiz'});}finally{if(input&&typeof input==='object')input.password='';checking=false;}
  }
  if(!session)return json(401,{error:'Giriş gerekli veya oturum kapandı'});
  session.idle=now()+30*60000;
  if(p==='/api/logout'&&req.method==='POST'){sessions.delete(cookie);return json(200,{ok:true},{'Set-Cookie':`ra_management=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${publicOrigin?'; Secure':''}`});}
  if(p==='/api/control'&&req.method==='GET'){try{return json(200,{...snapshot(),checkedAt:new Date(now()).toISOString(),access:{remotePrepared:!!publicOrigin,idleMinutes:30}});}catch{return json(503,{error:'Özel kayıt kaynağına ulaşılamadı; işlemler kapalı'});}}
  return json(404,{error:'Bu panel salt okunurdur; işlem yolu yok'});
 });
 server.requestTimeout=15000;server.headersTimeout=10000;return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 // Credential file is private and created separately; never accept a password in CLI arguments.
 const file=process.env.RA_MANAGEMENT_CREDENTIAL_FILE;if(!file)throw new Error('RA_MANAGEMENT_CREDENTIAL_FILE_REQUIRED');
 const credential=JSON.parse(await readFile(file,'utf8'));
 const db=new DatabaseSync(privateMailPath(),{readOnly:true});
 const store={db,policy:()=>db.prepare('SELECT mode,sales_ready,purchasing_ready,checks_passed FROM private_policy WHERE id=1').get()};
 const server=createManagementServer({credential,snapshot:()=>privateControl(store),publicOrigin:process.env.RA_MANAGEMENT_ORIGIN||null});
 server.once('close',()=>db.close());server.listen(Number(process.env.RA_MANAGEMENT_PORT||4850),'127.0.0.1',()=>console.log('Özel yönetim paneli yerel olarak hazır. İnternete yayın yapılmadı.'));
}
