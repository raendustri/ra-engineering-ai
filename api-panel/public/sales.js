const $=id=>document.getElementById(id);
async function api(url,method='GET',body){
  const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const data=await r.json();if(!r.ok)throw new Error(data.error);return data;
}
function line(parent,text,tag='p'){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;}
async function load(){
  const data=await api('/api/sales/queue');
  for(const id of ['inbox','queue','audit'])$(id).replaceChildren();
  for(const m of data.messages){line($('inbox'),`#${m.id} · ${m.classification} · ${m.sender} · ${m.subject}`);line($('inbox'),m.body);for(const a of m.attachments)line($('inbox'),`${a.name} · ${a.contentType} · ${a.size} bayt`);}
  for(const a of data.approvals){
    const box=document.createElement('article');$('queue').append(box);
    line(box,`#${a.id} · ${a.status} · ${a.draft_subject}`,'h3');line(box,a.draft_body);
    if(a.status==='pending'){
      const note=document.createElement('textarea');note.maxLength=1000;note.setAttribute('aria-label',`Taslak ${a.id} karar açıklaması`);box.append(note);
      for(const [status,label] of [['approved','Taslağı onayla (göndermez)'],['rejected','Reddet']]){
        const b=line(box,label,'button');b.onclick=()=>run(async()=>{await api('/api/sales/approvals/'+a.id,'PATCH',{status,note:note.value});await load();$('message').textContent='Karar kaydedildi. Mail gönderilmedi.';});
      }
    }else line(box,a.review_note);
  }
  for(const a of data.audit)line($('audit'),`${a.happened_at} UTC · talep #${a.message_id} · ${a.action} · ${a.actor}`);
}
async function run(fn){try{await fn();}catch(e){$('message').textContent=e.message;}}
for(const b of document.querySelectorAll('[data-fixture]'))b.onclick=()=>run(async()=>{const r=await api('/api/sales/synthetic','POST',{fixture:b.dataset.fixture});await load();$('message').textContent=r.duplicate?'Örnek zaten kayıtlı; tekrar işlenmedi.':'Örnek işlendi.';});
run(load);
