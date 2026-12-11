import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MailRouting} from './mail-routing.mjs';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function privateMailPath(){
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA)throw new Error('PRIVATE_WINDOWS_PROFILE_REQUIRED');
  const folder=path.join(process.env.LOCALAPPDATA,'RAEngineeringAI','private-mail');
  const relative=path.relative(repo,folder);
  if(!relative.startsWith('..')&&!path.isAbsolute(relative))throw new Error('PRIVATE_PATH_INSIDE_REPOSITORY');
  mkdirSync(folder,{recursive:true});
  // Fail closed if the directory cannot be limited to the current Windows user.
  const sid=execFileSync('whoami',['/user','/fo','csv','/nh'],{encoding:'utf8'}).match(/S-1-[0-9-]+/)?.[0];
  if(!sid)throw new Error('PRIVATE_USER_UNKNOWN');
  execFileSync('icacls',[folder,'/inheritance:r','/grant:r',`*${sid}:(OI)(CI)F`],{stdio:'pipe'});
  return path.join(folder,'mail.sqlite');
}
const clean=(value,max=1000)=>typeof value==='string'?value.slice(0,max):'';
const positive=value=>Number.isSafeInteger(value)&&value>0&&value<=4294967295;
export function classifyHeader(subject){
  const normalized=subject.normalize('NFKD').replace(/\p{M}/gu,'').replace(/ı/g,'i').toLowerCase();
  return /fiyat|teklif|\brfq\b|quotation|quote request/.test(normalized)?'rfq_candidate':'needs_review';
}
export class PrivateMailDB{
  constructor(file){
    this.db=new DatabaseSync(file);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS private_messages(id INTEGER PRIMARY KEY,account TEXT NOT NULL,mailbox TEXT NOT NULL,dedup_key TEXT,
        message_id TEXT NOT NULL,sender TEXT NOT NULL,subject TEXT NOT NULL,mail_date TEXT,date_source TEXT,size INTEGER NOT NULL,
        classification TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending_review',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(account,mailbox,dedup_key));
      CREATE TABLE IF NOT EXISTS private_receipts(account TEXT NOT NULL,mailbox TEXT NOT NULL,uid_validity TEXT NOT NULL,uid INTEGER NOT NULL,
        message_id INTEGER NOT NULL REFERENCES private_messages(id),PRIMARY KEY(account,mailbox,uid_validity,uid));
      CREATE TABLE IF NOT EXISTS private_checkpoints(account TEXT NOT NULL,mailbox TEXT NOT NULL,uid_validity TEXT NOT NULL,last_uid INTEGER NOT NULL,
        PRIMARY KEY(account,mailbox,uid_validity));
      CREATE TABLE IF NOT EXISTS private_audit(id INTEGER PRIMARY KEY,message_id INTEGER NOT NULL REFERENCES private_messages(id),
        action TEXT NOT NULL,happened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS private_reviews(message_id INTEGER PRIMARY KEY REFERENCES private_messages(id),category TEXT NOT NULL,reason TEXT NOT NULL,reviewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS private_bodies(message_id INTEGER PRIMARY KEY REFERENCES private_messages(id),text TEXT NOT NULL,complete INTEGER NOT NULL,attachments_json TEXT NOT NULL,fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS private_cases(id INTEGER PRIMARY KEY,case_key TEXT NOT NULL UNIQUE,title TEXT NOT NULL,recipient TEXT NOT NULL,subject TEXT NOT NULL,draft_body TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'awaiting_content',revision INTEGER NOT NULL DEFAULT 1,note TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS private_case_messages(case_id INTEGER NOT NULL REFERENCES private_cases(id),message_id INTEGER NOT NULL UNIQUE REFERENCES private_messages(id),PRIMARY KEY(case_id,message_id));`);
    const columns=this.db.prepare('PRAGMA table_info(private_cases)').all().map(c=>c.name);
    if(!columns.includes('outcome'))this.db.exec("ALTER TABLE private_cases ADD COLUMN outcome TEXT NOT NULL DEFAULT 'unreviewed'");
    if(!columns.includes('review_summary'))this.db.exec("ALTER TABLE private_cases ADD COLUMN review_summary TEXT NOT NULL DEFAULT ''");
    this.db.exec(`CREATE TABLE IF NOT EXISTS private_policy(id INTEGER PRIMARY KEY CHECK(id=1),mode TEXT NOT NULL DEFAULT 'study_only',target_date TEXT NOT NULL DEFAULT '2026-12-11',sales_ready INTEGER NOT NULL DEFAULT 0,purchasing_ready INTEGER NOT NULL DEFAULT 0,checks_passed INTEGER NOT NULL DEFAULT 0);
      INSERT OR IGNORE INTO private_policy(id) VALUES (1);
      CREATE TABLE IF NOT EXISTS private_sent(id INTEGER PRIMARY KEY,mailbox TEXT NOT NULL,uid_validity TEXT NOT NULL,uid INTEGER NOT NULL,message_id TEXT NOT NULL,subject TEXT NOT NULL,recipients TEXT NOT NULL,mail_date TEXT,text TEXT NOT NULL,complete INTEGER NOT NULL,UNIQUE(mailbox,uid_validity,uid));
      CREATE TABLE IF NOT EXISTS private_sent_cases(sent_id INTEGER NOT NULL REFERENCES private_sent(id),case_id INTEGER NOT NULL REFERENCES private_cases(id),PRIMARY KEY(sent_id,case_id));`);
    if(!this.db.prepare('PRAGMA table_info(private_sent_cases)').all().some(c=>c.name==='match_kind'))this.db.exec("ALTER TABLE private_sent_cases ADD COLUMN match_kind TEXT NOT NULL DEFAULT 'subject_recipient'");
    this.routing=new MailRouting(this.db);
  }
  saveSent(m){
    if(!positive(m.uid)||!/^\d+$/.test(m.validity)||typeof m.text!=='string'||Buffer.byteLength(m.text)>65536||!m.links?.length)throw new Error('INVALID_SENT_MESSAGE');
    this.db.exec('BEGIN IMMEDIATE');try{
      this.db.prepare('INSERT INTO private_sent(mailbox,uid_validity,uid,message_id,subject,recipients,mail_date,text,complete) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(mailbox,uid_validity,uid) DO UPDATE SET text=excluded.text,complete=excluded.complete').run(m.mailbox,m.validity,m.uid,clean(m.messageId),clean(m.subject),clean(m.recipients),m.date||null,m.text,m.complete?1:0);
      const id=this.db.prepare('SELECT id FROM private_sent WHERE mailbox=? AND uid_validity=? AND uid=?').get(m.mailbox,m.validity,m.uid).id;
      for(const link of m.links){
        if(!['in_reply_to','subject_recipient'].includes(link.kind))throw new Error('INVALID_MATCH');
        const r=this.db.prepare('INSERT OR IGNORE INTO private_sent_cases(sent_id,case_id,match_kind) VALUES (?,?,?)').run(id,link.caseId,link.kind);
        if(r.changes)this.db.prepare("INSERT INTO private_audit(message_id,action) SELECT message_id,'sent_reply_read_for_comparison' FROM private_case_messages WHERE case_id=?").run(link.caseId);
      }
      this.db.exec('COMMIT');return id;
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  sentHistory(){return this.cases().map(c=>({id:c.id,title:c.title,outcome:c.outcome,status:c.status,review_summary:c.review_summary,archived_draft:c.draft_body,sent:this.db.prepare('SELECT s.*,sc.match_kind FROM private_sent_cases sc JOIN private_sent s ON s.id=sc.sent_id WHERE sc.case_id=? ORDER BY s.mail_date DESC,s.uid DESC').all(c.id)}));}
  policy(){return this.db.prepare('SELECT mode,target_date,sales_ready,purchasing_ready,checks_passed FROM private_policy WHERE id=1').get();}
  holdHistoricalCases(){
    this.db.exec('BEGIN IMMEDIATE');try{
      this.db.prepare("UPDATE private_policy SET mode='study_only',target_date='2026-12-11',sales_ready=0,purchasing_ready=0,checks_passed=0 WHERE id=1").run();
      this.db.prepare("UPDATE private_messages SET status='historical_archive' WHERE status<>'historical_archive'").run();
      this.db.prepare("INSERT INTO private_audit(message_id,action) SELECT cm.message_id,'historical_case_held' FROM private_case_messages cm JOIN private_cases c ON c.id=cm.case_id WHERE c.status NOT IN ('historical_hold','not_applicable')").run();
      const n=this.db.prepare("UPDATE private_cases SET status='historical_hold',revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE status NOT IN ('historical_hold','not_applicable')").run().changes;
      this.db.exec('COMMIT');return n;
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  assessCase(id,{outcome,summary}){
    if(!['confirmed_rfq','negotiation','accepted','lost','needs_attachment','non_sales','uncertain'].includes(outcome)||typeof summary!=='string'||!summary.trim()||summary.length>4000)throw new Error('INVALID_ASSESSMENT');
    this.db.exec('BEGIN IMMEDIATE');try{
      const row=this.db.prepare('SELECT * FROM private_cases WHERE id=?').get(id);if(!row)throw new Error('CASE_NOT_FOUND');
      if(row.outcome!==outcome||row.review_summary!==summary){
        this.db.prepare("UPDATE private_cases SET outcome=?,review_summary=?,status=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(outcome,summary,row.status==='historical_hold'?'historical_hold':outcome==='non_sales'?'not_applicable':'awaiting_content',id);
        this.db.prepare("INSERT INTO private_audit(message_id,action) SELECT message_id,'case_content_reviewed' FROM private_case_messages WHERE case_id=?").run(id);
      }
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  setReview(id,category,reason){
    if(!['sales_candidate','non_sales','uncertain'].includes(category)||typeof reason!=='string'||!reason.trim())throw new Error('INVALID_REVIEW');
    this.db.exec('BEGIN IMMEDIATE');try{
      const old=this.db.prepare('SELECT category,reason FROM private_reviews WHERE message_id=?').get(id);
      if(!old||old.category!==category||old.reason!==reason){
        this.db.prepare('INSERT INTO private_reviews(message_id,category,reason) VALUES (?,?,?) ON CONFLICT(message_id) DO UPDATE SET category=excluded.category,reason=excluded.reason,reviewed_at=CURRENT_TIMESTAMP').run(id,category,reason);
        this.db.prepare("INSERT INTO private_audit(message_id,action) VALUES (?,'header_triage_reviewed')").run(id);
      }
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  prepareCase(ids){
    if(!Array.isArray(ids)||!ids.length)throw new Error('EMPTY_CASE');
    this.db.exec('BEGIN IMMEDIATE');try{
      const rows=ids.map(id=>this.db.prepare('SELECT * FROM private_messages WHERE id=?').get(id));
      if(rows.some(r=>!r)||new Set(rows.map(r=>r.sender.toLowerCase())).size!==1)throw new Error('INVALID_CASE_MESSAGES');
      if(rows.some(r=>r.status==='historical_archive')){
        const links=ids.map(id=>this.db.prepare('SELECT case_id FROM private_case_messages WHERE message_id=?').get(id));
        if(links.every(Boolean)&&new Set(links.map(l=>l.case_id)).size===1){this.db.exec('COMMIT');return links[0].case_id;}
        throw new Error('HISTORICAL_MAIL_LOCKED');
      }
      if(rows.some(r=>this.routing.baseline(r.account,r.mailbox)))throw new Error('ROUTING_OBSERVATION_ONLY');
      const latest=rows.sort((a,b)=>b.id-a.id)[0];
      const existing=this.db.prepare('SELECT case_id FROM private_case_messages WHERE message_id=?').get(latest.id);
      let id=existing?.case_id;
      if(!id){id=Number(this.db.prepare('INSERT INTO private_cases(case_key,title,recipient,subject) VALUES (?,?,?,?)').run('mail:'+latest.id,latest.subject,latest.sender,'Re: '+latest.subject).lastInsertRowid);}
      for(const row of rows){
        const old=this.db.prepare('SELECT case_id FROM private_case_messages WHERE message_id=?').get(row.id);
        if(old&&old.case_id!==id)throw new Error('MESSAGE_ALREADY_GROUPED');
        this.db.prepare('INSERT OR IGNORE INTO private_case_messages(case_id,message_id) VALUES (?,?)').run(id,row.id);
      }
      this.db.exec('COMMIT');return id;
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  saveBody(id,{text,complete,attachments}){
    if(typeof text!=='string'||Buffer.byteLength(text)>65536||!Array.isArray(attachments))throw new Error('INVALID_BODY');
    this.db.exec('BEGIN IMMEDIATE');try{
      const old=this.db.prepare('SELECT text,complete FROM private_bodies WHERE message_id=?').get(id);
      this.db.prepare('INSERT INTO private_bodies(message_id,text,complete,attachments_json) VALUES (?,?,?,?) ON CONFLICT(message_id) DO UPDATE SET text=excluded.text,complete=excluded.complete,attachments_json=excluded.attachments_json,fetched_at=CURRENT_TIMESTAMP').run(id,text,complete?1:0,JSON.stringify(attachments));
      if(old&&(old.text!==text||old.complete!==(complete?1:0)))this.db.prepare("UPDATE private_cases SET status=CASE WHEN status='historical_hold' THEN status ELSE 'awaiting_content' END,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE draft_body<>'' AND id IN (SELECT case_id FROM private_case_messages WHERE message_id=?)").run(id);
      this.db.prepare("INSERT INTO private_audit(message_id,action) VALUES (?,'body_read_for_review')").run(id);this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  cases(){
    return this.db.prepare('SELECT * FROM private_cases ORDER BY id').all().map(c=>({...c,messages:this.db.prepare('SELECT m.id,m.subject,m.sender,m.mail_date,b.text,b.complete,b.attachments_json FROM private_case_messages cm JOIN private_messages m ON m.id=cm.message_id LEFT JOIN private_bodies b ON b.message_id=m.id WHERE cm.case_id=? ORDER BY m.id DESC').all(c.id).map(m=>({...m,attachments:m.attachments_json?JSON.parse(m.attachments_json):[],attachments_json:undefined}))}));
  }
  saveDraft(id,{subject,body,note,revision}){
    if(typeof subject!=='string'||!subject.trim()||subject.length>1200||typeof body!=='string'||!body.trim()||body.length>8000||typeof note!=='string'||!note.trim()||note.length>2000)throw new Error('INVALID_DRAFT');
    this.db.exec('BEGIN IMMEDIATE');try{
      const c=this.db.prepare('SELECT * FROM private_cases WHERE id=?').get(id);
      if(!c||c.outcome==='non_sales'||c.revision!==revision||!['awaiting_content','pending_approval'].includes(c.status))throw new Error('STALE_DRAFT');
      const missing=this.db.prepare('SELECT count(*) AS n FROM private_case_messages cm LEFT JOIN private_bodies b ON b.message_id=cm.message_id WHERE cm.case_id=? AND (b.message_id IS NULL OR b.complete<>1)').get(id).n;
      if(missing)throw new Error('CONTENT_REVIEW_REQUIRED');
      this.db.prepare("UPDATE private_cases SET subject=?,draft_body=?,note=?,status='pending_approval',revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(subject.trim(),body.trim(),note.trim(),id);
      this.db.prepare("INSERT INTO private_audit(message_id,action) SELECT message_id,'private_draft_prepared' FROM private_case_messages WHERE case_id=?").run(id);
      this.db.exec('COMMIT');return {id,revision:revision+1,sent:false};
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  decideDraft(id,{status,note,revision}){
    const policy=this.policy();
    if(policy.mode!=='active'||!policy.sales_ready||!policy.purchasing_ready||!policy.checks_passed)throw new Error('OPERATIONS_PAUSED');
    if(!['approved','rejected'].includes(status)||typeof note!=='string'||!note.trim()||note.length>2000)throw new Error('INVALID_DECISION');
    this.db.exec('BEGIN IMMEDIATE');try{
      const c=this.db.prepare('SELECT * FROM private_cases WHERE id=?').get(id);
      if(!c||c.status!=='pending_approval'||c.revision!==revision)throw new Error('STALE_DRAFT');
      this.db.prepare('UPDATE private_cases SET status=?,note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(status,note.trim(),id);
      this.db.prepare('INSERT INTO private_audit(message_id,action) SELECT message_id,? FROM private_case_messages WHERE case_id=?').run('private_draft_'+status,id);
      this.db.exec('COMMIT');return {id,status,sent:false};
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  reclassifyPending(){
    this.db.exec('BEGIN IMMEDIATE');try{
      let changed=0;
      for(const row of this.db.prepare("SELECT id,subject,classification FROM private_messages WHERE status='pending_review'").all()){
        const classification=classifyHeader(row.subject);
        if(classification===row.classification)continue;
        this.db.prepare('UPDATE private_messages SET classification=? WHERE id=?').run(classification,row.id);
        this.db.prepare("INSERT INTO private_audit(message_id,action) VALUES (?,'header_classification_updated')").run(row.id);changed++;
      }
      this.db.exec('COMMIT');return changed;
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  close(){this.db.close();}
  lastUid(account,mailbox,validity){return this.db.prepare('SELECT last_uid FROM private_checkpoints WHERE account=? AND mailbox=? AND uid_validity=?').get(account,mailbox,validity)?.last_uid||0;}
  saveBatch({account,mailbox,validity,start,end,messages}){
    if(!account||!mailbox||!/^\d+$/.test(validity)||!positive(Number(validity))||!positive(start)||!positive(end)||start>end||!Array.isArray(messages)||messages.some(m=>!positive(m.uid)||m.uid<start||m.uid>end))throw new Error('INVALID_MAIL_BATCH');
    this.db.exec('BEGIN IMMEDIATE');
    try{
      let inserted=0,duplicates=0;
      for(const m of messages){
        const receipt=this.db.prepare('SELECT message_id FROM private_receipts WHERE account=? AND mailbox=? AND uid_validity=? AND uid=?').get(account,mailbox,validity,m.uid);
        if(receipt){duplicates++;continue;}
        const subject=clean(m.subject),sender=clean(m.from),messageId=clean(m.messageId),size=Number.isSafeInteger(m.size)&&m.size>=0?m.size:0;
        // A missing Message-ID never causes two distinct UID identities to be merged.
        const key=messageId?createHash('sha256').update(JSON.stringify([messageId,sender,subject,m.headerDate||null,size])).digest('hex'):null;
        let row=key?this.db.prepare('SELECT id FROM private_messages WHERE account=? AND mailbox=? AND dedup_key=?').get(account,mailbox,key):null;
        if(row){duplicates++;}else{
          const category=classifyHeader(subject);
          const result=this.db.prepare('INSERT INTO private_messages(account,mailbox,dedup_key,message_id,sender,subject,mail_date,date_source,size,classification) VALUES (?,?,?,?,?,?,?,?,?,?)').run(account,mailbox,key,messageId,sender,subject,m.date||null,m.dateSource||null,size,category);
          row={id:Number(result.lastInsertRowid)};inserted++;
          this.db.prepare("INSERT INTO private_audit(message_id,action) VALUES (?,'imported_headers_pending_review')").run(row.id);
        }
        this.db.prepare('INSERT INTO private_receipts(account,mailbox,uid_validity,uid,message_id) VALUES (?,?,?,?,?)').run(account,mailbox,validity,m.uid,row.id);
        this.routing.record({messageId:row.id,account,mailbox,validity,uid:m.uid,internalDate:m.internalDate,from:m.from,subject:m.subject,referenceIds:m.referenceIds||[],referencesValid:m.referencesValid!==false},this.policy());
      }
      this.db.prepare('INSERT INTO private_checkpoints(account,mailbox,uid_validity,last_uid) VALUES (?,?,?,?) ON CONFLICT(account,mailbox,uid_validity) DO UPDATE SET last_uid=max(last_uid,excluded.last_uid)').run(account,mailbox,validity,end);
      this.db.exec('COMMIT');return {inserted,duplicates};
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  list(before=Number.MAX_SAFE_INTEGER){
    if(!Number.isSafeInteger(before)||before<1)throw new Error('INVALID_CURSOR');
    const items=this.db.prepare('SELECT * FROM private_messages WHERE id<? ORDER BY id DESC LIMIT 100').all(before);
    return {items,total:this.db.prepare('SELECT count(*) AS n FROM private_messages').get().n,nextCursor:items.length===100?items.at(-1).id:null,sendingEnabled:false};
  }
}
