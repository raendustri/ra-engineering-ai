const $=id=>document.getElementById(id);let busy=false,authenticated=false;
const actions={synthetic_sales_intake:'Örnek satış talebi alındı',rfq_drafts_prepared:'Tedarik fiyat talebi taslakları hazırlandı',supplier_quote_recorded:'Örnek tedarikçi teklifi kaydedildi',supplier_selected:'Test tedarikçisi seçildi',purchase_test_reviewed:'Satın alma test onayı kaydedildi',sales_test_draft_prepared:'Satış test taslağı hazırlandı',sales_test_reviewed:'Satış test onayı kaydedildi',sales_specification_changed:'Test şartnamesi değişti'};
const money=v=>(v/100).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' TRY';
function line(p,text,tag='p'){const e=document.createElement(tag);e.textContent=text;p.append(e);return e;}
function controls(){for(const b of document.querySelectorAll('button'))b.disabled=busy||!authenticated;}
async function api(path,method='GET',body){const r=await fetch(path,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const d=await r.json();if(r.status===401){authenticated=false;$('workspace').hidden=true;$('signin').hidden=false;}if(!r.ok)throw new Error(d.error);return d;}
async function run(fn){if(busy)return;busy=true;controls();try{await fn();}catch(e){$('message').textContent=e.message;}finally{busy=false;controls();}}
function button(p,label,fn){const b=line(p,label,'button');b.className='flat';b.onclick=()=>run(fn);return b;}
async function mutate(c,action,body={}){await api(`/api/agents/${c.id}/${action}`,'POST',{revision:c.revision,...body});await load();$('message').textContent='Test adımı kaydedildi. Mail gönderilmedi, satın alma yapılmadı.';}
async function load(){const d=await api('/api/agents/state');authenticated=true;$('workspace').hidden=false;$('signin').hidden=true;for(const id of ['cases','audit','blockers'])$(id).replaceChildren();
 if(!d.cases.length)line($('cases'),'Başlamak için örnek satış talebini yükleyin.');
 for(const c of d.cases){const box=document.createElement('section');box.className='surface';$('cases').append(box);line(box,c.title,'h2');line(box,`${c.quantity} adet · ${c.spec}`);line(box,`Satın alma test onayı: ${c.purchase_review?'var':'yok'} · Satış test onayı: ${c.sales_review?'var':'yok'} · Ortak test: ${c.jointTestComplete?'tamamlandı':'devam ediyor'}`);
 button(box,'Tedarik fiyat talebi taslaklarını hazırla',()=>mutate(c,'rfqs'));
 for(const r of c.rfqs){const details=document.createElement('details');box.append(details);line(details,`Tedarikçi ${r.supplier_id} test RFQ taslağı`,'summary');line(details,r.draft);}
 if(c.rfqs.length){button(box,'A tedarikçisinin örnek cevabını ekle',()=>mutate(c,'quote',{supplier:1,quote:sample(1)}));button(box,'B tedarikçisinin örnek cevabını ekle',()=>mutate(c,'quote',{supplier:2,quote:sample(2)}));}
 for(const q of c.quotes){const card=document.createElement('article');box.append(card);line(card,`${q.name} · KDV hariç, nakliye dahil ${money(q.totalMinor)} · ${q.lead_days} gün`,'h3');line(card,q.eligible?'Adet, teknik uygunluk, stok, geçerlilik ve kur testleri uygun':q.reasons.join(' · '));if(q.eligible)button(card,`Tedarikçi ${q.supplier_id} için test seçimi`,()=>mutate(c,'select',{supplier:q.supplier_id}));}
 if(c.selected_supplier)line(box,`Seçilen test tedarikçisi: ${c.selected_supplier}`);
 if(c.selected_supplier&&!c.purchase_review)button(box,'Satın alma test onayını kaydet',()=>mutate(c,'purchase-review',{note:'Sentetik şartname ve toplam tedarik maliyeti test için kontrol edildi.'}));
 if(c.purchase_review)button(box,'Örnek maliyetle satış taslağı hazırla',()=>mutate(c,'sales-draft',{costs:{processingMinor:2000,setupMinor:5000,outboundMinor:1000,markupPct:25,deliveryDays:10}}));
 if(c.sales){line(box,`Toplam test maliyeti: ${money(c.sales.costMinor)} · Maliyet üzerine ekleme: %${c.sales.markupPct}`);line(box,c.sales.draft);if(!c.sales_review)button(box,'Satış test onayını kaydet',()=>mutate(c,'sales-review',{note:'Sentetik satış fiyatı ve koşullar test için kontrol edildi.'}));}
 if(c.jointTestComplete)line(box,'İki ajan örnek akışı birlikte geçti. Gerçek işlemler ve devreye alma kapalı kalır.');
 }
 for(const text of d.releaseBlockers)line($('blockers'),text,'li');for(const a of d.audit)line($('audit'),`Test #${a.case_id} · ${actions[a.action]||a.action} · sürüm ${a.revision} · ${a.note}`);
}
function sample(supplier){return {quantity:10,unitMinor:supplier===1?10000:9500,freightMinor:supplier===1?1000:10000,currency:'TRY',validUntil:new Date(Date.now()+7*86400000).toISOString(),leadDays:supplier===1?5:7,technicalMatch:true,available:true};}
$('fixture').onclick=()=>run(async()=>{await api('/api/agents/fixture','POST',{});await load();$('message').textContent='Sabit örnek yüklendi. Tekrar yükleme yeni talep oluşturmaz.';});$('refresh').onclick=()=>run(load);run(load);
