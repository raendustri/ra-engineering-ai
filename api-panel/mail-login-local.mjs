import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {readMailbox} from './mail-readonly.mjs';
import {PrivateMailDB,privateMailPath} from './private-mail-db.mjs';
import {importMailbox} from './mail-import.mjs';
import {readSelectedBodies} from './mail-body-review.mjs';
import {reviewSent} from './mail-sent-review.mjs';
import {observeNewMail} from './mail-routing-preview.mjs';
import {privateControl} from './private-control.mjs';

export function createMailLogin({read=readMailbox,store=null,mode='import'}={}){
  const token=randomBytes(32).toString('hex');
  let result=null,busy=false,attempts=0;
  const server=http.createServer(async(req,res)=>{
    const expected=`127.0.0.1:${server.address().port}`;
    const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
    const reply=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(value));};
    if(req.headers.host!==expected)return reply(403,{error:'Yerel adres gerekli'});
    const url=new URL(req.url,`http://${expected}`);
    if(url.pathname==='/'&&req.method==='GET'&&url.searchParams.get('session')===token){
      res.writeHead(303,{Location:'/login','Set-Cookie':`ra_mail=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1200`,...headers});return res.end();
    }
    if(!(req.headers.cookie||'').split(';').some(c=>c.trim()===`ra_mail=${token}`))return reply(401,{error:'Bu giriş oturumu geçersiz'});
    if(['POST','PATCH','PUT','DELETE'].includes(req.method)&&(req.headers.origin!==`http://${expected}`||!String(req.headers['content-type']).startsWith('application/json')))return reply(403,{error:'Yerel işlem gerekli'});
    if(req.method==='GET'&&['/login','/mail-login.js','/mail-login.css','/private-mail.js','/private-review.js','/sent-review.js','/routing-review.js'].includes(url.pathname)){
      const file=url.pathname==='/login'?(store?(mode==='routing'?'routing-review.html':mode==='sent'?'sent-review.html':mode==='review'?'private-review.html':'private-mail.html'):'mail-login.html'):url.pathname.slice(1);
      try{const content=await readFile(new URL('./public/'+file,import.meta.url));res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8',...headers});return res.end(content);}catch{return reply(404,{error:'Bulunamadı'});}
    }
    if(url.pathname==='/status'&&req.method==='GET')return reply(200,{busy,result});
    if(url.pathname==='/control'&&req.method==='GET'&&store&&mode==='routing')return reply(200,privateControl(store));
    if(url.pathname==='/cases'&&req.method==='GET'&&store)return reply(200,{items:store.cases(),policy:store.policy(),sendingEnabled:false});
    if(url.pathname==='/history'&&req.method==='GET'&&store)return reply(200,{items:store.sentHistory(),policy:store.policy(),sendingEnabled:false});
    if(url.pathname==='/routing'&&req.method==='GET'&&store)return reply(200,{...store.routing.snapshot(),policy:store.policy()});
    const caseMatch=url.pathname.match(/^\/cases\/(\d+)\/(draft|decision)$/);
    if(caseMatch&&req.method==='PATCH'&&store){
      if(mode==='routing'||store.policy().mode!=='active')return reply(423,{error:'İşlemler kapalı. Eski yazışmalar yalnızca incelenebilir.'});
      if(busy)return reply(409,{error:'Önce devam eden işlemin bitmesini bekleyin'});
      try{
        const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>40000)throw new Error('INVALID_REQUEST');chunks.push(c);}
        const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return reply(200,caseMatch[2]==='draft'?store.saveDraft(Number(caseMatch[1]),data):store.decideDraft(Number(caseMatch[1]),data));
      }catch(e){return reply(e.message==='STALE_DRAFT'?409:400,{error:e.message==='CONTENT_REVIEW_REQUIRED'?'Önce ilgili tüm mail metinleri eksiksiz okunmalı':'İşlem kaydedilemedi. Güncel taslağı ve zorunlu alanları kontrol edin.'});}
    }
    if(url.pathname==='/queue'&&req.method==='GET'&&store){
      try{return reply(200,store.list(url.searchParams.has('before')?Number(url.searchParams.get('before')):undefined));}catch{return reply(400,{error:'Geçersiz liste isteği'});}
    }
    if(url.pathname==='/check'&&req.method==='POST'){
      if(req.headers.origin!==`http://${expected}`||!String(req.headers['content-type']).startsWith('application/json'))return reply(403,{error:'Giriş yalnızca yerel ekrandan yapılabilir'});
      if(busy)return reply(409,{error:'Kontrol devam ediyor'});
      if(attempts>=5)return reply(429,{error:'Deneme sınırı doldu. Giriş ekranını yeniden başlatmak gerekiyor'});
      busy=true;
      const chunks=[];let input,raw;
      try{
        let bytes=0;
        for await(const chunk of req){bytes+=chunk.length;if(bytes>8192)throw new Error('INVALID_INPUT');chunks.push(chunk);}
        raw=Buffer.concat(chunks);input=JSON.parse(raw.toString('utf8'));
        if(!input||Object.keys(input).some(k=>k!=='password')||typeof input.password!=='string'||!input.password||input.password.length>1024)throw new Error('INVALID_INPUT');
        attempts++;result=null;
        const preview=await read(input.password);
        result={ok:preview.ok,checkedAt:preview.checkedAt,readOnly:preview.readOnly,total:preview.total,fetched:preview.fetched,inserted:preview.inserted,duplicates:preview.duplicates,remaining:preview.remaining,repeatInserted:preview.repeatInserted,queueTotal:preview.queueTotal,incomplete:preview.incomplete,missing:preview.missing,matched:preview.matched,baselineCaptured:preview.baselineCaptured,blocked:preview.blocked,sent:0};
        return reply(200,preview);
      }catch{
        result={ok:false,checkedAt:new Date().toISOString(),sent:0,error:'İşlem tamamlanamadı. Şifre veya bağlantıyı kontrol edip tekrar deneyin. Tamamlanmış aktarım grupları korunur; tekrar denemek yeni kopya oluşturmaz.'};
        return reply(400,result);
      }finally{if(input&&typeof input==='object')input.password='';raw?.fill(0);for(const chunk of chunks)chunk.fill(0);busy=false;}
    }
    return reply(404,{error:'Bulunamadı'});
  });
  server.requestTimeout=65000;server.headersTimeout=10000;
  return {server,token};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const mode=process.argv.includes('--routing')?'routing':process.argv.includes('--sent')?'sent':process.argv.includes('--review')?'review':'import';
  const store=(process.argv.includes('--import')||['review','sent','routing'].includes(mode))?new PrivateMailDB(privateMailPath()):null;
  if(mode!=='routing')store?.reclassifyPending();
  const {server,token}=createMailLogin(store?{store,mode,read:password=>mode==='routing'?observeNewMail(password,store):mode==='sent'?reviewSent(password,store):mode==='review'?readSelectedBodies(password,store):importMailbox(password,store)}:{});
  server.once('close',()=>store?.close());
  server.listen(0,'127.0.0.1',()=>console.log(`Yerel giriş ekranı: http://127.0.0.1:${server.address().port}/?session=${token}`));
  setTimeout(()=>{server.closeAllConnections();server.close();},20*60*1000).unref();
}
