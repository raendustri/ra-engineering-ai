import {backup,DatabaseSync} from 'node:sqlite';
import {mkdir,mkdtemp,readFile,writeFile,unlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';

function inspect(file){
  const db=new DatabaseSync(file,{readOnly:true});try{
    const integrity=db.prepare('PRAGMA integrity_check').all();
    if(integrity.length!==1||Object.values(integrity[0])[0]!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('SNAPSHOT_INTEGRITY_FAILED');
    return true;
  }finally{db.close();}
}
// Creates a new directory and verifies a separate restore. Never replaces the source DB.
export async function createVerifiedSnapshot(sourceDb,parent){
  await mkdir(parent,{recursive:true,mode:0o700});
  const folder=await mkdtemp(path.join(parent,'snapshot-')),file=path.join(folder,'backup.sqlite'),restored=path.join(folder,'restore-check.sqlite');
  await backup(sourceDb,file);inspect(file);
  const copy=new DatabaseSync(file,{readOnly:true});try{await backup(copy,restored);}finally{copy.close();}
  inspect(restored);await unlink(restored);
  const digest=createHash('sha256').update(await readFile(file)).digest('hex');
  const manifest={createdAt:new Date().toISOString(),sha256:digest,integrity:'ok',restoreVerified:true,replacesLiveDatabase:false};
  await writeFile(path.join(folder,'manifest.json'),JSON.stringify(manifest,null,2),{encoding:'utf8',flag:'wx',mode:0o600});
  return {folder,file,...manifest};
}
