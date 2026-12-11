import {withReadonlyMailbox} from './mail-readonly.mjs';
import {readHeaderBatch} from './mail-import.mjs';
const account='info@raendustri.com',mailboxName='INBOX';
export async function syncNewMailObservation(client,mailbox,store,{now=()=>new Date().toISOString()}={}){
  const validity=String(mailbox.uidValidity),upper=Number(mailbox.uidNext)-1;
  if(!/^\d+$/.test(validity)||Number(validity)<1||Number(validity)>4294967295||!Number.isSafeInteger(upper)||upper<0||upper>4294967295)throw new Error('INVALID_IMAP_IDENTITY');
  const baseline=store.routing.baseline(account,mailboxName);
  if(!baseline){store.routing.observe({account,mailbox:mailboxName,validity,lastUid:upper,observedAt:now()});return {baselineCaptured:true,fetched:0,inserted:0,duplicates:0,remaining:false,blocked:false};}
  if(baseline.uid_validity!==validity)return {baselineCaptured:false,fetched:0,inserted:0,duplicates:0,remaining:false,blocked:true,reason:'uid_validity_changed'};
  let last=Math.max(baseline.last_uid,store.lastUid(account,mailboxName,validity)),inserted=0,duplicates=0,fetched=0,batches=0;
  while(last<upper&&batches<20){
    const start=last+1,end=Math.min(upper,last+200),messages=await readHeaderBatch(client,start,end);
    const saved=store.saveBatch({account,mailbox:mailboxName,validity,start,end,messages});
    inserted+=saved.inserted;duplicates+=saved.duplicates;fetched+=messages.length;last=end;batches++;
  }
  return {baselineCaptured:false,fetched,inserted,duplicates,remaining:last<upper,blocked:false};
}
export async function observeNewMail(password,store,options={}){
  return withReadonlyMailbox(password,async(client,mailbox)=>{
    const result=await syncNewMailObservation(client,{uidValidity:mailbox.uidValidity,uidNext:mailbox.uidNext},store);
    return {ok:true,mode:'routing_observation',checkedAt:new Date().toISOString(),readOnly:true,...result,messages:[],sent:0};
  },options);
}
