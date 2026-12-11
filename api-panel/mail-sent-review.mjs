import {withReadonlyMailbox,mailDate} from './mail-readonly.mjs';
import {readInlineText} from './mail-body-review.mjs';

export function normalizeSubject(value){return String(value||'').replace(/^(?:(?:re|fw|fwd|ynt)\s*:\s*)+/i,'').normalize('NFKD').replace(/\p{M}/gu,'').replace(/ı/g,'i').toLowerCase().replace(/[‐‑–—]/g,'-').replace(/\s+/g,' ').trim();}
export function matchReply(envelope,cases){
  envelope=envelope||{};
  if(!(envelope.from||[]).some(a=>a.address?.toLowerCase()==='info@raendustri.com'))return [];
  const recipients=(envelope?.to||[]).map(a=>(a.address||'').toLowerCase());
  return cases.flatMap(c=>{
    if(envelope.inReplyTo&&c.messages.some(m=>m.message_id===envelope.inReplyTo))return [{caseId:c.id,kind:'in_reply_to'}];
    if(recipients.includes(c.recipient.toLowerCase())&&normalizeSubject(envelope.subject)===normalizeSubject(c.title))return [{caseId:c.id,kind:'subject_recipient'}];
    return [];
  });
}
export function sentFolder(folders){
  const marked=folders.filter(f=>f.specialUse==='\\Sent');
  if(marked.length===1)return marked[0].path;
  if(marked.length>1)throw new Error('SENT_FOLDER_AMBIGUOUS');
  const named=folders.filter(f=>/^(sent|sent items|sent messages|gönderilmiş öğeler|giden kutusu)$/i.test(f.name||''));
  if(named.length!==1)throw new Error('SENT_FOLDER_NOT_UNIQUE');return named[0].path;
}
export async function reviewSent(password,store,options={}){
  return withReadonlyMailbox(password,async client=>{
    const folder=sentFolder(await client.list()),mailbox=await client.mailboxOpen(folder,{readOnly:true});
    if(!mailbox.readOnly)throw new Error('READ_ONLY_REQUIRED');
    const cases=store.cases().filter(c=>c.outcome!=='non_sales').map(c=>({...c,messages:store.db.prepare('SELECT m.message_id,m.mail_date FROM private_case_messages cm JOIN private_messages m ON m.id=cm.message_id WHERE cm.case_id=?').all(c.id)}));
    const dates=cases.flatMap(c=>c.messages.map(m=>Date.parse(m.mail_date))).filter(Number.isFinite);
    if(!dates.length)return {ok:true,readOnly:true,fetched:0,matched:0,remaining:false,sent:0,messages:[]};
    const since=new Date(Math.min(...dates)-7*86400000);
    const all=await client.search({since},{uid:true});
    if(!Array.isArray(all))throw new Error('SENT_SEARCH_FAILED');
    if(all.some(uid=>!Number.isSafeInteger(uid)||uid<1||uid>4294967295))throw new Error('INVALID_SENT_UID');
    const uids=all.sort((a,b)=>a-b).slice(-500),matches=[];
    for(let start=0;start<uids.length;start+=100){
      for await(const message of client.fetch(uids.slice(start,start+100).join(','),{uid:true,envelope:true,internalDate:true},{uid:true})){
        const links=matchReply(message.envelope,cases);if(links.length)matches.push({message,links});
      }
    }
    const validity=String(mailbox.uidValidity);
    const pending=matches.sort((a,b)=>b.message.uid-a.message.uid).filter(({message})=>!store.db.prepare('SELECT id FROM private_sent WHERE mailbox=? AND uid_validity=? AND uid=? AND complete=1').get(folder,validity,message.uid));
    let fetched=0,incomplete=0;
    for(const {message,links} of pending.slice(0,20)){
      const full=await client.fetchOne(message.uid,{uid:true,envelope:true,bodyStructure:true},{uid:true});
      if(!full||full.uid!==message.uid||full.envelope?.messageId!==message.envelope?.messageId){incomplete++;continue;}
      const body=await readInlineText(client,message.uid,full.bodyStructure);
      store.saveSent({mailbox:folder,validity,uid:message.uid,messageId:full.envelope?.messageId||'',subject:full.envelope?.subject||'',recipients:(full.envelope?.to||[]).map(a=>a.address||'').join(', '),date:mailDate(full.envelope?.date,message.internalDate).date,...body,links});
      fetched++;if(!body.complete)incomplete++;
    }
    return {ok:true,checkedAt:new Date().toISOString(),mode:'sent_review',readOnly:true,matched:matches.length,fetched,incomplete,remaining:all.length>500||pending.length>20,sent:0,messages:[]};
  },{...options,initialMailbox:null});
}
