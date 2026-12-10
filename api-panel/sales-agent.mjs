import {createHash} from 'node:crypto';

// Fixtures only: no mailbox credentials, network calls, attachment bytes or execution.
export const FIXTURES = Object.freeze({
  rfq: {messageId:'rfq-v1@example.invalid',from:'buyer@example.invalid',subject:'CNC fiyat teklifi talebi',body:'POM parça için 50 adet fiyat ve termin rica ederiz.',attachments:[{name:'parca.step',contentType:'application/step',size:2048}]},
  other: {messageId:'notice-v1@example.invalid',from:'notice@example.invalid',subject:'Bilgilendirme',body:'Toplantı hatırlatması.',attachments:[]},
  review: {messageId:'review-v1@example.invalid',from:'buyer@example.invalid',subject:'Parça hakkında',body:'Ekli parçayı inceleyebilir misiniz?',attachments:[{name:'cizim.pdf',contentType:'application/pdf',size:1024}]}
});
export function classify(message) {
  const text=(message.subject+' '+message.body).toLocaleLowerCase('tr-TR');
  if (/fiyat|teklif|rfq|quotation|quote request/.test(text)) return 'rfq';
  return message.attachments.length ? 'review' : 'other';
}
function fail(status,message){const e=new Error(message);e.status=status;throw e;}
export class SalesAgent {
  constructor(db){
    this.db=db;
    db.exec(`CREATE TABLE IF NOT EXISTS sales_messages (
      id INTEGER PRIMARY KEY, source TEXT NOT NULL CHECK(source='synthetic'),
      message_id TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL UNIQUE,
      sender TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
      attachments_json TEXT NOT NULL, classification TEXT NOT NULL,
      classifier_version TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS sales_approvals (
      id INTEGER PRIMARY KEY, message_id INTEGER NOT NULL UNIQUE REFERENCES sales_messages(id),
      draft_subject TEXT NOT NULL, draft_body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      review_note TEXT, reviewed_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS sales_audit (
      id INTEGER PRIMARY KEY, message_id INTEGER NOT NULL REFERENCES sales_messages(id),
      action TEXT NOT NULL, actor TEXT NOT NULL, happened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    if(!db.prepare('PRAGMA table_info(sales_approvals)').all().some(c=>c.name==='revision')) db.exec('ALTER TABLE sales_approvals ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
  }
  transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const result=fn();this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  ingestFixture(key){
    if(typeof key!=='string'||!Object.hasOwn(FIXTURES,key))fail(400,'Geçersiz sentetik örnek');
    const m=FIXTURES[key];
    const fingerprint=createHash('sha256').update(JSON.stringify(m)).digest('hex');
    return this.transaction(()=>{
      const existing=this.db.prepare('SELECT id FROM sales_messages WHERE message_id=? OR fingerprint=?').get(m.messageId,fingerprint);
      if(existing)return {id:existing.id,duplicate:true};
      const category=classify(m);
      const result=this.db.prepare(`INSERT INTO sales_messages (source,message_id,fingerprint,sender,subject,body,attachments_json,classification,classifier_version) VALUES ('synthetic',?,?,?,?,?,?,?,'rules-v1')`).run(m.messageId,fingerprint,m.from,m.subject,m.body,JSON.stringify(m.attachments),category);
      const id=Number(result.lastInsertRowid);
      this.db.prepare("INSERT INTO sales_audit(message_id,action,actor) VALUES (?,'ingested','sales-agent-v1')").run(id);
      if(category!=='other'){
        this.db.prepare('INSERT INTO sales_approvals(message_id,draft_subject,draft_body) VALUES (?,?,?)').run(id,'Re: '+m.subject,'Merhaba, talebiniz alınmıştır. Teknik resim, malzeme, adet ve teslim beklentisi yetkili tarafından kontrol edildikten sonra dönüş yapılacaktır. Bu taslak fiyat veya termin taahhüdü içermez.');
        this.db.prepare("INSERT INTO sales_audit(message_id,action,actor) VALUES (?,'draft_created','sales-agent-v1')").run(id);
      }
      return {id,duplicate:false};
    });
  }
  list(){return {mode:'synthetic',sendingEnabled:false,messages:this.db.prepare('SELECT * FROM sales_messages ORDER BY id DESC LIMIT 250').all().map(m=>({...m,attachments:JSON.parse(m.attachments_json),attachments_json:undefined})),approvals:this.db.prepare('SELECT * FROM sales_approvals ORDER BY id DESC LIMIT 250').all(),audit:this.db.prepare('SELECT * FROM sales_audit ORDER BY id DESC LIMIT 500').all()};}
  review(id,payload){
    id=Number(id);
    if(!Number.isSafeInteger(id)||id<1)fail(400,'Geçersiz kimlik');
    if(!payload||!['approved','rejected'].includes(payload.status)||typeof payload.note!=='string'||!payload.note.trim()||payload.note.length>1000)fail(400,'Karar ve 1–1000 karakter açıklama gerekli');
    return this.transaction(()=>{
      const row=this.db.prepare('SELECT * FROM sales_approvals WHERE id=?').get(id);
      if(!row)fail(404,'Taslak bulunamadı');
      if(row.status!=='pending')fail(409,'Taslak daha önce değerlendirildi');
      if(payload.revision!==row.revision)fail(409,'Taslak değişti. Yenileyip güncel metni kontrol edin');
      this.db.prepare('UPDATE sales_approvals SET status=?,review_note=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?').run(payload.status,payload.note.trim(),id);
      this.db.prepare('INSERT INTO sales_audit(message_id,action,actor) VALUES (?,?,?)').run(row.message_id,payload.status,'dashboard-admin');
      return {id,status:payload.status,sent:false};
    });
  }
  edit(id,payload){
    id=Number(id);
    if(!Number.isSafeInteger(id)||id<1)fail(400,'Geçersiz kimlik');
    if(!payload||typeof payload.subject!=='string'||!payload.subject.trim()||payload.subject.length>200||typeof payload.body!=='string'||!payload.body.trim()||payload.body.length>2000)fail(400,'Konu 1–200, metin 1–2000 karakter olmalı');
    return this.transaction(()=>{
      const row=this.db.prepare('SELECT * FROM sales_approvals WHERE id=?').get(id);
      if(!row)fail(404,'Taslak bulunamadı');
      if(row.status!=='pending'||row.revision!==payload.revision)fail(409,'Taslak değişti veya değerlendirildi. Yenileyin');
      this.db.prepare('UPDATE sales_approvals SET draft_subject=?,draft_body=?,revision=revision+1 WHERE id=?').run(payload.subject.trim(),payload.body.trim(),id);
      this.db.prepare("INSERT INTO sales_audit(message_id,action,actor) VALUES (?,'draft_edited','dashboard-admin')").run(row.message_id);
      return {id,revision:row.revision+1,sent:false};
    });
  }
}
