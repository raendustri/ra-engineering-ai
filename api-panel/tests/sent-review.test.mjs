import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {PrivateMailDB} from '../private-mail-db.mjs';
import {createMailLogin} from '../mail-login-local.mjs';
import {matchReply,normalizeSubject,sentFolder,reviewSent} from '../mail-sent-review.mjs';

function fixture(){const db=new PrivateMailDB(':memory:');db.saveBatch({account:'info@raendustri.com',mailbox:'INBOX',validity:'1',start:1,end:1,messages:[{uid:1,messageId:'<incoming@example.invalid>',subject:'RE: Synthetic RFQ',from:'buyer@example.invalid',date:'2026-12-01T00:00:00Z',size:1}]});db.prepareCase([1]);return db;}
const envelope={messageId:'<sent@example.invalid>',inReplyTo:'<incoming@example.invalid>',subject:'Re: Synthetic RFQ',from:[{address:'info@raendustri.com'}],to:[{address:'buyer@example.invalid'}],date:new Date('2026-12-02T00:00:00Z')};
test('sent folder resolution and matching never guess ambiguous folders or unrelated conversations',()=>{
 assert.equal(sentFolder([{path:'INBOX.Sent',specialUse:'\\Sent'}]),'INBOX.Sent');assert.throws(()=>sentFolder([{name:'Sent',path:'a'},{name:'Sent',path:'b'}]));
 const cases=[{id:1,title:'Synthetic RFQ',recipient:'buyer@example.invalid',messages:[{message_id:'<incoming@example.invalid>'}]}];
 assert.equal(matchReply(envelope,cases)[0].kind,'in_reply_to');assert.equal(matchReply({...envelope,inReplyTo:null},cases)[0].kind,'subject_recipient');
 assert.deepEqual(matchReply({...envelope,inReplyTo:null,subject:'Unrelated'},cases),[]);assert.deepEqual(matchReply({...envelope,from:[{address:'other@example.invalid'}]},cases),[]);
 assert.equal(normalizeSubject('Re: YNT: TEKLİF — 1'),'teklif - 1');
});
test('historical hold prevents approvals even when a target date arrives or readiness flags later change',()=>{
 const db=fixture();try{
  assert.equal(db.policy().mode,'study_only');assert.equal(db.holdHistoricalCases(),1);assert.equal(db.holdHistoricalCases(),0);
  db.assessCase(1,{outcome:'confirmed_rfq',summary:'Analysis only'});assert.equal(db.cases()[0].status,'historical_hold');
  assert.throws(()=>db.decideDraft(1,{status:'approved',note:'Test',revision:1}),/OPERATIONS_PAUSED/);
  db.db.exec("UPDATE private_policy SET mode='active',sales_ready=1,purchasing_ready=1,checks_passed=1 WHERE id=1");
  assert.throws(()=>db.decideDraft(1,{status:'approved',note:'Test',revision:db.cases()[0].revision}),/STALE_DRAFT/);
  assert.throws(()=>db.saveDraft(1,{subject:'Test',body:'Test',note:'Test',revision:db.cases()[0].revision}),/STALE_DRAFT/);
  assert.equal(db.list().items[0].status,'historical_archive');assert.equal(db.prepareCase([1]),1);
  db.saveBatch({account:'info@raendustri.com',mailbox:'INBOX',validity:'1',start:2,end:2,messages:[{uid:2,subject:'Old ungrouped',from:'buyer@example.invalid',size:1}]});db.holdHistoricalCases();
  assert.throws(()=>db.prepareCase([2]),/HISTORICAL_MAIL_LOCKED/);assert.equal(db.cases().length,1);
 }finally{db.close();}
});
test('sent inspection opens only read-only, stores matched replies once and leaves historical state held',async()=>{
 const db=fixture();db.holdHistoricalCases();let downloads=0;
 class Fake extends EventEmitter{
  async connect(){}async list(){return [{path:'Sent',specialUse:'\\Sent'}];}
  async mailboxOpen(folder,options){assert.equal(folder,'Sent');assert.deepEqual(options,{readOnly:true});return {readOnly:true,uidValidity:2n};}
  async search(query,options){assert.ok(query.since instanceof Date);assert.deepEqual(options,{uid:true});return [2,3];}
  async *fetch(range,query,options){assert.equal(range,'2,3');assert.equal(options.uid,true);yield {uid:2,envelope};yield {uid:3,envelope:{...envelope,inReplyTo:null,subject:'Unrelated'}};}
  async fetchOne(uid){assert.equal(uid,2);return {uid:2,envelope,bodyStructure:{type:'text/plain',part:'1'}};}
  async download(uid,part,options){assert.equal(uid,2);assert.equal(part,'1');assert.equal(options.uid,true);downloads++;return {content:Readable.from(['Synthetic previously sent answer'])};}close(){}
 }
 try{
  const first=await reviewSent('synthetic',db,{Client:Fake});assert.equal(first.fetched,1);assert.equal(first.sent,0);
  const second=await reviewSent('synthetic',db,{Client:Fake});assert.equal(second.fetched,0);assert.equal(downloads,1);
  assert.equal(db.sentHistory()[0].sent[0].text,'Synthetic previously sent answer');assert.equal(db.cases()[0].status,'historical_hold');
 }finally{db.close();}
});
test('paused HTTP case mutations are rejected and sent-history still requires authentication',async t=>{
 const db=fixture();db.holdHistoricalCases();const {server,token}=createMailLogin({store:db,mode:'sent'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();db.close();});
 const base=`http://127.0.0.1:${server.address().port}`;assert.equal((await fetch(base+'/history')).status,401);
 const session=await fetch(base+'/?session='+token,{redirect:'manual'}),cookie=session.headers.get('set-cookie').split(';')[0];
 const response=await fetch(base+'/cases/1/decision',{method:'PATCH',headers:{Cookie:cookie,Origin:base,'Content-Type':'application/json'},body:'{"status":"approved","note":"test","revision":1}'});assert.equal(response.status,423);
 assert.equal((await fetch(base+'/login',{headers:{Cookie:cookie}})).status,200);
});
