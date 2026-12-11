import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {PrivateMailDB} from '../private-mail-db.mjs';
import {createVerifiedSnapshot} from '../sqlite-snapshot.mjs';
import {evaluateMailBoundary} from '../mail-intake-boundary.mjs';

test('consistent WAL backup opens and restores separately without changing historical locks or source',async()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'ra-recovery-')),file=path.join(folder,'source.sqlite');let source,restored;
 try{
  source=new PrivateMailDB(file);source.saveBatch({account:'info@raendustri.com',mailbox:'INBOX',validity:'1',start:1,end:1,messages:[{uid:1,subject:'Synthetic',from:'customer@example.invalid',size:1}]});source.prepareCase([1]);source.holdHistoricalCases();
  const before=source.policy(),snapshot=await createVerifiedSnapshot(source.db,path.join(folder,'backups'));
  assert.equal(snapshot.restoreVerified,true);assert.equal(snapshot.replacesLiveDatabase,false);assert.notEqual(snapshot.file,file);assert.ok(existsSync(path.join(snapshot.folder,'manifest.json')));
  restored=new DatabaseSync(snapshot.file,{readOnly:true});assert.equal(restored.prepare('SELECT status FROM private_cases').get().status,'historical_hold');assert.equal(restored.prepare('SELECT mode FROM private_policy').get().mode,'study_only');assert.deepEqual(source.policy(),before);assert.equal(source.list().total,1);
 }finally{restored?.close();source?.close();rmSync(folder,{recursive:true,force:true});}
});
const boundary={account:'info@raendustri.com',mailbox:'INBOX',uidValidity:'1',lastHistoricalUid:100,activatedAt:'2026-12-11T09:00:00Z'};
const active={mode:'active',sales_ready:1,purchasing_ready:1,checks_passed:1};
const message={account:boundary.account,mailbox:'INBOX',uidValidity:'1',uid:101,internalDate:'2026-12-11T10:00:00Z',headerDate:'2099-01-01'};
test('date arrival never activates agents; old UIDs and old server arrivals remain historical',()=>{
 assert.equal(evaluateMailBoundary(message,null,active).route,'hold');
 assert.equal(evaluateMailBoundary(message,boundary,{...active,mode:'study_only'}).route,'hold');
 assert.equal(evaluateMailBoundary({...message,uid:100},boundary,active).route,'historical_archive');
 assert.equal(evaluateMailBoundary({...message,internalDate:'2026-12-10T12:00:00Z'},boundary,active).route,'historical_archive');
 assert.equal(evaluateMailBoundary(message,boundary,active).route,'new_review_only');
});
test('mail boundary quarantines UID resets, different folders and missing INTERNALDATE',()=>{
 for(const patch of [{uidValidity:'2'},{mailbox:'Sent'},{uid:-1},{internalDate:null}])assert.equal(evaluateMailBoundary({...message,...patch},boundary,active).route,'quarantine');
 for(const field of ['sales_ready','purchasing_ready','checks_passed'])assert.equal(evaluateMailBoundary(message,boundary,{...active,[field]:0}).route,'hold');
});
