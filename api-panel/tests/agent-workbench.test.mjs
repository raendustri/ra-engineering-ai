import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {OperationsDB} from '../operations-db.mjs';
import {AgentWorkbench} from '../agent-workbench.mjs';
const time=Date.parse('2026-12-11T09:00:00Z');
const quote=(n,extra={})=>({quantity:10,unitMinor:n===1?10000:9500,freightMinor:n===1?1000:10000,currency:'TRY',validUntil:'2026-12-18T09:00:00Z',leadDays:n===1?5:7,technicalMatch:true,available:true,...extra});
const costs={processingMinor:2000,setupMinor:5000,outboundMinor:1000,markupPct:25,deliveryDays:10};
function fixture(t){const ops=new OperationsDB(':memory:');t.after(()=>ops.close());const clock={value:time};const a=new AgentWorkbench(ops.db,{now:()=>clock.value});const {id}=a.fixture();a.rfqs(id,1);return {a,id,clock,ops};}
const rev=(a,id)=>a.get(id).revision;
function quotes(a,id){a.quote(id,1,quote(1),rev(a,id));a.quote(id,2,quote(2),rev(a,id));}
function reviewed(a,id){quotes(a,id);a.select(id,1,rev(a,id));a.purchaseReview(id,rev(a,id),'Synthetic purchasing check');a.salesDraft(id,costs,rev(a,id));a.salesReview(id,rev(a,id),'Synthetic sales check');}
test('joint sales and purchasing rehearsal compares landed net cost and retains all execution locks',t=>{
 const {a,id}=fixture(t);assert.equal(a.fixture().duplicate,true);assert.equal(a.rfqs(id,1).duplicate,true);quotes(a,id);
 const rows=a.comparison(id);assert.equal(rows[0].supplier_id,1);assert.equal(rows[0].totalMinor,101000);assert.equal(rows[1].totalMinor,105000);
 assert.throws(()=>a.salesDraft(id,costs,rev(a,id)));
 a.select(id,1,rev(a,id));assert.throws(()=>a.salesReview(id,rev(a,id),'Premature'));
 a.purchaseReview(id,rev(a,id),'Synthetic purchase check');a.salesDraft(id,costs,rev(a,id));
 const sale=JSON.parse(a.get(id).sales_json);assert.equal(sale.costMinor,127000);assert.equal(sale.offerMinor,158750);assert.equal(sale.taxIncluded,false);assert.match(sale.draft,/1\.587,50/);
 assert.throws(()=>a.salesReview(id,rev(a,id)-1,'Old screen'),{status:409});a.salesReview(id,rev(a,id),'Synthetic final check');
 const state=a.snapshot();assert.equal(state.cases[0].jointTestComplete,true);for(const key of ['liveEnabled','sendingEnabled','purchasingEnabled'])assert.equal(state[key],false);
 assert.equal(a.db.prepare('SELECT count(*) AS n FROM orders').get().n,0);assert.ok(state.releaseBlockers.length);
});
test('changed quote or specification invalidates both reviews and stale decisions cannot pass',t=>{
 const {a,id}=fixture(t);reviewed(a,id);const old=rev(a,id);a.quote(id,1,quote(1,{unitMinor:11000}),old);
 assert.equal(a.get(id).purchase_review,null);assert.equal(a.get(id).sales_json,null);assert.equal(a.get(id).sales_review,null);assert.equal(a.snapshot().cases[0].jointTestComplete,false);
 assert.throws(()=>a.salesReview(id,old,'Stale'),{status:409});
 a.amendRequest(id,{spec:'POM revised technical drawing revision B',quantity:12},rev(a,id));assert.ok(a.comparison(id).every(q=>!q.eligible));assert.throws(()=>a.select(id,1,rev(a,id)));
 assert.match(a.snapshot().cases[0].rfqs[0].draft,/revision B/);
});
test('expiry, stock, technical mismatch and quantity errors exclude supplier quotes',t=>{
 const {a,id,clock}=fixture(t);a.quote(id,1,quote(1,{quantity:9,technicalMatch:false,available:false,validUntil:'2026-12-10T00:00:00Z'}),rev(a,id));
 assert.equal(a.comparison(id)[0].reasons.length,4);assert.throws(()=>a.select(id,1,rev(a,id)));
 quotes(a,id);a.select(id,1,rev(a,id));a.purchaseReview(id,rev(a,id),'Check');a.salesDraft(id,costs,rev(a,id));clock.value=Date.parse('2026-12-19T00:00:00Z');
 assert.equal(a.snapshot().cases[0].jointTestComplete,false);assert.throws(()=>a.salesReview(id,rev(a,id),'Expired'));
});
test('foreign currency uses an explicit fresh rate and rejects missing or future verification',t=>{
 const {a,id,clock}=fixture(t);assert.throws(()=>a.quote(id,1,quote(1,{currency:'EUR'}),rev(a,id)));
 a.quote(id,1,quote(1,{currency:'EUR',rate:35,rateAt:'2026-12-11T08:00:00Z'}),rev(a,id));assert.equal(a.comparison(id)[0].totalMinor,3535000);assert.equal(a.comparison(id)[0].eligible,true);
 clock.value+=2*86400000;assert.equal(a.comparison(id)[0].eligible,false);
 clock.value=time;a.quote(id,1,quote(1,{currency:'EUR',rate:35,rateAt:'2026-12-12T08:00:00Z'}),rev(a,id));assert.equal(a.comparison(id)[0].eligible,false);
});
test('purchase needs two valid alternatives; sales delivery cannot precede supplier lead time',t=>{
 const {a,id}=fixture(t);a.quote(id,1,quote(1),rev(a,id));a.select(id,1,rev(a,id));assert.throws(()=>a.purchaseReview(id,rev(a,id),'Only one'));
 a.quote(id,2,quote(2),rev(a,id));a.purchaseReview(id,rev(a,id),'Two checked');assert.throws(()=>a.salesDraft(id,{...costs,deliveryDays:2},rev(a,id)));
 assert.throws(()=>a.salesDraft(id,{...costs,processingMinor:-1},rev(a,id)));assert.throws(()=>a.salesDraft(id,{...costs,markupPct:Infinity},rev(a,id)));
});
test('failed audit write rolls back quote and approval invalidation atomically',t=>{
 const {a,id}=fixture(t);reviewed(a,id);const before=a.get(id);a.db.exec("CREATE TRIGGER fail_agent_audit BEFORE INSERT ON agent_test_audit BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
 assert.throws(()=>a.quote(id,1,quote(1,{unitMinor:12000}),before.revision));assert.deepEqual(a.get(id),before);assert.equal(a.comparison(id).find(q=>q.supplier_id===1).unit_minor,10000);
});
test('joint workflow and duplicate fixture protection survive database restart',()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'ra-workbench-')),file=path.join(folder,'test.sqlite');let ops;
 try{ops=new OperationsDB(file);let a=new AgentWorkbench(ops.db,{now:()=>time});const {id}=a.fixture();a.rfqs(id,1);reviewed(a,id);ops.close();ops=new OperationsDB(file);a=new AgentWorkbench(ops.db,{now:()=>time});assert.equal(a.fixture().duplicate,true);assert.equal(a.snapshot().cases[0].jointTestComplete,true);assert.equal(a.snapshot().liveEnabled,false);}finally{ops?.close();rmSync(folder,{recursive:true,force:true});}
});
