import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {PrivateMailDB} from '../private-mail-db.mjs';
import {bodyParts,htmlText,readSelectedBodies} from '../mail-body-review.mjs';
function fixture(){const db=new PrivateMailDB(':memory:');/* Synthetic test fixture only */ db.db.exec("UPDATE private_policy SET mode='active',sales_ready=1,purchasing_ready=1,checks_passed=1 WHERE id=1");db.saveBatch({account:'info@raendustri.com',mailbox:'INBOX',validity:'1',start:1,end:2,messages:[1,2].map(uid=>({uid,messageId:`<${uid}@example.invalid>`,subject:'Synthetic RFQ',from:'buyer@example.invalid',size:1}))});for(const id of [1,2])db.setReview(id,'sales_candidate','Synthetic header review');db.prepareCase([1,2]);return db;}
test('private cases group once and block drafts before complete body review and stale approvals',()=>{
 const db=fixture();try{
  assert.equal(db.prepareCase([1,2]),1);assert.equal(db.cases().length,1);
  const draft={subject:'Re: Synthetic RFQ',body:'Synthetic reply without price promise',note:'Reviewed synthetic content',revision:1};
  assert.throws(()=>db.saveDraft(1,draft),/CONTENT_REVIEW_REQUIRED/);
  for(const id of [1,2])db.saveBody(id,{text:'Synthetic request',complete:true,attachments:[]});
  assert.equal(db.saveDraft(1,draft).sent,false);assert.throws(()=>db.decideDraft(1,{revision:1,status:'approved',note:'Test'}),/STALE_DRAFT/);
  assert.equal(db.decideDraft(1,{revision:2,status:'approved',note:'Synthetic approval'}).sent,false);
  assert.throws(()=>db.decideDraft(1,{revision:2,status:'rejected',note:'Test'}),/STALE_DRAFT/);
  db.saveBody(1,{text:'Changed request',complete:true,attachments:[]});assert.equal(db.cases()[0].status,'awaiting_content');assert.equal(db.cases()[0].revision,3);
 }finally{db.close();}
});
test('body selection skips text attachments, nested messages and executable HTML content',()=>{
 const result=bodyParts({type:'multipart/mixed',childNodes:[{type:'text/plain',disposition:'attachment',part:'1',dispositionParameters:{filename:'secret.txt'}},{type:'message/rfc822',childNodes:[{type:'text/plain',part:'2.1'}]},{type:'text/html',part:'3'},{type:'text/plain',part:'4'}]});
 assert.equal(result.part.part,'4');assert.equal(result.attachments.length,2);assert.equal(htmlText('<script>bad()</script><p>Talep &amp; fiyat &#304;</p>'),'Talep & fiyat İ');
});
test('content assessment distinguishes lost, accepted and non-sales and invalidates stale drafts',()=>{
 const db=fixture();try{
  db.assessCase(1,{outcome:'lost',summary:'Synthetic latest reply closes request'});assert.equal(db.cases()[0].outcome,'lost');assert.equal(db.cases()[0].revision,2);
  db.assessCase(1,{outcome:'lost',summary:'Synthetic latest reply closes request'});assert.equal(db.cases()[0].revision,2);
  for(const id of [1,2])db.saveBody(id,{text:'Synthetic body',complete:true,attachments:[]});
  db.saveDraft(1,{subject:'Re: Synthetic',body:'Thank you for the update.',note:'Optional closure reply',revision:2});
  db.assessCase(1,{outcome:'accepted',summary:'Synthetic updated evidence'});assert.equal(db.cases()[0].status,'awaiting_content');assert.equal(db.cases()[0].revision,4);
  assert.throws(()=>db.decideDraft(1,{status:'approved',note:'Old view',revision:3}),/STALE_DRAFT/);
  db.assessCase(1,{outcome:'non_sales',summary:'Synthetic invoice, no reply needed'});assert.equal(db.cases()[0].status,'not_applicable');
  assert.throws(()=>db.saveDraft(1,{subject:'Test',body:'Test',note:'Test',revision:5}),/STALE_DRAFT/);
 }finally{db.close();}
});
test('selected body read validates UID identity, downloads inline text only, and persists privately',async()=>{
 const db=fixture();class Fake extends EventEmitter{
  async connect(){} async mailboxOpen(){return {readOnly:true,uidValidity:1n};}
  async fetchOne(uid,q,o){assert.deepEqual(o,{uid:true});return {uid,envelope:{messageId:`<${uid}@example.invalid>`},bodyStructure:{type:'text/plain',part:'1'}};}
  async download(uid,part,options){assert.equal(part,'1');assert.equal(options.uid,true);assert.equal(options.maxBytes,65537);return {content:Readable.from(['Synthetic request'])};}close(){}
 }
 try{const result=await readSelectedBodies('synthetic',db,{Client:Fake});assert.equal(result.fetched,2);assert.equal(result.missing,0);assert.equal(result.sent,0);assert.equal(db.cases()[0].messages[0].text,'Synthetic request');assert.equal((await readSelectedBodies('synthetic',db,{Client:Fake})).fetched,0);}finally{db.close();}
});
test('mismatched message identity never downloads content and oversized content blocks draft readiness',async()=>{
 const db=fixture();let downloads=0;
 class Mismatch extends EventEmitter{async connect(){}async mailboxOpen(){return {readOnly:true,uidValidity:1n};}async fetchOne(uid){return {uid,envelope:{messageId:'<different@example.invalid>'}};}async download(){downloads++;}close(){}}
 class Oversize extends Mismatch{async fetchOne(uid){return {uid,envelope:{messageId:`<${uid}@example.invalid>`},bodyStructure:{type:'text/plain',part:'1'}};}async download(){downloads++;return {content:Readable.from([Buffer.alloc(65537,65)])};}}
 try{assert.equal((await readSelectedBodies('synthetic',db,{Client:Mismatch})).missing,2);assert.equal(downloads,0);const result=await readSelectedBodies('synthetic',db,{Client:Oversize});assert.equal(result.incomplete,2);assert.equal(result.missing,2);assert.throws(()=>db.saveDraft(1,{subject:'Re: Test',body:'Test',note:'Test',revision:1}),/CONTENT_REVIEW_REQUIRED/);}finally{db.close();}
});
