import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {privateMailPath} from './private-mail-db.mjs';
import {passwordRecord} from './management-server.mjs';
export function createManagementSetup({save}={}){
 const token=randomBytes(32).toString('hex');let done=false,busy=false;
 const server=http.createServer(async(req,res)=>{
  const origin=`http://127.0.0.1:${server.address().port}`,headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
  const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(data));};
  if(req.headers.host!==new URL(origin).host)return reply(403,{error:'Yerel adres gerekli'});
  const u=new URL(req.url,origin);
  if(u.pathname==='/'&&req.method==='GET'&&u.searchParams.get('session')===token){res.writeHead(303,{...headers,Location:'/setup','Set-Cookie':`ra_setup=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1200`});return res.end();}
  if(!(req.headers.cookie||'').split(';').some(c=>c.trim()===`ra_setup=${token}`))return reply(401,{error:'Kurulum oturumu geçersiz'});
  const files={'/setup':'management-setup.html','/management-setup.js':'management-setup.js','/management.css':'management.css'};
  if(req.method==='GET'&&files[u.pathname]){const f=files[u.pathname];const body=await readFile(new URL('./public/'+f,import.meta.url));res.writeHead(200,{...headers,'Content-Type':f.endsWith('.html')?'text/html; charset=utf-8':f.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});return res.end(body);}
  if(u.pathname!=='/setup'||req.method!=='POST')return reply(404,{error:'Bulunamadı'});
  if(req.headers.origin!==origin||!String(req.headers['content-type']).startsWith('application/json'))return reply(403,{error:'Yerel işlem gerekli'});
  if(done||busy)return reply(409,{error:'Kurulum tamamlandı veya sürüyor'});
  busy=true;let input;const chunks=[];
  try{let size=0;for await(const c of req){size+=c.length;if(size>2048)throw new Error();chunks.push(c);}input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(!input||Object.keys(input).some(k=>!['password','confirmation'].includes(k))||typeof input.password!=='string'||input.password!==input.confirmation)throw new Error();
   const record=await passwordRecord(input.password);await save(record);done=true;return reply(200,{ok:true,message:'Panel şifresi güvenli özet olarak kaydedildi. Gerçek şifre saklanmadı. Panelin başlatılması için sohbetten haber verin; ajanlar kapalı kalır.'});
  }catch{return reply(400,{error:'Kurulum tamamlanamadı. Şifreler aynı ve 16–200 karakter olmalı. Mevcut şifre dosyası varsa üzerine yazılmaz.'});}
  finally{if(input&&typeof input==='object'){input.password='';input.confirmation='';}for(const c of chunks)c.fill(0);busy=false;}
 });return {server,token};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const file=path.join(path.dirname(privateMailPath()),'management-credential.json');
 const {server,token}=createManagementSetup({save:record=>writeFile(file,JSON.stringify(record),{encoding:'utf8',flag:'wx',mode:0o600})});
 server.listen(0,'127.0.0.1',()=>console.log(`Yerel panel şifresi kurulumu: http://127.0.0.1:${server.address().port}/?session=${token}`));
 setTimeout(()=>{server.closeAllConnections();server.close();},1200000).unref();
}
