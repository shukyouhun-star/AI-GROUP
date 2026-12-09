import {fork} from "node:child_process";
import {fileURLToPath} from "node:url";

// Trusted dispatcher only. Payloads never select executable paths.
export function processTransport({test=false,key=""}={}){
  return payload=>new Promise((resolve,reject)=>{
    const agent=payload?.metadata?.agent;
    if(typeof agent!=="string"||!(/^[A-H]$/).test(agent))return reject(Error("WRONG_AGENT_OR_PAYLOAD"));
    const file=fileURLToPath(new URL("./workers/"+agent+".mjs",import.meta.url));
    const child=fork(file,[],{execArgv:[],stdio:["ignore","ignore","ignore","ipc"],env:test?{ARI_INTERNAL_TEST:"1"}:{OPENAI_API_KEY:key}});
    let settled=false;
    const finish=(err,value)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      if(child.connected)child.disconnect();
      if(child.exitCode===null)child.kill();
      err?reject(Error(err)):resolve(value);
    };
    const timer=setTimeout(()=>finish("TIMEOUT"),95000);
    child.once("error",()=>finish("WORKER_FAILED"));
    child.once("exit",()=>finish("WORKER_EXITED"));
    child.once("message",m=>m?.ok===true?finish(null,m.response):finish(typeof m?.error==="string"?m.error:"WORKER_FAILED"));
    child.send(payload,err=>{if(err)finish("WORKER_FAILED")});
  });
}
