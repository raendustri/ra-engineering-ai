import {withReadonlyMailbox} from './mail-readonly.mjs';

export function bodyParts(root){
  const texts=[],attachments=[];
  function visit(node,blocked=false){
    if(!node)return;
    const name=node.dispositionParameters?.filename||node.parameters?.name||'';
    const attachment=blocked||node.disposition==='attachment'||!!name||node.type==='message/rfc822';
    if(attachment){attachments.push({name:String(name).slice(0,300),type:node.type||'',size:node.size||0});return;}
    if(['text/plain','text/html'].includes(node.type))texts.push(node);
    for(const child of node.childNodes||[])visit(child);
  }
  visit(root);return {part:texts.find(n=>n.type==='text/plain')||texts.find(n=>n.type==='text/html'),attachments};
}
export function htmlText(html){
  return html.replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'').replace(/<!--[^]*?-->/g,'').replace(/<[^>]*>/g,'\n').replace(/&(#x[0-9a-f]+|#\d+|nbsp|amp|lt|gt|quot|apos);/gi,(match,entity)=>{
    const named={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};if(named[entity.toLowerCase()])return named[entity.toLowerCase()];
    const n=entity[1]?.toLowerCase()==='x'?parseInt(entity.slice(2),16):Number(entity.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):match;
  }).replace(/\n[ \t]*\n+/g,'\n\n').trim();
}
export async function readInlineText(client,uid,structure){
  const {part,attachments}=bodyParts(structure);
  if(!part)return {text:'[Okunabilir metin bölümü bulunamadı]',complete:false,attachments};
  const download=await client.download(uid,part.part||'1',{uid:true,maxBytes:65537,chunkSize:16384});
  if(!download.content)return {text:'[Metin alınamadı]',complete:false,attachments};
  const chunks=[];let bytes=0;
  for await(const chunk of download.content){const b=Buffer.from(chunk);bytes+=b.length;if(bytes>65536){download.content.destroy();break;}chunks.push(b);}
  let text=Buffer.concat(chunks).toString('utf8');if(part.type==='text/html')text=htmlText(text);
  const complete=bytes<=65536&&Buffer.byteLength(text)<=65536;
  if(Buffer.byteLength(text)>65536)text='[Metin boyut sınırını aştı; tam inceleme gerekli]';
  return {text,complete,attachments};
}
export async function readSelectedBodies(password,store,options={}){
  return withReadonlyMailbox(password,async(client,mailbox)=>{
    const targets=store.db.prepare(`SELECT m.id,m.message_id,r.uid FROM private_messages m JOIN private_receipts r ON r.message_id=m.id
      JOIN private_reviews v ON v.message_id=m.id LEFT JOIN private_bodies b ON b.message_id=m.id
      WHERE v.category='sales_candidate' AND r.account='info@raendustri.com' AND r.mailbox='INBOX' AND r.uid_validity=? AND (b.message_id IS NULL OR b.complete=0)
      GROUP BY m.id ORDER BY m.id DESC LIMIT 30`).all(String(mailbox.uidValidity));
    let fetched=0,incomplete=0;
    for(const target of targets){
      const message=await client.fetchOne(target.uid,{uid:true,envelope:true,bodyStructure:true},{uid:true});
      if(!message||message.uid!==target.uid||(target.message_id&&message.envelope?.messageId!==target.message_id)){incomplete++;continue;}
      const {part,attachments}=bodyParts(message.bodyStructure);
      if(!part){store.saveBody(target.id,{text:'[Okunabilir metin bölümü bulunamadı]',complete:false,attachments});incomplete++;continue;}
      // Fetch a single inline text part with PEEK; never raw source or attachment bytes.
      const download=await client.download(target.uid,part.part||'1',{uid:true,maxBytes:65537,chunkSize:16384});
      if(!download.content){incomplete++;continue;}
      const chunks=[];let bytes=0;
      for await(const chunk of download.content){const b=Buffer.from(chunk);bytes+=b.length;if(bytes>65536){download.content.destroy();break;}chunks.push(b);}
      let text=Buffer.concat(chunks).toString('utf8');if(part.type==='text/html')text=htmlText(text);
      const complete=bytes<=65536&&Buffer.byteLength(text)<=65536;
      if(Buffer.byteLength(text)>65536)text='[Metin boyut sınırını aştı; tam inceleme gerekli]';
      store.saveBody(target.id,{text,complete,attachments});fetched++;if(!complete)incomplete++;
    }
    const missing=store.db.prepare("SELECT count(*) AS n FROM private_reviews r LEFT JOIN private_bodies b ON b.message_id=r.message_id WHERE r.category='sales_candidate' AND (b.message_id IS NULL OR b.complete<>1)").get().n;
    return {ok:true,mode:'body_review',readOnly:true,checkedAt:new Date().toISOString(),fetched,incomplete,missing,queueTotal:store.list().total,messages:[],sent:0};
  },options);
}
