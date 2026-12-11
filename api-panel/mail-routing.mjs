import {evaluateMailBoundary} from './mail-intake-boundary.mjs';

const normalize=v=>String(v||'').replace(/^(?:(?:re|fw|fwd|ynt)\s*:\s*)+/i,'').normalize('NFKD').replace(/\p{M}/gu,'').replace(/ı/g,'i').toLowerCase().replace(/[‐‑–—]/g,'-').replace(/\s+/g,' ').trim();
const email=v=>typeof v==='string'&&v.length<=254&&/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(v);
const uid=v=>Number.isSafeInteger(v)&&v>=0&&v<=4294967295;
export function referenceIds(inReplyTo,headers){
  if(inReplyTo!=null&&(typeof inReplyTo!=='string'||inReplyTo.length>2000))return {valid:false,ids:[]};
  if(headers&&(!Buffer.isBuffer(headers)||headers.length>16384))return {valid:false,ids:[]};
  const text=(headers||Buffer.alloc(0)).toString('utf8').replace(/\r?\n[ \t]+/g,' ');
  const values=[String(inReplyTo||'').slice(0,2000),...(text.match(/^references:[^\r\n]*/gim)||[])];
  const ids=[...new Set(values.flatMap(v=>v.match(/<[^<>\s]{1,998}>/g)||[]))];
  return {valid:ids.length<=30,ids:ids.slice(-30)};
}
export class MailRouting{
  constructor(db){this.db=db;db.exec(`CREATE TABLE IF NOT EXISTS private_route_baselines(account TEXT NOT NULL,mailbox TEXT NOT NULL,uid_validity TEXT NOT NULL,last_uid INTEGER NOT NULL,observed_at TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind='observation'),PRIMARY KEY(account,mailbox));
    CREATE TABLE IF NOT EXISTS private_contacts(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,role TEXT NOT NULL CHECK(role IN ('customer','supplier','both')),verified INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS private_mail_routes(id INTEGER PRIMARY KEY,message_id INTEGER NOT NULL REFERENCES private_messages(id),account TEXT NOT NULL,mailbox TEXT NOT NULL,uid_validity TEXT NOT NULL,uid INTEGER NOT NULL,route TEXT NOT NULL,reason TEXT NOT NULL,suggested_agent TEXT NOT NULL,internal_date TEXT,reference_ids_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(account,mailbox,uid_validity,uid));`);}
  observe({account,mailbox,validity,lastUid,observedAt}){
    if(!account||!mailbox||!/^\d+$/.test(validity)||!uid(Number(validity))||Number(validity)<1||!uid(lastUid)||!Number.isFinite(Date.parse(observedAt)))throw new Error('INVALID_OBSERVATION');
    this.db.prepare("INSERT OR IGNORE INTO private_route_baselines VALUES (?,?,?,?,?,'observation')").run(account,mailbox,validity,lastUid,observedAt);
    return this.baseline(account,mailbox);
  }
  baseline(account,mailbox){return this.db.prepare('SELECT * FROM private_route_baselines WHERE account=? AND mailbox=?').get(account,mailbox)||null;}
  registerContact({name,address,role,verified=false,note}){
    if(typeof name!=='string'||!name.trim()||name.length>200||!email(address)||!['customer','supplier','both'].includes(role)||typeof verified!=='boolean'||typeof note!=='string'||!note.trim()||note.length>1000)throw new Error('INVALID_CONTACT');
    this.db.prepare('INSERT INTO private_contacts(name,email,role,verified,note) VALUES (?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role,verified=excluded.verified,note=excluded.note').run(name.trim(),address.toLowerCase(),role,verified?1:0,note.trim());
  }
  suggest(sender,subject){
    const s=normalize(subject);
    if(/fatura|e-fatura|banka|sifre|password|abonelik|haftalik finans/.test(s))return 'non_sales_review';
    if(!email(sender))return 'manual_review';
    const contact=this.db.prepare('SELECT role,verified FROM private_contacts WHERE email=?').get(sender.toLowerCase());
    if(!contact?.verified||contact.role==='both')return 'manual_review';
    if(!/teklif|fiyat|rfq|quotation|quote|termin|stok/.test(s))return 'manual_review';
    if(contact.role==='supplier'&&/talebi|rica|request/.test(s))return 'manual_review';
    return contact.role==='supplier'?'purchasing_review':'sales_review';
  }
  record({messageId,account,mailbox,validity,uid:mailUid,internalDate,from,subject,referenceIds=[],referencesValid=true},policy){
    const old=this.db.prepare('SELECT id FROM private_mail_routes WHERE account=? AND mailbox=? AND uid_validity=? AND uid=?').get(account,mailbox,validity,mailUid);if(old)return {duplicate:true};
    const source=this.db.prepare('SELECT status FROM private_messages WHERE id=?').get(messageId);if(!source)throw new Error('ROUTE_MESSAGE_MISSING');
    const b=this.baseline(account,mailbox),boundary=b?{account:b.account,mailbox:b.mailbox,uidValidity:b.uid_validity,lastHistoricalUid:b.last_uid,activatedAt:b.observed_at,kind:b.kind}:null;
    const refs=Array.isArray(referenceIds)&&referenceIds.length<=30&&referenceIds.every(ref=>typeof ref==='string'&&/^<[^<>\s]{1,998}>$/.test(ref))?referenceIds:[];
    if(refs!==referenceIds)referencesValid=false;
    const serverDate=typeof internalDate==='string'&&internalDate.length<=100&&Number.isFinite(Date.parse(internalDate))?internalDate:null;
    let decision=evaluateMailBoundary({account,mailbox,uidValidity:validity,uid:mailUid,internalDate:serverDate},boundary,policy);
    if(source.status==='historical_archive')decision={route:'historical_archive',reason:'existing_historical_message'};
    if(!referencesValid)decision={route:'quarantine',reason:'invalid_thread_metadata'};
    for(const ref of refs){
      const incoming=this.db.prepare("SELECT id FROM private_messages WHERE account=? AND mailbox=? AND message_id=? AND status='historical_archive'").get(account,mailbox,ref);
      const sent=this.db.prepare("SELECT s.id FROM private_sent s JOIN private_sent_cases sc ON sc.sent_id=s.id JOIN private_cases c ON c.id=sc.case_id WHERE s.message_id=? AND c.status IN ('historical_hold','not_applicable')").get(ref);
      if(incoming||sent){decision={route:'historical_archive',reason:'reply_to_historical_thread'};break;}
    }
    if(!['historical_archive','quarantine'].includes(decision.route)&&email(from)){
      const possible=this.db.prepare("SELECT title FROM private_cases WHERE lower(recipient)=? AND status IN ('historical_hold','not_applicable')").all(from.toLowerCase()).some(c=>normalize(c.title)===normalize(subject));
      if(possible)decision={route:'quarantine',reason:'possible_historical_thread'};
    }
    const suggested=this.suggest(from,subject);
    this.db.prepare('INSERT INTO private_mail_routes(message_id,account,mailbox,uid_validity,uid,route,reason,suggested_agent,internal_date,reference_ids_json) VALUES (?,?,?,?,?,?,?,?,?,?)').run(messageId,account,mailbox,validity,mailUid,decision.route,decision.reason,suggested,serverDate,JSON.stringify(refs));
    return {duplicate:false,...decision,suggestedAgent:suggested};
  }
  snapshot(){return {mode:'observation_only',liveEnabled:false,sendingEnabled:false,baselines:this.db.prepare('SELECT * FROM private_route_baselines').all(),totals:this.db.prepare('SELECT route,count(*) AS count FROM private_mail_routes GROUP BY route').all(),items:this.db.prepare('SELECT r.*,m.subject,m.sender FROM private_mail_routes r JOIN private_messages m ON m.id=r.message_id ORDER BY r.id DESC LIMIT 100').all(),contacts:this.db.prepare('SELECT name,email,role,verified,note FROM private_contacts ORDER BY id').all()};}
}
