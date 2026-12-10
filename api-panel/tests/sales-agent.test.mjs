import test from 'node:test';
import assert from 'node:assert/strict';
import {OperationsDB} from '../operations-db.mjs';
import {SalesAgent} from '../sales-agent.mjs';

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
    assert.throws(()=>sales.review(1,{status:'approved',note:''}),{status:400});
    assert.throws(()=>sales.review(1,{status:'sent',note:'test'}),{status:400});
    assert.throws(()=>sales.review(99,{status:'approved',note:'test'}),{status:404});
    assert.equal(sales.review(1,{status:'approved',note:'Sentetik kontrol tamam'}).sent,false);
    assert.throws(()=>sales.review(1,{status:'rejected',note:'test'}),{status:409});
    sales.review(2,{status:'rejected',note:'Teknik inceleme gerekli'});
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
