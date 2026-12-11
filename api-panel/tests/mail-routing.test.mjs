import test from 'node:test';
import assert from 'node:assert/strict';
import {PrivateMailDB} from '../private-mail-db.mjs';
import {referenceIds} from '../mail-routing.mjs';
import {syncNewMailObservation} from '../mail-routing-preview.mjs';
import {createMailLogin} from '../mail-login-local.mjs';
import {privateControl} from '../private-control.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
const account='info@raendustri.com',mailbox='INBOX',at='2026-12-11T09:00:00Z';
const msg=(uid,extra={})=>({uid,messageId:`<m${uid}@example.invalid>`,from:'buyer@example.invalid',subject:'Yeni fiyat talebi',internalDate:'2026-12-11T10:00:00Z',size:100,...extra});
const batch=(messages,validity='1')=>({account,mailbox,validity,start:1,end:500,messages});
function observed(db){db.routing.observe({account,mailbox,validity:'1',lastUid:100,observedAt:at});}
test('first observation reads no historical mail, later UID intake is held and repeated check is idempotent',async()=>{
 const db=new PrivateMailDB(':memory:');let calls=0;const client={async *fetch(range,query,opts){calls++;assert.equal(range,'101:101');assert.equal(opts.uid,true);assert.deepEqual(query.headers,['references']);yield {uid:101,envelope:{messageId:'<m101@example.invalid>',subject:'New request',from:[{address:'buyer@example.invalid'}]},internalDate:new Date('2026-12-11T10:00:00Z'),size:100};}};
 try{
  const one=await syncNewMailObservation(client,{uidValidity:1n,uidNext:101},db,{now:()=>at});assert.equal(one.baselineCaptured,true);assert.equal(calls,0);assert.equal(db.list().total,0);
  const two=await syncNewMailObservation(client,{uidValidity:1n,uidNext:102},db);assert.equal(two.inserted,1);assert.equal(db.routing.snapshot().items[0].route,'hold');
  assert.throws(()=>db.prepareCase([1]),/ROUTING_OBSERVATION_ONLY/);
  assert.equal((await syncNewMailObservation(client,{uidValidity:1n,uidNext:102},db)).inserted,0);assert.equal(calls,1);assert.equal(db.routing.snapshot().items.length,1);assert.equal(db.policy().mode,'study_only');
 }finally{db.close();}
});
test('observation cannot activate even with manually altered readiness flags and baseline is never silently moved',()=>{
 const db=new PrivateMailDB(':memory:');try{
  observed(db);db.routing.observe({account,mailbox,validity:'2',lastUid:400,observedAt:'2026-12-12T09:00:00Z'});assert.equal(db.routing.baseline(account,mailbox).last_uid,100);assert.equal(db.routing.baseline(account,mailbox).uid_validity,'1');
  db.db.exec("UPDATE private_policy SET mode='active',sales_ready=1,purchasing_ready=1,checks_passed=1");db.saveBatch(batch([msg(101)]));assert.equal(db.routing.snapshot().items[0].reason,'observation_only');assert.equal(db.cases().length,0);
 }finally{db.close();}
});
test('UIDVALIDITY change blocks scanning without resetting previous identity or touching old cases',async()=>{
 const db=new PrivateMailDB(':memory:');try{observed(db);let calls=0;const client={async *fetch(){calls++;}};const result=await syncNewMailObservation(client,{uidValidity:2n,uidNext:500},db);assert.equal(result.blocked,true);assert.equal(calls,0);assert.equal(db.routing.baseline(account,mailbox).uid_validity,'1');}finally{db.close();}
});
test('interrupted new-header fetch replays the whole batch without partial routes or duplicates',async()=>{
 const db=new PrivateMailDB(':memory:');let fail=true;const ranges=[];
 const client={async *fetch(range){ranges.push(range);yield {uid:101,envelope:{messageId:'<retry@example.invalid>',subject:'Synthetic quote'},internalDate:new Date('2026-12-11T10:00:00Z')};if(fail)throw new Error('synthetic disconnect');}};
 try{observed(db);await assert.rejects(syncNewMailObservation(client,{uidValidity:1n,uidNext:103},db),/synthetic disconnect/);
  assert.equal(db.list().total,0);assert.equal(db.routing.snapshot().items.length,0);assert.equal(db.lastUid(account,mailbox,'1'),0);
  fail=false;const retried=await syncNewMailObservation(client,{uidValidity:1n,uidNext:103},db);assert.equal(retried.inserted,1);assert.equal(db.lastUid(account,mailbox,'1'),102);assert.deepEqual(ranges,['101:102','101:102']);
  assert.equal((await syncNewMailObservation(client,{uidValidity:1n,uidNext:103},db)).inserted,0);assert.equal(db.routing.snapshot().items.length,1);
 }finally{db.close();}
});
test('large UID gaps are bounded per check and resume from the committed checkpoint',async()=>{
 const db=new PrivateMailDB(':memory:');const ranges=[];const client={async *fetch(range){ranges.push(range);}};
 try{observed(db);const first=await syncNewMailObservation(client,{uidValidity:1n,uidNext:4202},db);assert.equal(first.remaining,true);assert.equal(ranges.length,20);assert.equal(db.lastUid(account,mailbox,'1'),4100);
  const second=await syncNewMailObservation(client,{uidValidity:1n,uidNext:4202},db);assert.equal(second.remaining,false);assert.equal(ranges.at(-1),'4101:4201');assert.equal(db.lastUid(account,mailbox,'1'),4201);assert.equal(db.list().total,0);
 }finally{db.close();}
});
test('new replies to held incoming or sent message identities remain historical; weak topic match is quarantined',()=>{
 const db=new PrivateMailDB(':memory:');try{
  db.saveBatch(batch([msg(1,{messageId:'<old@example.invalid>',subject:'Original topic'})]));db.prepareCase([1]);db.holdHistoricalCases();
  db.saveSent({mailbox:'Sent',validity:'2',uid:1,messageId:'<sent@example.invalid>',subject:'Original topic',recipients:'buyer@example.invalid',date:at,text:'Synthetic sent response',complete:true,links:[{caseId:1,kind:'in_reply_to'}]});observed(db);
  db.saveBatch(batch([msg(101,{subject:'Renamed topic',referenceIds:['<old@example.invalid>']}),msg(102,{referenceIds:['<sent@example.invalid>']}),msg(103,{subject:'Re: Original topic'})]));
  const routes=db.routing.snapshot().items.filter(r=>r.uid>100);assert.equal(routes.find(r=>r.uid===101).route,'historical_archive');assert.equal(routes.find(r=>r.uid===102).route,'historical_archive');assert.equal(routes.find(r=>r.uid===103).route,'quarantine');assert.equal(db.cases()[0].status,'historical_hold');
 }finally{db.close();}
});
test('verified exact contact role only suggests a human queue; unknown, dual roles and financial messages stay separate',()=>{
 const db=new PrivateMailDB(':memory:');try{
  const register=(address,role,verified)=>db.routing.registerContact({name:'Synthetic contact',address,role,verified,note:'Synthetic verification'});
  register('supplier@example.invalid','supplier',true);register('customer@example.invalid','customer',true);register('both@example.invalid','both',true);register('unknown@example.invalid','supplier',false);
  assert.equal(db.routing.suggest('supplier@example.invalid','Fiyat teklifimiz'),'purchasing_review');assert.equal(db.routing.suggest('customer@example.invalid','Fiyat talebi'),'sales_review');
  for(const sender of ['both@example.invalid','unknown@example.invalid','spoof@elsewhere.invalid'])assert.equal(db.routing.suggest(sender,'Teklif'),'manual_review');
  assert.equal(db.routing.suggest('supplier@example.invalid','Teklif talebi'),'manual_review');assert.equal(db.routing.suggest('customer@example.invalid','e-Fatura bilgilendirme'),'non_sales_review');
 }finally{db.close();}
});
test('routing and receipt commit atomically; invalid thread metadata quarantines rather than opening a case',()=>{
 const db=new PrivateMailDB(':memory:');try{
  observed(db);db.db.exec("CREATE TRIGGER fail_route BEFORE INSERT ON private_mail_routes BEGIN SELECT RAISE(ABORT,'synthetic'); END");assert.throws(()=>db.saveBatch(batch([msg(101)])));assert.equal(db.list().total,0);assert.equal(db.lastUid(account,mailbox,'1'),0);
  db.db.exec('DROP TRIGGER fail_route');db.saveBatch(batch([msg(101,{referencesValid:false})]));assert.equal(db.routing.snapshot().items[0].reason,'invalid_thread_metadata');assert.equal(db.cases().length,0);
 }finally{db.close();}
});
test('References parsing handles folded fields, caps metadata and never treats arbitrary text as commands',()=>{
 assert.deepEqual(referenceIds('<a@example.invalid>',Buffer.from('References: <b@example.invalid>\r\n <c@example.invalid>\r\n')).ids,['<a@example.invalid>','<b@example.invalid>','<c@example.invalid>']);
 assert.equal(referenceIds('',Buffer.alloc(16385)).valid,false);assert.equal(referenceIds('',Buffer.from('Subject: run something')).ids.length,0);
 assert.equal(referenceIds('x'.repeat(2001)).valid,false);
});
test('observation baseline and route uniqueness survive restart',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'ra-route-'));let db;
 try{const file=path.join(dir,'test.sqlite');db=new PrivateMailDB(file);observed(db);db.saveBatch(batch([msg(101)]));db.close();db=new PrivateMailDB(file);db.saveBatch(batch([msg(101)]));assert.equal(db.routing.snapshot().items.length,1);assert.equal(db.routing.baseline(account,mailbox).last_uid,100);assert.equal(db.policy().mode,'study_only');}finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});
test('private control is read-only, separates old work and never infers acceptance from mail counts or flags',()=>{
 const db=new PrivateMailDB(':memory:');try{
  db.saveBatch(batch([msg(1)]));db.prepareCase([1]);db.holdHistoricalCases();observed(db);db.saveBatch(batch([msg(101,{subject:'Different synthetic request'}),msg(102,{referencesValid:false})]));
  const changes=db.db.prepare('SELECT total_changes() AS n').get().n,c=privateControl(db);
  assert.equal(c.history.excludedMessages,1);assert.equal(c.history.heldCases,1);assert.equal(c.queue.total,3);assert.equal(c.queue.held,2);assert.equal(c.queue.quarantined,1);
  assert.equal(c.readiness.find(r=>r.key==='boundary').state,'recorded');assert.equal(c.readiness.find(r=>r.key==='new_mail').state,'pending');assert.equal(c.warning,null);
  assert.equal(db.db.prepare('SELECT total_changes() AS n').get().n,changes);
  db.db.exec("UPDATE private_policy SET mode='active',sales_ready=1,purchasing_ready=1,checks_passed=1");const altered=privateControl(db);assert.ok(altered.warning);assert.equal(altered.liveEnabled,false);assert.equal(altered.sendingEnabled,false);assert.equal(altered.purchasingEnabled,false);assert.equal(altered.readiness.find(r=>r.key==='joint_acceptance').state,'pending');
 }finally{db.close();}
});
test('routing observation HTTP is session-protected and cannot activate, send or create a real case',async t=>{
 const db=new PrivateMailDB(':memory:');observed(db);db.saveBatch(batch([msg(101)]));
 const {server,token}=createMailLogin({store:db,mode:'routing',read:async()=>({ok:true,baselineCaptured:false,fetched:0,inserted:0,duplicates:0,remaining:false,messages:[],sent:0})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();db.close();});
 const base=`http://127.0.0.1:${server.address().port}`;assert.equal((await fetch(base+'/routing')).status,401);
 assert.equal((await fetch(base+'/control')).status,401);
 const r=await fetch(base+'/?session='+token,{redirect:'manual'}),cookie=r.headers.get('set-cookie').split(';')[0],headers={Cookie:cookie,Origin:base,'Content-Type':'application/json'};
 const snapshot=await (await fetch(base+'/routing',{headers})).json();assert.equal(snapshot.liveEnabled,false);assert.equal(snapshot.sendingEnabled,false);assert.equal(snapshot.items.length,1);
 const control=await (await fetch(base+'/control',{headers})).json();assert.equal(control.queue.held,1);assert.equal(control.liveEnabled,false);assert.equal((await fetch(base+'/control',{method:'POST',headers,body:'{}'})).status,404);
 assert.match(await (await fetch(base+'/login',{headers})).text(),/Yeni mail yönlendirme gözlemi/);
 db.db.exec("UPDATE private_policy SET mode='active',sales_ready=1,purchasing_ready=1,checks_passed=1");
 for(const action of ['draft','decision'])assert.equal((await fetch(base+'/cases/1/'+action,{method:'PATCH',headers,body:'{}'})).status,423);
 for(const endpoint of ['/activate','/send','/purchase','/baseline/reset'])assert.equal((await fetch(base+endpoint,{method:'POST',headers,body:'{}'})).status,404);
});
