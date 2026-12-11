// Read-only operational summary. No mailbox connection, readiness write or execution path.
export function privateControl(store){
 const db=store.db,policy=store.policy();
 const count=sql=>db.prepare(sql).get().n;
 return {mode:'observation_only',liveEnabled:false,sendingEnabled:false,purchasingEnabled:false,
  policy,service:{automaticIntake:false,sessionMinutes:20},
  queue:{total:count('SELECT count(*) AS n FROM private_mail_routes'),held:count("SELECT count(*) AS n FROM private_mail_routes WHERE route='hold'"),quarantined:count("SELECT count(*) AS n FROM private_mail_routes WHERE route='quarantine'"),historicalReplies:count("SELECT count(*) AS n FROM private_mail_routes WHERE route='historical_archive'"),manualReview:count("SELECT count(*) AS n FROM private_mail_routes WHERE suggested_agent='manual_review' AND route NOT IN ('historical_archive','quarantine')")},
  history:{excludedMessages:count("SELECT count(*) AS n FROM private_messages WHERE status='historical_archive'"),heldCases:count("SELECT count(*) AS n FROM private_cases WHERE status='historical_hold'")},
  readiness:[
   {key:'boundary',label:'Gerçek hesap gözlem başlangıcı',state:count('SELECT count(*) AS n FROM private_route_baselines')?'recorded':'pending'},
   {key:'new_mail',label:'Başlangıç sonrası gerçek mail kabulü',state:'pending'},
   {key:'supplier_costs',label:'Gerçek tedarikçi ve maliyet kabulü',state:'pending'},
   {key:'operations',label:'Yetki, sürekli servis, alarm ve düzenli yedekleme',state:'pending'},
   {key:'joint_acceptance',label:'İki ajan için birlikte kullanıcı kabulü',state:'pending'}],
  audit:{entries:count('SELECT count(*) AS n FROM private_audit')},
  warning:policy.mode!=='study_only'||policy.sales_ready||policy.purchasing_ready||policy.checks_passed?'Politika işaretleri gözlem beklentisiyle uyuşmuyor; işlem kilitleri kapalı kalır.':null};
}
