const $=id=>document.getElementById(id);
function line(parent,text){const p=document.createElement('p');p.textContent=text;parent.append(p);}
$('form').onsubmit=async event=>{
  event.preventDefault();$('submit').disabled=true;$('result').hidden=true;$('messages').replaceChildren();$('summary').replaceChildren();
  $('status').textContent='Güvenli bağlantı ve salt okunur mail alımı kontrol ediliyor…';
  let password=$('password').value;$('password').value='';
  try{
    const request=fetch('/check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});password='';
    const response=await request;const result=await response.json();
    if(!response.ok||!result.ok)throw new Error(result.error||'Test tamamlanamadı.');
    $('status').textContent='Test başarılı. Mail gönderilmedi.';$('result').hidden=false;
    line($('summary'),`Gelen kutusu: ${result.total} mail. Bilgisi alınan: ${result.fetched}. Salt okunur: evet. Gönderilen: 0.`);
    if(!result.fetched)line($('messages'),'Gelen kutusu boş. Hesaba giriş başarılı.');
    for(const m of result.messages){const article=document.createElement('article');line(article,m.subject||'(Konu yok)');line(article,'Gönderen: '+m.from);line(article,(m.dateSource==='server'?'Sunucuya geliş tarihi: ':'Tarih: ')+(m.date||'Belirtilmemiş'));line(article,`UID: ${m.uid} · ${m.size} bayt`);$('messages').append(article);}
  }catch(e){$('status').textContent=e.message;}finally{password='';$('password').value='';$('submit').disabled=false;}
};
