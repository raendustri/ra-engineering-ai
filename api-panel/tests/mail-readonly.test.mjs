import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readMailbox,mailDate} from '../mail-readonly.mjs';
import {createMailLogin} from '../mail-login-local.mjs';

test('mail pilot opens read-only and fetches at most three envelopes; never stores or sends',async()=>{
  let closed=false;
  class Fake extends EventEmitter{
    constructor(options){super();assert.equal(options.logger,false);assert.equal(options.tls.rejectUnauthorized,true);assert.equal(options.auth.user,'info@raendustri.com');this.auth=options.auth;}
    async connect(){}
    async mailboxOpen(name,options){assert.equal(name,'INBOX');assert.equal(options.readOnly,true);return {readOnly:true,exists:10,uidValidity:123n};}
    async *fetch(range,query){assert.equal(range,'8:10');assert.deepEqual(query,{uid:true,envelope:true,size:true,internalDate:true});yield {uid:9,size:99,envelope:{subject:'Synthetic',from:[{address:'test@example.invalid'}],date:new Date('2026-01-01')}};}
    close(){assert.equal(this.auth.pass,'');closed=true;}
  }
  const result=await readMailbox('synthetic-test',{Client:Fake});assert.equal(result.fetched,1);assert.equal(result.sent,0);assert.equal(closed,true);
});
test('mail dates accept strings and fall back to server delivery date without inventing a date',()=>{
  assert.equal(mailDate('Wed, 09 Dec 2026 16:31:07 +0000').date,'2026-12-09T16:31:07.000Z');
  assert.deepEqual(mailDate('invalid',new Date('2026-12-10T06:00:00Z')),{date:'2026-12-10T06:00:00.000Z',dateSource:'server'});
  assert.deepEqual(mailDate(null,null),{date:null,dateSource:null});
});
test('mail pilot refuses a writable mailbox and closes after failure',async()=>{
  let closed=false;
  class Fake extends EventEmitter{async connect(){}async mailboxOpen(){return {readOnly:false};}close(){closed=true;}}
  await assert.rejects(readMailbox('test',{Client:Fake}),/READ_ONLY_REQUIRED/);assert.equal(closed,true);
});
test('empty inbox does not fetch and failed authentication still closes the connection',async()=>{
  let closed=0;
  class Empty extends EventEmitter{async connect(){}async mailboxOpen(){return {readOnly:true,exists:0,uidValidity:1n};}close(){closed++;}}
  const result=await readMailbox('synthetic',{Client:Empty});assert.equal(result.fetched,0);assert.equal(closed,1);
  class Failure extends Empty{async connect(){throw new Error('Synthetic failure');}}
  await assert.rejects(readMailbox('synthetic',{Client:Failure}));assert.equal(closed,2);
});
test('local login requires session and matching origin and returns only sanitized status',async t=>{
  let called=0;
  const {server,token}=createMailLogin({read:async password=>{assert.equal(password,'synthetic');called++;return {ok:true,total:1,fetched:1,messages:[{subject:'Private test subject'}],sent:0};}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
  const base=`http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base+'/status')).status,401);
  let r=await fetch(base+'/?session='+token,{redirect:'manual'});assert.equal(r.status,303);const cookie=r.headers.get('set-cookie').split(';')[0];
  const headers={Cookie:cookie,Origin:base,'Content-Type':'application/json'};
  r=await fetch(base+'/check',{method:'POST',headers:{...headers,Origin:'https://evil.invalid'},body:'{"password":"synthetic"}'});assert.equal(r.status,403);assert.equal(called,0);
  r=await fetch(base+'/check',{method:'POST',headers,body:'{"password":"synthetic"}'});assert.equal(r.status,200);assert.equal(called,1);
  r=await fetch(base+'/status',{headers:{Cookie:cookie}});const text=await r.text();assert.doesNotMatch(text,/Private test subject|synthetic/);assert.equal(JSON.parse(text).result.fetched,1);
});
test('login errors never echo credentials or server errors',async t=>{
  const {server,token}=createMailLogin({read:async()=>{throw new Error('synthetic-secret upstream detail');}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
  const base=`http://127.0.0.1:${server.address().port}`;
  const session=await fetch(base+'/?session='+token,{redirect:'manual'}),cookie=session.headers.get('set-cookie').split(';')[0];
  const headers={Cookie:cookie,Origin:base,'Content-Type':'application/json'};
  for(let i=0;i<5;i++){const r=await fetch(base+'/check',{method:'POST',headers,body:'{"password":"synthetic-secret"}'});assert.equal(r.status,400);assert.doesNotMatch(await r.text(),/synthetic-secret|upstream/);}
  const limited=await fetch(base+'/check',{method:'POST',headers,body:'{"password":"synthetic-secret"}'});assert.equal(limited.status,429);
  const status=await fetch(base+'/status',{headers:{Cookie:cookie}});assert.doesNotMatch(await status.text(),/synthetic-secret|upstream/);
});
