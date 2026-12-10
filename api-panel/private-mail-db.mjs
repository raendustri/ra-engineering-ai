import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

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
