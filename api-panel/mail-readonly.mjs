import {ImapFlow} from 'imapflow';

export function mailDate(headerDate,internalDate){
  for(const [value,source] of [[headerDate,'header'],[internalDate,'server']]){
    if(!(value instanceof Date)&&typeof value!=='string')continue;
    const date=value instanceof Date?value:new Date(value);
    if(!Number.isNaN(date.getTime()))return {date:date.toISOString(),dateSource:source};
  }
  return {date:null,dateSource:null};
}

// This pilot retrieves envelopes only. No body, attachment, flag writes or SMTP.
export async function withReadonlyMailbox(password,action,{Client=ImapFlow,initialMailbox='INBOX'}={}){
  if(typeof password!=='string'||!password||password.length>1024)throw new Error('INVALID_PASSWORD');
  const auth={user:'info@raendustri.com',pass:password};
  const client=new Client({host:'raendustri.com',port:993,secure:true,auth,
    tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},logger:false,emitLogs:false,logRaw:false,
    disableAutoIdle:true,connectionTimeout:12000,greetingTimeout:12000,socketTimeout:15000});
  client.on('error',()=>{});
  let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;client.close();},45000);
  try{
    await client.connect();
    const mailbox=initialMailbox===null?null:await client.mailboxOpen(initialMailbox,{readOnly:true});
    if(mailbox&&!mailbox.readOnly)throw new Error('READ_ONLY_REQUIRED');
    const result=await action(client,mailbox);
    if(timedOut)throw new Error('IMAP_TIMEOUT');
    return result;
  }finally{
    clearTimeout(timer);auth.pass='';password='';
    // No mailboxClose(): IMAP CLOSE may expunge deleted messages.
    client.close();
  }
}

export async function readMailbox(password,options={}){
  return withReadonlyMailbox(password,async(client,mailbox)=>{
    const messages=[];
    const count=mailbox.exists;
    if(count>0){
      for await(const m of client.fetch(`${Math.max(1,count-2)}:${count}`,{uid:true,envelope:true,size:true,internalDate:true})){
        const clean=value=>typeof value==='string'?value.slice(0,500):'';
        messages.push({uid:m.uid,subject:clean(m.envelope?.subject),from:(m.envelope?.from||[]).slice(0,3).map(a=>clean(a.address)).join(', '),...mailDate(m.envelope?.date,m.internalDate),size:m.size});
      }
    }
    return {ok:true,checkedAt:new Date().toISOString(),readOnly:true,total:count,fetched:messages.length,uidValidity:String(mailbox.uidValidity),messages,sent:0};
  },options);
}
