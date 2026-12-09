import {fork} from "node:child_process";
import {fileURLToPath} from "node:url";

// Legacy callers receive the provider response; v3.1 callers opt into IPC receipts.
export function processTransport({test=false,key="",withReceipt=false,timeoutMs=95000}={}){
  if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>95000)throw Error("INVALID_TIMEOUT");
  return payload=>new Promise((resolve,reject)=>{
    const agent=payload?.metadata?.agent;
    if(typeof agent!=="string"||!(/^[A-H]$/).test(agent))return reject(Error("WRONG_AGENT_OR_PAYLOAD"));
    const file=fileURLToPath(new URL("./workers/"+agent+".mjs",import.meta.url));
    let child;
    try{child=fork(file,[],{execArgv:[],stdio:["ignore","ignore","ignore","ipc"],env:test?{ARI_INTERNAL_TEST:"1"}:{OPENAI_API_KEY:key}})}
    catch{return reject(Error("WORKER_FAILED"))}
    let settled=false;
    const finish=(err,value,providerRequestId=null)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      if(child.connected){try{child.disconnect()}catch{}}
      if(child.exitCode===null){try{child.kill()}catch{}}
      const receipt={processId:child.pid??null,providerRequestId};
      err?reject(Object.assign(Error(err),receipt)):resolve(withReceipt?{response:value,...receipt}:value);
    };
    const timer=setTimeout(()=>finish("TIMEOUT"),timeoutMs);
    child.on("error",()=>finish("WORKER_FAILED"));
    child.once("exit",()=>finish("WORKER_EXITED"));
    child.once("message",m=>m?.ok===true?finish(null,m.response,m.providerRequestId??null):finish(typeof m?.error==="string"?m.error:"WORKER_FAILED",null,m?.providerRequestId??null));
    try{child.send(payload,err=>{if(err)finish("WORKER_FAILED")})}catch{finish("WORKER_FAILED")}
  });
}
