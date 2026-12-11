// Pure readiness planning: no activation, mailbox write, message send or case creation.
export function evaluateMailBoundary(message,boundary,policy){
  const validUid=v=>Number.isSafeInteger(v)&&v>0&&v<=4294967295;
  if(!message||!validUid(message.uid)||!message.account||!message.mailbox||!/^\d+$/.test(String(message.uidValidity)))return {route:'quarantine',reason:'invalid_identity'};
  if(!boundary||!boundary.activatedAt)return {route:'hold',reason:'no_activation_boundary'};
  if(message.account!==boundary.account||message.mailbox!==boundary.mailbox)return {route:'quarantine',reason:'wrong_mailbox'};
  if(String(message.uidValidity)!==String(boundary.uidValidity))return {route:'quarantine',reason:'uid_validity_changed'};
  if(!Number.isSafeInteger(boundary.lastHistoricalUid)||boundary.lastHistoricalUid<0||boundary.lastHistoricalUid>4294967295)return {route:'quarantine',reason:'invalid_boundary'};
  if(message.uid<=boundary.lastHistoricalUid)return {route:'historical_archive',reason:'before_uid_boundary'};
  // INTERNALDATE is required; an email's user-controlled Date header is not used.
  const arrival=Date.parse(message.internalDate),activation=Date.parse(boundary.activatedAt);
  if(!Number.isFinite(arrival)||!Number.isFinite(activation))return {route:'quarantine',reason:'missing_server_time'};
  if(arrival<activation)return {route:'historical_archive',reason:'old_server_arrival'};
  if(boundary.kind==='observation')return {route:'hold',reason:'observation_only'};
  if(policy?.mode!=='active'||policy.sales_ready!==1||policy.purchasing_ready!==1||policy.checks_passed!==1)return {route:'hold',reason:'joint_readiness_required'};
  return {route:'new_review_only',reason:'new_mail_after_explicit_boundary'};
}
