import tls from 'node:tls';
import {pathToFileURL} from 'node:url';

// TLS handshake only. No LOGIN, AUTH, mailbox access or SMTP commands.
export function probeTLS(port,{connect=tls.connect,timeoutMs=8000}={}){
  if(![993,465].includes(port))throw new Error('Yalnızca IMAP 993 / SMTP 465');
  return new Promise(resolve=>{
    let done=false,socket;
    const finish=result=>{if(done)return;done=true;clearTimeout(timer);socket?.destroy();resolve({host:'raendustri.com',port,...result});};
    const timer=setTimeout(()=>finish({ok:false,error:'TIMEOUT'}),timeoutMs);
    try{
      socket=connect({host:'raendustri.com',port,servername:'raendustri.com',rejectUnauthorized:true,minVersion:'TLSv1.2'});
      socket.once('secureConnect',()=>finish(socket.authorized?{ok:true,protocol:socket.getProtocol()}:{ok:false,error:'CERTIFICATE_NOT_AUTHORIZED'}));
      socket.once('error',e=>finish({ok:false,error:typeof e.code==='string'?e.code:'CONNECTION_FAILED'}));
      socket.once('close',()=>finish({ok:false,error:'CONNECTION_CLOSED'}));
    }catch{finish({ok:false,error:'CONNECTION_FAILED'});}
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const results=await Promise.all([probeTLS(993),probeTLS(465)]);
  console.log(JSON.stringify({checkedAt:new Date().toISOString(),scope:'TLS only; no authentication or mail access',results},null,2));
  if(results.some(r=>!r.ok))process.exitCode=1;
}
