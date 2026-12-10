import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {probeTLS} from '../mail-tls-check.mjs';
function fake(event,authorized=true){let destroyed=false;return {connect:options=>{
  assert.equal(options.rejectUnauthorized,true);assert.equal(options.servername,'raendustri.com');assert.equal(options.minVersion,'TLSv1.2');
  const s=new EventEmitter();s.authorized=authorized;s.getProtocol=()=> 'TLSv1.3';s.destroy=()=>{destroyed=true;};
  queueMicrotask(()=>s.emit(event,{code:'CERT_HAS_EXPIRED'}));return s;
},destroyed:()=>destroyed};}
test('TLS probe validates certificates and closes without authentication',async()=>{
  const f=fake('secureConnect');assert.equal((await probeTLS(993,f)).ok,true);assert.equal(f.destroyed(),true);
  assert.equal((await probeTLS(465,fake('secureConnect',false))).ok,false);
  assert.equal((await probeTLS(465,fake('error'))).error,'CERT_HAS_EXPIRED');
  assert.equal((await probeTLS(993,fake('close'))).error,'CONNECTION_CLOSED');
  assert.throws(()=>probeTLS(25));
});
test('TLS probe terminates stalled connections',async()=>{
  const f=fake('idle');assert.equal((await probeTLS(993,{...f,timeoutMs:5})).error,'TIMEOUT');assert.equal(f.destroyed(),true);
});
