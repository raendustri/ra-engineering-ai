const $=id=>document.getElementById(id);
const labels={rfq:'Fiyat talebi',review:'İnceleme gerekli',other:'Diğer',pending:'Onay bekliyor',approved:'Onaylandı — gönderilmedi',rejected:'Reddedildi',ingested:'Mail kaydedildi',draft_created:'Taslak oluşturuldu',draft_edited:'Taslak düzenlendi','sales-agent-v1':'Satış ajanı','dashboard-admin':'Panel yöneticisi'};
let busy=false,signedIn=false;
function controls(){for(const b of document.querySelectorAll('button'))b.disabled=busy||!signedIn;}
function access(ok){signedIn=ok;$('workspace').hidden=!ok;$('signin').hidden=ok;$('logout').hidden=!ok;controls();}
async function api(url,method='GET',body){const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const data=await r.json();if(r.status===401)access(false);if(!r.ok)throw new Error(data.error);return data;}
function line(parent,text,tag='p'){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;}
function field(parent,title,value,max,tag='textarea'){const label=line(parent,title,'label'),input=document.createElement(tag);input.value=value;input.maxLength=max;input.required=true;label.append(input);return input;}
function button(parent,title,fn){const b=line(parent,title,'button');b.className='flat';b.onclick=()=>run(fn);return b;}
async function load(){
 const data=await api('/api/sales/queue');access(true);
 for(const id of ['inbox','queue','audit','counts'])$(id).replaceChildren();
 for(const [label,value] of [['Gelen talep',data.messages.length],['Onay bekleyen',data.approvals.filter(a=>a.status==='pending').length],['Onaylanan taslak',data.approvals.filter(a=>a.status==='approved').length],['Gönderilen mail',0]]){const box=document.createElement('div');box.className='kpi';line(box,label,'span');line(box,String(value),'b');$('counts').append(box);}
 if(!data.messages.length)line($('inbox'),'Henüz talep yok. Yukarıdan bir örnek mail seçin.');
 if(!data.approvals.length)line($('queue'),'Henüz onay bekleyen taslak yok.');
 if(!data.audit.length)line($('audit'),'Henüz işlem kaydı yok.');
 for(const m of data.messages){const box=document.createElement('article');$('inbox').append(box);line(box,`Talep #${m.id} · ${labels[m.classification]} · ${m.subject}`,'h3');line(box,`Gönderen: ${m.sender}`);line(box,m.body);for(const a of m.attachments)line(box,`Ek: ${a.name} · ${a.contentType} · ${a.size} bayt`);}
 for(const a of data.approvals){
  const box=document.createElement('article');$('queue').append(box);line(box,`Taslak #${a.id} · Talep #${a.message_id} · ${labels[a.status]}`,'h3');
  if(a.status==='pending'){
   const subject=field(box,`Taslak ${a.id} konu`,a.draft_subject,200,'input'),body=field(box,`Taslak ${a.id} metin`,a.draft_body,2000),note=field(box,`Taslak ${a.id} karar açıklaması`,'',1000);
   const buttons=document.createElement('div');buttons.className='buttons';box.append(buttons);
   button(buttons,'Taslağı kaydet',async()=>{await api('/api/sales/drafts/'+a.id,'PATCH',{subject:subject.value,body:body.value,revision:a.revision});await load();$('message').textContent='Taslak kaydedildi. Mail gönderilmedi.';});
   for(const [status,label] of [['approved','Taslağı onayla (göndermez)'],['rejected','Reddet']])button(buttons,label,async()=>{if(subject.value!==a.draft_subject||body.value!==a.draft_body)throw new Error('Önce taslak değişikliklerini kaydedin.');await api('/api/sales/approvals/'+a.id,'PATCH',{status,note:note.value,revision:a.revision});await load();$('message').textContent='Karar kaydedildi. Mail gönderilmedi.';});
  }else{line(box,a.draft_subject,'h3');line(box,a.draft_body);line(box,'Karar açıklaması: '+a.review_note);}
 }
 for(const a of data.audit)line($('audit'),`${a.happened_at} UTC · talep #${a.message_id} · ${labels[a.action]||a.action} · ${labels[a.actor]||a.actor}`);
}
async function run(fn){if(busy)return;busy=true;controls();$('message').classList.remove('error');try{await fn();}catch(e){$('message').classList.add('error');$('message').textContent=e.message;}finally{busy=false;controls();}}
for(const b of document.querySelectorAll('[data-fixture]'))b.onclick=()=>run(async()=>{const r=await api('/api/sales/synthetic','POST',{fixture:b.dataset.fixture});await load();$('message').textContent=r.duplicate?'Örnek zaten kayıtlı; tekrar işlenmedi.':'Örnek işlendi.';});
$('refresh').onclick=()=>run(load);
$('logout').onclick=()=>run(async()=>{await api('/api/logout','POST');for(const id of ['inbox','queue','audit','counts'])$(id).replaceChildren();access(false);$('message').textContent='Oturum kapatıldı.';});
run(async()=>{const status=await api('/api/status');access(status.authenticated);if(status.authenticated)await load();});
