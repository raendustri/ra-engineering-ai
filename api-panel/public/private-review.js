const $=id=>document.getElementById(id);let busy=false;
const labels={awaiting_content:'İçerik incelemesi bekliyor',pending_approval:'Onay bekliyor',approved:'Onaylandı — gönderilmedi',rejected:'Reddedildi'};
function line(p,text,tag='p'){const e=document.createElement(tag);e.textContent=text;p.append(e);return e;}
function field(p,title,value,max,tag='textarea'){const label=line(p,title,'label'),input=document.createElement(tag);input.value=value;input.maxLength=max;label.append(input);return input;}
async function api(url,method='GET',body){const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw new Error(d.error);return d;}
function controls(){for(const e of document.querySelectorAll('button,input,textarea'))e.disabled=busy;}
async function run(fn){if(busy)return;busy=true;controls();try{await fn();}catch(e){$('status').textContent=e.message;}finally{busy=false;controls();}}
function button(p,label,fn){const b=line(p,label,'button');b.onclick=()=>run(fn);return b;}
async function load(){const d=await api('/cases');$('cases').replaceChildren();$('summary').textContent=`${d.items.length} talep grubu. Gönderim kapalı.`;
 for(const c of d.items){const box=document.createElement('article');$('cases').append(box);line(box,`Talep #${c.id} · ${labels[c.status]}`,'h2');line(box,c.title);line(box,'Alıcı: '+c.recipient);line(box,`${c.messages.length} mail · Metni alınan: ${c.messages.filter(m=>m.complete===1).length}`);
 for(const m of c.messages){const details=document.createElement('details');box.append(details);line(details,`Mail #${m.id} · ${m.subject}`,'summary');line(details,m.text||'Metin henüz alınmadı.');for(const a of m.attachments)line(details,`Ek bilgisi: ${a.name||'(adsız)'} · ${a.type} · ${a.size} bayt — içerik indirilmedi`);}
 if(c.status==='awaiting_content'&&!c.draft_body){line(box,'İçerik ve mevcut yazışma incelendikten sonra taslak hazırlanacak.');continue;}
 const subject=field(box,`Talep ${c.id} yanıt konusu`,c.subject,1200,'input'),body=field(box,`Talep ${c.id} yanıt metni`,c.draft_body,8000),note=field(box,`Talep ${c.id} inceleme ve karar notu`,c.note,2000);
 if(['awaiting_content','pending_approval'].includes(c.status)){button(box,'Taslağı kaydet',async()=>{await api(`/cases/${c.id}/draft`,'PATCH',{subject:subject.value,body:body.value,note:note.value,revision:c.revision});await load();$('status').textContent='Taslak kaydedildi; gönderilmedi.';});
 if(c.status==='pending_approval')for(const [status,label] of [['approved','Onayla — göndermez'],['rejected','Reddet']])button(box,label,async()=>{if(subject.value!==c.subject||body.value!==c.draft_body)throw new Error('Önce metin değişikliklerini kaydedin.');await api(`/cases/${c.id}/decision`,'PATCH',{status,note:note.value,revision:c.revision});await load();$('status').textContent='Karar kaydedildi; mail gönderilmedi.';});
 }else{subject.readOnly=true;body.readOnly=true;note.readOnly=true;}
 }
}
$('form').onsubmit=e=>{e.preventDefault();run(async()=>{let password=$('password').value;$('password').value='';$('status').textContent='Seçilen mail metinleri alınıyor…';try{const request=api('/check','POST',{password});password='';const r=await request;$('status').textContent=`Metni alınan: ${r.fetched}. Eksik kalan: ${r.missing}. Mail gönderilmedi.`;}finally{password='';$('password').value='';await load();}});};
$('refresh').onclick=()=>run(load);run(load);
