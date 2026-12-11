import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createManagementServer,passwordRecord} from '../management-server.mjs';
import {createManagementSetup} from '../management-setup.mjs';
const password='Synthetic-panel-password-2026';
function rawFetch(url,{method='GET',headers={},body}={}){return new Promise((resolve,reject)=>{const req=http.request(url,{method,headers},res=>{let text='';res.setEncoding('utf8');res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,headers:new Headers(res.headers),text:async()=>text}));});req.on('error',reject);req.end(body);});}
async function fixture(t,extra={}){const clock={value:Date.now()},credential=await passwordRecord(password);let reads=0;const server=createManagementServer({credential,now:()=>clock.value,snapshot:()=>{reads++;return {liveEnabled:false,sendingEnabled:false,purchasingEnabled:false};},...extra});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});const base=`http://127.0.0.1:${server.address().port}`,headers={Origin:base,'Content-Type':'application/json'};return {clock,server,base,headers,reads:()=>reads,login:()=>fetch(base+'/api/login',{method:'POST',headers,body:JSON.stringify({password})})};}
test('management requires login, rotates cookies, expires idle sessions and invalidates logout',async t=>{
 const f=await fixture(t);assert.equal((await fetch(f.base+'/api/control')).status,401);assert.equal(f.reads(),0);
 let r=await f.login();assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];assert.match(r.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
 r=await fetch(f.base+'/api/control',{headers:{Cookie:cookie}});assert.equal(r.status,200);assert.equal((await r.json()).liveEnabled,false);assert.equal(r.headers.get('cache-control'),'no-store');
 assert.equal((await fetch(f.base+'/api/logout',{method:'POST',headers:{...f.headers,Cookie:cookie},body:'{}'})).status,200);assert.equal((await fetch(f.base+'/api/control',{headers:{Cookie:cookie}})).status,401);
 r=await f.login();const next=r.headers.get('set-cookie').split(';')[0];assert.notEqual(next,cookie);f.clock.value+=31*60000;assert.equal((await fetch(f.base+'/api/control',{headers:{Cookie:next}})).status,401);
});
test('management rejects missing/foreign Origin, wrong Host, brute force and execution endpoints',async t=>{
 const f=await fixture(t);for(const Origin of [undefined,'https://foreign.invalid']){const h={'Content-Type':'application/json'};if(Origin)h.Origin=Origin;assert.equal((await fetch(f.base+'/api/login',{method:'POST',headers:h,body:JSON.stringify({password})})).status,403);}
 for(const body of ['null','"invalid"','42','{}'])assert.equal((await fetch(f.base+'/api/login',{method:'POST',headers:f.headers,body})).status,400);
 assert.equal((await rawFetch(f.base+'/',{headers:{Host:'foreign.invalid'}})).status,403);
 const login=await f.login(),Cookie=login.headers.get('set-cookie').split(';')[0];
 for(const endpoint of ['/api/control','/api/activate','/api/send','/api/purchase','/api/mail/check'])assert.equal((await fetch(f.base+endpoint,{method:'POST',headers:{...f.headers,Cookie},body:'{}'})).status,404);
 for(let i=0;i<5;i++)assert.equal((await fetch(f.base+'/api/login',{method:'POST',headers:f.headers,body:JSON.stringify({password:'wrong'})})).status,401);assert.equal((await f.login()).status,429);f.clock.value+=16*60000;assert.equal((await f.login()).status,200);
});
test('remote management enforces configured HTTPS proxy and never leaks snapshot errors',async t=>{
 assert.throws(()=>createManagementServer({credential:{salt:'a'.repeat(64),hash:'b'.repeat(128)},snapshot:()=>({}),publicOrigin:'http://unsafe.invalid'}),/HTTPS/);
 const f=await fixture(t,{publicOrigin:'https://panel.example.invalid',snapshot:()=>{throw new Error('private database path');}});
 assert.equal((await rawFetch(f.base+'/',{headers:{Host:'panel.example.invalid'}})).status,403);
 const headers={Host:'panel.example.invalid',Origin:'https://panel.example.invalid','X-Forwarded-Proto':'https','Content-Type':'application/json'};
 const r=await rawFetch(f.base+'/api/login',{method:'POST',headers,body:JSON.stringify({password})});assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/; Secure/);assert.ok(r.headers.get('strict-transport-security'));
 const out=await rawFetch(f.base+'/api/control',{headers:{...headers,Cookie:r.headers.get('set-cookie').split(';')[0]}});assert.equal(out.status,503);assert.doesNotMatch(await out.text(),/private database path/);
});
test('local credential setup requires secret session and origin, stores hash only and cannot overwrite',async t=>{
 const saved=[];const {server,token}=createManagementSetup({save:async record=>saved.push(record)});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});const base=`http://127.0.0.1:${server.address().port}`;
 assert.equal((await fetch(base+'/setup')).status,401);const r=await fetch(base+'/?session='+token,{redirect:'manual'}),Cookie=r.headers.get('set-cookie').split(';')[0],body=JSON.stringify({password,confirmation:password});
 assert.equal((await fetch(base+'/setup',{method:'POST',headers:{Cookie,'Content-Type':'application/json'},body})).status,403);
 const headers={Cookie,Origin:base,'Content-Type':'application/json'};assert.equal((await fetch(base+'/setup',{method:'POST',headers,body:JSON.stringify({password,confirmation:'different'})})).status,400);assert.equal(saved.length,0);
 for(const invalid of ['null','"invalid"','42'])assert.equal((await fetch(base+'/setup',{method:'POST',headers,body:invalid})).status,400);
 assert.equal((await fetch(base+'/setup',{method:'POST',headers,body})).status,200);assert.equal(saved.length,1);assert.deepEqual(Object.keys(saved[0]).sort(),['hash','salt']);assert.ok(!JSON.stringify(saved).includes(password));assert.equal((await fetch(base+'/setup',{method:'POST',headers,body})).status,409);
});
