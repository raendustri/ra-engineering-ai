import {withReadonlyMailbox,mailDate} from './mail-readonly.mjs';
import {referenceIds} from './mail-routing.mjs';

const account='info@raendustri.com',mailboxName='INBOX';
export async function readHeaderBatch(client,start,end){
  const messages=[];
  for await(const m of client.fetch(`${start}:${end}`,{uid:true,envelope:true,size:true,internalDate:true,headers:['references']},{uid:true})){
    const header=mailDate(m.envelope?.date,null),references=referenceIds(m.envelope?.inReplyTo,m.headers);
    messages.push({uid:m.uid,messageId:m.envelope?.messageId,subject:m.envelope?.subject,from:(m.envelope?.from||[]).slice(0,3).map(a=>a.address||'').join(', '),...mailDate(m.envelope?.date,m.internalDate),headerDate:header.date,internalDate:mailDate(null,m.internalDate).date,size:m.size,referenceIds:references.ids,referencesValid:references.valid});
    if(messages.length>200)throw new Error('IMAP_BATCH_LIMIT');
  }
  return messages;
}
export async function syncMailbox(client,mailbox,store){
  const validity=String(mailbox.uidValidity),upper=Number(mailbox.uidNext)-1;
  if(!/^\d+$/.test(validity)||!Number.isSafeInteger(Number(validity))||Number(validity)<1||Number(validity)>4294967295||!Number.isSafeInteger(upper)||upper<0||upper>4294967295)throw new Error('INVALID_IMAP_IDENTITY');
  store.routing.observe({account,mailbox:mailboxName,validity,lastUid:upper,observedAt:new Date().toISOString()});
  let last=store.lastUid(account,mailboxName,validity),inserted=0,duplicates=0,fetched=0,batches=0;
  while(last<upper&&batches<20){
    const start=last+1,end=Math.min(upper,last+200),messages=await readHeaderBatch(client,start,end);
    // Only advance after the full fetch succeeds. A failed/partial batch is replayed.
    const saved=store.saveBatch({account,mailbox:mailboxName,validity,start,end,messages});
    inserted+=saved.inserted;duplicates+=saved.duplicates;fetched+=messages.length;last=end;batches++;
  }
  return {inserted,duplicates,fetched,remaining:last<upper,lastUid:last};
}
export async function importMailbox(password,store,options={}){
  return withReadonlyMailbox(password,async(client,mailbox)=>{
    const snapshot={uidValidity:mailbox.uidValidity,uidNext:mailbox.uidNext,exists:mailbox.exists};
    const imported=await syncMailbox(client,snapshot,store);
    // With the same snapshot, a completed second pass must create no records.
    const repeated=imported.remaining?null:await syncMailbox(client,snapshot,store);
    if(repeated&&repeated.inserted!==0)throw new Error('REPEAT_IMPORT_FAILED');
    return {ok:true,checkedAt:new Date().toISOString(),mode:'private_import',readOnly:true,total:mailbox.exists,...imported,repeatInserted:repeated?.inserted??null,queueTotal:store.list().total,messages:[],sent:0};
  },options);
}
