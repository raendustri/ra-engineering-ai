import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {PrivateMailDB,classifyHeader} from '../private-mail-db.mjs';
import {syncMailbox} from '../mail-import.mjs';
import {createMailLogin} from '../mail-login-local.mjs';

const m=(uid,messageId=`<${uid}@example.invalid>`)=>({uid,messageId,subject:'Fiyat teklifi talebi',from:'buyer@example.invalid',headerDate:'2026-01-01T00:00:00.000Z',date:'2026-01-01T00:00:00.000Z',dateSource:'header',size:100});
const batch=(messages,validity='1')=>({account:'info@raendustri.com',mailbox:'INBOX',validity,start:1,end:500,messages});
test('header triage handles Turkish/ASCII uppercase and safely updates pending classifications',()=>{
  for(const subject of ['FİYAT TALEBİ','TEKLIF TALEBI','Teklif talebi','FIYAT'])assert.equal(classifyHeader(subject),'rfq_candidate');
  const db=new PrivateMailDB(':memory:');try{
    db.saveBatch(batch([m(1)]));db.db.exec("UPDATE private_messages SET classification='needs_review'");
    assert.equal(db.reclassifyPending(),1);assert.equal(db.reclassifyPending(),0);assert.equal(db.list().total,1);
  }finally{db.close();}
});
test('private queue survives restart, deduplicates receipts and Message-ID across UIDVALIDITY resets',()=>{
  const folder=mkdtempSync(path.join(tmpdir(),'ra-private-'));let db;
  try{
    const file=path.join(folder,'mail.sqlite');db=new PrivateMailDB(file);
    assert.equal(db.saveBatch(batch([m(1)])).inserted,1);db.close();db=new PrivateMailDB(file);
    assert.equal(db.saveBatch(batch([m(1)])).duplicates,1);
    assert.equal(db.saveBatch(batch([m(5,'<1@example.invalid>')],'2')).inserted,0);
    assert.equal(db.list().total,1);assert.equal(db.lastUid('info@raendustri.com','INBOX','2'),500);
    assert.equal(db.db.prepare('SELECT count(*) AS n FROM private_audit').get().n,1);
    assert.equal(db.list().items[0].classification,'rfq_candidate');assert.equal(db.list().items[0].status,'pending_review');
  }finally{db?.close();rmSync(folder,{recursive:true,force:true});}
});
test('missing Message-ID and reused ID with different metadata do not merge distinct messages',()=>{
  const db=new PrivateMailDB(':memory:');try{
    db.saveBatch(batch([m(1,''),m(2,''),m(3),{...m(4,'<3@example.invalid>'),subject:'Başka talep'}]));
    assert.equal(db.list().total,4);assert.equal(db.saveBatch(batch([m(1,''),m(2,'')])).inserted,0);
  }finally{db.close();}
});
test('a failed DB transaction never advances its checkpoint or leaves partial records',()=>{
  const db=new PrivateMailDB(':memory:');try{
    db.db.exec("CREATE TRIGGER fail_private_audit BEFORE INSERT ON private_audit BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
    assert.throws(()=>db.saveBatch(batch([m(1)])));assert.equal(db.list().total,0);assert.equal(db.lastUid('info@raendustri.com','INBOX','1'),0);
    db.db.exec('DROP TRIGGER fail_private_audit');assert.equal(db.saveBatch(batch([m(1)])).inserted,1);
  }finally{db.close();}
});
test('UID import uses bounded ranges, resumes failed fetches, and repeats without fetch or insertion',async()=>{
  const db=new PrivateMailDB(':memory:');let fail=true,calls=[];
  const client={async *fetch(range,query,options){calls.push(range);assert.deepEqual(options,{uid:true});assert.deepEqual(query,{uid:true,envelope:true,size:true,internalDate:true,headers:['references']});const uid=Number(range.split(':')[0]);yield {uid,size:100,envelope:{messageId:`<${uid}@example.invalid>`,subject:'Synthetic',from:[]}};if(uid===201&&fail)throw new Error('Network interrupted');}};
  try{
    const mailbox={uidValidity:10n,uidNext:451,exists:3};
    await assert.rejects(syncMailbox(client,mailbox,db));assert.equal(db.lastUid('info@raendustri.com','INBOX','10'),200);assert.equal(db.list().total,1);
    fail=false;const result=await syncMailbox(client,mailbox,db);assert.equal(result.inserted,2);assert.equal(db.list().total,3);
    const before=calls.length;assert.equal((await syncMailbox(client,mailbox,db)).inserted,0);assert.equal(calls.length,before);
    assert.equal(calls.at(-1),'401:450');
  }finally{db.close();}
});
test('UID gaps advance safely and empty inbox never generates a reversed UID range',async()=>{
  const db=new PrivateMailDB(':memory:');let calls=0;
  const client={async *fetch(){calls++;}};
  try{
    assert.equal((await syncMailbox(client,{uidValidity:1n,uidNext:1,exists:0},db)).inserted,0);assert.equal(calls,0);
    await syncMailbox(client,{uidValidity:1n,uidNext:101,exists:0},db);assert.equal(db.lastUid('info@raendustri.com','INBOX','1'),100);
    await syncMailbox(client,{uidValidity:1n,uidNext:101,exists:0},db);assert.equal(calls,1);
  }finally{db.close();}
});
test('private HTTP queue requires local session and never exposes raw database files',async t=>{
  const db=new PrivateMailDB(':memory:');db.saveBatch(batch([m(1)]));
  const {server,token}=createMailLogin({store:db});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();db.close();});
  const base=`http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base+'/queue')).status,401);
  const r=await fetch(base+'/?session='+token,{redirect:'manual'}),cookie=r.headers.get('set-cookie').split(';')[0];
  const headers={Cookie:cookie};assert.equal((await (await fetch(base+'/queue',{headers})).json()).total,1);
  assert.equal((await fetch(base+'/queue?before=NaN',{headers})).status,400);
  assert.equal((await fetch(base+'/mail.sqlite',{headers})).status,404);
  assert.equal((await fetch(base+'/login',{headers})).status,200);
});
