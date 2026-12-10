import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {readMailbox} from './mail-readonly.mjs';

export function createMailLogin({read=readMailbox}={}){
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
    if(req.method==='GET'&&['/login','/mail-login.js','/mail-login.css'].includes(url.pathname)){
      const file=url.pathname==='/login'?'mail-login.html':url.pathname.slice(1);
      try{const content=await readFile(new URL('./public/'+file,import.meta.url));res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8',...headers});return res.end(content);}catch{return reply(404,{error:'Bulunamadı'});}
    }
    if(url.pathname==='/status'&&req.method==='GET')return reply(200,{busy,result});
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
        result={ok:preview.ok,checkedAt:preview.checkedAt,readOnly:preview.readOnly,total:preview.total,fetched:preview.fetched,sent:0};
        return reply(200,preview);
      }catch{
        result={ok:false,checkedAt:new Date().toISOString(),sent:0,error:'Bağlantı veya giriş doğrulanamadı. Şifreyi ve hesabın IMAP erişimini kontrol edin.'};
        return reply(400,result);
      }finally{if(input&&typeof input==='object')input.password='';raw?.fill(0);for(const chunk of chunks)chunk.fill(0);busy=false;}
    }
    return reply(404,{error:'Bulunamadı'});
  });
  server.requestTimeout=65000;server.headersTimeout=10000;
  return {server,token};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {server,token}=createMailLogin();
  server.listen(0,'127.0.0.1',()=>console.log(`Yerel giriş ekranı: http://127.0.0.1:${server.address().port}/?session=${token}`));
  setTimeout(()=>{server.closeAllConnections();server.close();},20*60*1000).unref();
}
