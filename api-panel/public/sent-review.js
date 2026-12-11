const $=id=>document.getElementById(id);let busy=false;
function line(p,text,tag='p'){const e=document.createElement(tag);e.textContent=text;p.append(e);return e;}
async function api(url,method='GET',body){const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw new Error(d.error);return d;}
async function load(){const d=await api('/history');$('policy').textContent=`Hedef tarih: ${d.policy.target_date}. Mevcut durum: yalnızca inceleme. Satış hazır: ${d.policy.sales_ready?'evet':'hayır'}; satın alma hazır: ${d.policy.purchasing_ready?'evet':'hayır'}. Gönderim kapalı.`;$('history').replaceChildren();
 for(const c of d.items){const box=document.createElement('article');$('history').append(box);line(box,`Yazışma #${c.id} · İşlem dışı arşiv`,'h2');line(box,c.title);line(box,c.review_summary);
  if(!c.sent.length)line(box,'Henüz eşleşen gönderilmiş cevap alınmadı; bu, cevap verilmediği anlamına gelmez.');
  for(const s of c.sent){line(box,`${s.mail_date||'Tarih yok'} · ${s.complete?'Tam metin':'Eksik metin'} · ${s.match_kind==='in_reply_to'?'Yanıt kimliğiyle eşleşti':'Konu/alıcı eşleşmesi — doğrulanmalı'}`,'h3');line(box,s.text);}
  if(c.archived_draft){const details=document.createElement('details');box.append(details);line(details,'Önceki taslak — işlem dışı, onaylanamaz','summary');line(details,c.archived_draft);}
 }
}
async function run(fn){if(busy)return;busy=true;for(const e of document.querySelectorAll('button,input'))e.disabled=true;try{await fn();}catch(e){$('status').textContent=e.message;}finally{busy=false;for(const e of document.querySelectorAll('button,input'))e.disabled=false;}}
$('form').onsubmit=e=>{e.preventDefault();run(async()=>{let password=$('password').value;$('password').value='';$('status').textContent='Gönderilmiş cevaplar salt okunur inceleniyor…';try{const promise=api('/check','POST',{password});password='';const r=await promise;$('status').textContent=`Eşleşen: ${r.matched}. Metni alınan: ${r.fetched}. Eksik: ${r.incomplete}. ${r.remaining?'Kapsam sınırına ulaşıldı; incelemenin devamı var.':''} İşlem yapılmadı, mail gönderilmedi.`;}finally{password='';$('password').value='';await load();}});};
$('refresh').onclick=()=>run(load);run(load);
