const $=id=>document.getElementById(id);let cursor=null,busy=false;
function line(parent,text){const p=document.createElement('p');p.textContent=text;parent.append(p);}
function controls(){for(const id of ['submit','refresh','next','password'])$(id).disabled=busy;}
async function queue(before=null){
  const response=await fetch('/queue'+(before?'?before='+before:''));const data=await response.json();if(!response.ok)throw new Error(data.error);
  if(!before)$('messages').replaceChildren();
  $('summary').textContent=`Özel kuyrukta ${data.total} kayıt var. Gönderim kapalı.`;
  for(const m of data.items){const article=document.createElement('article');line(article,`#${m.id} · ${m.classification==='rfq_candidate'?'Fiyat talebi adayı':'İnceleme gerekli'} · ${m.status==='historical_archive'?'Eski mail — işlem dışı':'İnceleme kaydı — işlem kapalı'}`);line(article,m.subject||'(Konu yok)');line(article,'Gönderen: '+m.sender);line(article,(m.date_source==='server'?'Sunucuya geliş tarihi: ':'Tarih: ')+(m.mail_date||'Belirtilmemiş'));$('messages').append(article);}
  if(!data.total)line($('messages'),'Henüz gerçek mail aktarılmadı.');
  cursor=data.nextCursor;$('next').hidden=!cursor;
}
async function run(fn){if(busy)return;busy=true;controls();try{await fn();}catch(e){$('status').textContent=e.message;}finally{busy=false;controls();}}
$('form').onsubmit=event=>{event.preventDefault();run(async()=>{
  let password=$('password').value;$('password').value='';$('status').textContent='Salt okunur aktarım devam ediyor…';
  try{const request=fetch('/check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});password='';const response=await request,result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Aktarım tamamlanamadı');
    $('status').textContent=`Yeni kayıt: ${result.inserted}. Tekrar kaydı: ${result.duplicates}. ${result.remaining?'Aktarımın devamı var; yeniden güvenli girişle sürdürün.':`Aynı kutunun ikinci kontrolünde yeni kayıt: ${result.repeatInserted}.`} Mail gönderilmedi.`;
  }finally{password='';$('password').value='';await queue();}
});};
$('refresh').onclick=()=>run(()=>queue());$('next').onclick=()=>run(()=>queue(cursor));run(()=>queue());
