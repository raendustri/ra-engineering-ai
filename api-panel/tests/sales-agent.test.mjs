import test from 'node:test';
import assert from 'node:assert/strict';
import {OperationsDB} from '../operations-db.mjs';
import {SalesAgent} from '../sales-agent.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

test('synthetic intake classifies, preserves metadata and deduplicates across instances',()=>{
  const ops=new OperationsDB(':memory:');try{
    const sales=new SalesAgent(ops.db);
    sales.ingestFixture('rfq');sales.ingestFixture('other');sales.ingestFixture('review');
    assert.equal(new SalesAgent(ops.db).ingestFixture('rfq').duplicate,true);
    const q=sales.list();assert.equal(q.messages.length,3);assert.equal(q.approvals.length,2);assert.equal(q.audit.length,5);
    assert.equal(q.messages.find(m=>m.classification==='rfq').attachments[0].name,'parca.step');
    assert.equal(q.sendingEnabled,false);
    assert.throws(()=>sales.ingestFixture('__proto__'),{status:400});
    assert.throws(()=>sales.ingestFixture({body:'private data'}),{status:400});
  }finally{ops.close();}
});
test('review is one-time, requires a note, audits and never sends',()=>{
  const ops=new OperationsDB(':memory:');try{
    const sales=new SalesAgent(ops.db);sales.ingestFixture('rfq');sales.ingestFixture('review');
    assert.throws(()=>sales.review(1,{revision:1,status:'approved',note:''}),{status:400});
    assert.throws(()=>sales.review(1,{status:'sent',note:'test'}),{status:400});
    assert.throws(()=>sales.review(99,{revision:1,status:'approved',note:'test'}),{status:404});
    assert.equal(sales.review(1,{revision:1,status:'approved',note:'Sentetik kontrol tamam'}).sent,false);
    assert.throws(()=>sales.review(1,{revision:1,status:'rejected',note:'test'}),{status:409});
    sales.review(2,{revision:1,status:'rejected',note:'Teknik inceleme gerekli'});
    assert.equal(sales.list().audit.length,6);
  }finally{ops.close();}
});
test('intake rolls back the message if audit fails',()=>{
  const ops=new OperationsDB(':memory:');try{
    const sales=new SalesAgent(ops.db);
    ops.db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON sales_audit BEGIN SELECT RAISE(ABORT,'test failure'); END");
    assert.throws(()=>sales.ingestFixture('rfq'));
    assert.equal(sales.list().messages.length,0);
    ops.db.exec('DROP TRIGGER fail_audit');assert.equal(sales.ingestFixture('rfq').duplicate,false);
  }finally{ops.close();}
});
test('draft edits require current revision; stale approval and edits after review are blocked',()=>{
  const ops=new OperationsDB(':memory:');try{
    const sales=new SalesAgent(ops.db);sales.ingestFixture('rfq');
    const edit={subject:'Sentetik konu',body:'Sentetik güncel yanıt',revision:1};
    assert.throws(()=>sales.edit(1,{...edit,body:' '}),{status:400});
    assert.equal(sales.edit(1,edit).revision,2);
    assert.throws(()=>sales.edit(1,edit),{status:409});
    assert.throws(()=>sales.review(1,{status:'approved',note:'Eski ekran',revision:1}),{status:409});
    assert.throws(()=>sales.review(1,{status:'approved',note:'Sürüm yok'}),{status:409});
    assert.equal(sales.review(1,{status:'approved',note:'Güncel metin kontrol edildi',revision:2}).sent,false);
    assert.throws(()=>sales.edit(1,{...edit,revision:2}),{status:409});
    assert.equal(sales.list().approvals[0].draft_body,edit.body);
    assert.equal(sales.list().audit.filter(a=>a.action==='draft_edited').length,1);
  }finally{ops.close();}
});
test('V1 database migration and deduplication survive restart',()=>{
  const folder=mkdtempSync(path.join(tmpdir(),'ra-sales-'));
  let ops;
  try{
    const file=path.join(folder,'test.sqlite');ops=new OperationsDB(file);
    const sales=new SalesAgent(ops.db);sales.ingestFixture('rfq');
    ops.db.exec('ALTER TABLE sales_approvals DROP COLUMN revision');ops.close();ops=undefined;
    ops=new OperationsDB(file);const reopened=new SalesAgent(ops.db);
    assert.equal(reopened.list().approvals[0].revision,1);
    assert.equal(reopened.ingestFixture('rfq').duplicate,true);
    assert.equal(reopened.list().audit.length,2);
    assert.equal(reopened.edit(1,{revision:1,subject:'Migration test',body:'Synthetic text'}).revision,2);
  }finally{ops?.close();rmSync(folder,{recursive:true,force:true});}
});
