// Isolated synthetic rehearsal. No mailbox, SMTP, purchasing or activation adapter.
function fail(message,status=400){const e=new Error(message);e.status=status;throw e;}
function integer(v,name,max=1e9){if(!Number.isSafeInteger(v)||v<0||v>max)fail(`${name}: geçersiz tam sayı`);return v;}
function note(v){if(typeof v!=='string'||!v.trim()||v.length>1000)fail('1–1000 karakter inceleme notu gerekli');return v.trim();}
function amount(v){if(!Number.isSafeInteger(v)||v<0||v>1e12)fail('Hesaplama sınırı aşıldı');return v;}
export class AgentWorkbench{
  constructor(db,{now=()=>Date.now()}={}){
    this.db=db;this.now=now;
    db.exec(`CREATE TABLE IF NOT EXISTS agent_test_cases(id INTEGER PRIMARY KEY,fixture TEXT NOT NULL UNIQUE,source TEXT NOT NULL CHECK(source='synthetic'),title TEXT NOT NULL,spec TEXT NOT NULL,quantity INTEGER NOT NULL,revision INTEGER NOT NULL DEFAULT 1,selected_supplier INTEGER,purchase_review TEXT,sales_json TEXT,sales_review TEXT);
      CREATE TABLE IF NOT EXISTS agent_test_suppliers(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL,verified INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_test_rfqs(case_id INTEGER NOT NULL REFERENCES agent_test_cases(id),supplier_id INTEGER NOT NULL REFERENCES agent_test_suppliers(id),draft TEXT NOT NULL,PRIMARY KEY(case_id,supplier_id));
      CREATE TABLE IF NOT EXISTS agent_test_quotes(case_id INTEGER NOT NULL,supplier_id INTEGER NOT NULL,quantity INTEGER NOT NULL,unit_minor INTEGER NOT NULL,freight_minor INTEGER NOT NULL,currency TEXT NOT NULL,rate REAL,rate_at TEXT,valid_until TEXT NOT NULL,lead_days INTEGER NOT NULL,technical_match INTEGER NOT NULL,available INTEGER NOT NULL,PRIMARY KEY(case_id,supplier_id),FOREIGN KEY(case_id,supplier_id) REFERENCES agent_test_rfqs(case_id,supplier_id));
      CREATE TABLE IF NOT EXISTS agent_test_audit(id INTEGER PRIMARY KEY,case_id INTEGER NOT NULL REFERENCES agent_test_cases(id),action TEXT NOT NULL,revision INTEGER NOT NULL,note TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
  }
  tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  get(id){integer(id,'Talep kimliği');const c=this.db.prepare('SELECT * FROM agent_test_cases WHERE id=?').get(id);if(!c||c.source!=='synthetic')fail('Test talebi bulunamadı',404);return c;}
  check(id,revision){const c=this.get(id);if(c.revision!==revision)fail('Kayıt değişti; ekranı yenileyin',409);return c;}
  log(id,action,revision,text){this.db.prepare('INSERT INTO agent_test_audit(case_id,action,revision,note) VALUES (?,?,?,?)').run(id,action,revision,text);}
  fixture(){return this.tx(()=>{
    const old=this.db.prepare("SELECT id FROM agent_test_cases WHERE fixture='joint-v1'").get();if(old)return {id:old.id,duplicate:true};
    this.db.prepare("INSERT OR IGNORE INTO agent_test_suppliers VALUES (1,'Örnek Tedarikçi A','a@example.invalid',1),(2,'Örnek Tedarikçi B','b@example.invalid',1)").run();
    const id=Number(this.db.prepare("INSERT INTO agent_test_cases(fixture,source,title,spec,quantity) VALUES ('joint-v1','synthetic','POM işlenmiş parça — test talebi','POM, 100 × 50 × 10 mm; adet ve teknik özellikler yalnızca test içindir.',10)").run().lastInsertRowid);
    this.log(id,'synthetic_sales_intake',1,'Sabit örnek; gerçek mailden aktarılmadı');return {id,duplicate:false};
  });}
  rfqs(id,revision){return this.tx(()=>{
    const c=this.get(id),existing=this.db.prepare('SELECT count(*) AS n FROM agent_test_rfqs WHERE case_id=?').get(id).n;
    if(existing)return {id,duplicate:true,revision:c.revision};this.check(id,revision);
    if(!c.spec.trim()||c.quantity<1)fail('Teknik şartname ve adet gerekli');
    for(const s of this.db.prepare('SELECT * FROM agent_test_suppliers WHERE verified=1').all())this.db.prepare('INSERT INTO agent_test_rfqs VALUES (?,?,?)').run(id,s.id,`SENTETİK FİYAT TALEBİ — GÖNDERİLMEZ\n${c.quantity} adet: ${c.spec}\nKDV hariç birim fiyat, nakliye, stok, termin ve geçerlilik bilgisi gerekir.`);
    const count=this.db.prepare('SELECT count(*) AS n FROM agent_test_rfqs WHERE case_id=?').get(id).n;if(count<2)fail('Karşılaştırma için en az iki doğrulanmış test tedarikçisi gerekli');
    this.db.prepare('UPDATE agent_test_cases SET revision=revision+1 WHERE id=?').run(id);this.log(id,'rfq_drafts_prepared',c.revision+1,'Yalnızca taslak; mail gönderilmedi');return {id,revision:c.revision+1,duplicate:false};
  });}
  amendRequest(id,{spec,quantity},revision){return this.tx(()=>{
    const c=this.check(id,revision);if(typeof spec!=='string'||spec.trim().length<10||spec.length>1000||!integer(quantity,'Adet',100000))fail('Şartname ve pozitif adet gerekli');
    this.db.prepare('UPDATE agent_test_cases SET spec=?,quantity=?,purchase_review=NULL,sales_json=NULL,sales_review=NULL,revision=revision+1 WHERE id=?').run(spec.trim(),quantity,id);
    this.db.prepare('UPDATE agent_test_quotes SET technical_match=0 WHERE case_id=?').run(id);
    this.db.prepare('UPDATE agent_test_rfqs SET draft=? WHERE case_id=?').run(`SENTETİK REVİZE FİYAT TALEBİ — GÖNDERİLMEZ\n${quantity} adet: ${spec.trim()}\nTeknik uygunluk ve fiyat yeniden doğrulanmalı.`,id);
    this.log(id,'sales_specification_changed',c.revision+1,'Teknik uygunluk ve iki test onayı geçersizleştirildi');return {id,revision:c.revision+1};
  });}
  quote(id,supplier,payload,revision){return this.tx(()=>{
    const c=this.check(id,revision);integer(supplier,'Tedarikçi');
    const keys=['quantity','unitMinor','freightMinor','currency','rate','rateAt','validUntil','leadDays','technicalMatch','available'];
    if(!payload||typeof payload!=='object'||Object.keys(payload).some(k=>!keys.includes(k)))fail('Geçersiz test teklifi');
    const q=integer(payload.quantity,'Adet',100000),unit=integer(payload.unitMinor,'Birim kuruş'),freight=integer(payload.freightMinor,'Nakliye kuruş'),lead=integer(payload.leadDays,'Termin',365);
    if(!q||!unit||!['TRY','EUR','USD'].includes(payload.currency)||typeof payload.validUntil!=='string'||!Number.isFinite(Date.parse(payload.validUntil))||typeof payload.technicalMatch!=='boolean'||typeof payload.available!=='boolean')fail('Teklif alanları eksik veya geçersiz');
    if(!this.db.prepare('SELECT 1 FROM agent_test_rfqs WHERE case_id=? AND supplier_id=?').get(id,supplier))fail('Önce bu tedarikçiye test fiyat talebi oluşturun');
    const rate=payload.currency==='TRY'?1:payload.rate;
    if(typeof rate!=='number'||!Number.isFinite(rate)||rate<=0||rate>1e6)fail('Doğrulanmış kur gerekli');
    if(payload.currency!=='TRY'&&!Number.isFinite(Date.parse(payload.rateAt)))fail('Kur doğrulama zamanı gerekli');
    amount(Math.round((unit*q+freight)*rate));
    this.db.prepare(`INSERT INTO agent_test_quotes VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(case_id,supplier_id) DO UPDATE SET quantity=excluded.quantity,unit_minor=excluded.unit_minor,freight_minor=excluded.freight_minor,currency=excluded.currency,rate=excluded.rate,rate_at=excluded.rate_at,valid_until=excluded.valid_until,lead_days=excluded.lead_days,technical_match=excluded.technical_match,available=excluded.available`).run(id,supplier,q,unit,freight,payload.currency,rate,payload.currency==='TRY'?null:payload.rateAt,payload.validUntil,lead,payload.technicalMatch?1:0,payload.available?1:0);
    this.db.prepare('UPDATE agent_test_cases SET revision=revision+1,purchase_review=NULL,sales_json=NULL,sales_review=NULL WHERE id=?').run(id);
    this.log(id,'supplier_quote_recorded',c.revision+1,'Önceki satın alma/satış test onayları geçersizleştirildi');return {id,revision:c.revision+1};
  });}
  comparison(id){const c=this.get(id),now=this.now();return this.db.prepare('SELECT q.*,s.name,s.verified FROM agent_test_quotes q JOIN agent_test_suppliers s ON s.id=q.supplier_id WHERE q.case_id=?').all(id).map(q=>{
    const reasons=[];if(!q.verified)reasons.push('Tedarikçi doğrulanmamış');if(q.quantity!==c.quantity)reasons.push('Adet uyuşmuyor');if(!q.technical_match)reasons.push('Teknik uygunluk doğrulanmamış');if(!q.available)reasons.push('Stok/tedarik teyidi yok');if(Date.parse(q.valid_until)<=now)reasons.push('Teklif süresi dolmuş');
    if(q.currency!=='TRY'&&(now-Date.parse(q.rate_at)>86400000||Date.parse(q.rate_at)>now+60000))reasons.push('Kur doğrulaması eski veya gelecek tarihli');
    const totalMinor=amount(Math.round((q.unit_minor*q.quantity+q.freight_minor)*q.rate));return {...q,totalMinor,eligible:!reasons.length,reasons};
  }).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||a.totalMinor-b.totalMinor||a.lead_days-b.lead_days);}
  selected(id){const c=this.get(id),q=this.comparison(id).find(q=>q.supplier_id===c.selected_supplier);if(!q?.eligible)fail('Geçerli ve teknik olarak doğrulanmış tedarikçi seçimi gerekli');return q;}
  select(id,supplier,revision){return this.tx(()=>{
    const c=this.check(id,revision),q=this.comparison(id).find(q=>q.supplier_id===supplier);if(!q?.eligible)fail('Bu teklif test seçimine uygun değil');
    this.db.prepare('UPDATE agent_test_cases SET selected_supplier=?,purchase_review=NULL,sales_json=NULL,sales_review=NULL,revision=revision+1 WHERE id=?').run(supplier,id);this.log(id,'supplier_selected',c.revision+1,'Maliyet sırası öneridir; otomatik satın alma değildir');return {id,revision:c.revision+1};
  });}
  purchaseReview(id,revision,text){return this.tx(()=>{
    const c=this.check(id,revision);this.selected(id);if(this.comparison(id).filter(q=>q.eligible).length<2)fail('En az iki geçerli test teklifi karşılaştırılmalı');if(c.purchase_review)fail('Satın alma test kararı zaten kayıtlı',409);
    const n=note(text);this.db.prepare('UPDATE agent_test_cases SET purchase_review=?,revision=revision+1 WHERE id=?').run(n,id);this.log(id,'purchase_test_reviewed',c.revision+1,n);return {id,revision:c.revision+1,purchased:false};
  });}
  salesDraft(id,payload,revision){return this.tx(()=>{
    const c=this.check(id,revision),q=this.selected(id);if(!c.purchase_review)fail('Önce satın alma test onayı gerekli');
    if(!payload||Object.keys(payload).some(k=>!['processingMinor','setupMinor','outboundMinor','markupPct','deliveryDays'].includes(k)))fail('Geçersiz maliyet alanı');
    const processing=integer(payload.processingMinor,'İşleme kuruş'),setup=integer(payload.setupMinor,'Kurulum kuruş'),outbound=integer(payload.outboundMinor,'Satış nakliye kuruş'),days=integer(payload.deliveryDays,'Teslim günü',730);
    if(typeof payload.markupPct!=='number'||!Number.isFinite(payload.markupPct)||payload.markupPct<0||payload.markupPct>200)fail('Maliyet üzerine ekleme %0–200 olmalı');
    if(days<q.lead_days)fail('Teslim süresi tedarikçi termininden kısa olamaz');
    const costMinor=amount(q.totalMinor+processing*c.quantity+setup+outbound),offerMinor=amount(Math.round(costMinor*(1+payload.markupPct/100)));
    const sales={...payload,costMinor,offerMinor,currency:'TRY',taxIncluded:false,selectedSupplier:q.supplier_id,draft:`SENTETİK SATIŞ TASLAĞI — GÖNDERİLMEZ\n${c.quantity} adet ${c.title}\nTest toplamı: ${(offerMinor/100).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})} TRY, KDV hariç. Test teslim hedefi: ${days} gün. Gerçek fiyat veya termin taahhüdü değildir.`};
    this.db.prepare('UPDATE agent_test_cases SET sales_json=?,sales_review=NULL,revision=revision+1 WHERE id=?').run(JSON.stringify(sales),id);this.log(id,'sales_test_draft_prepared',c.revision+1,'Onaylı test tedarik maliyetinden hesaplandı');return {id,revision:c.revision+1,sent:false};
  });}
  salesReview(id,revision,text){return this.tx(()=>{
    const c=this.check(id,revision);this.selected(id);if(!c.purchase_review||!c.sales_json)fail('Satın alma test onayı ve satış taslağı gerekli');if(c.sales_review)fail('Satış test kararı zaten kayıtlı',409);
    const n=note(text);this.db.prepare('UPDATE agent_test_cases SET sales_review=?,revision=revision+1 WHERE id=?').run(n,id);this.log(id,'sales_test_reviewed',c.revision+1,n);return {id,revision:c.revision+1,sent:false};
  });}
  snapshot(){return {mode:'synthetic_rehearsal',liveEnabled:false,sendingEnabled:false,purchasingEnabled:false,cases:this.db.prepare('SELECT id FROM agent_test_cases').all().map(({id})=>{const c=this.get(id),quotes=this.comparison(id);return {...c,sales:c.sales_json?JSON.parse(c.sales_json):null,sales_json:undefined,quotes,rfqs:this.db.prepare('SELECT * FROM agent_test_rfqs WHERE case_id=?').all(id),jointTestComplete:!!c.purchase_review&&!!c.sales_review&&quotes.some(q=>q.supplier_id===c.selected_supplier&&q.eligible)};}),audit:this.db.prepare('SELECT * FROM agent_test_audit ORDER BY id DESC LIMIT 100').all(),releaseBlockers:['Gerçek yeni mail başlangıç çizgisi ve yönlendirmesi doğrulanmadı','Gerçek tedarikçi, teknik şartname, kur ve masraf doğrulamaları tamamlanmadı','Düzenli özel yedekleme, saklama süresi ve kurtarma işletimi tamamlanmadı','Sürekli servis ve yetki kontrolleri doğrulanmadı','Kullanıcı birlikte devreye alma kararı verilmedi']};}
}
