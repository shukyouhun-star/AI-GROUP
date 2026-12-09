import {randomUUID} from "node:crypto";
import {makeTransport} from "../runtime.mjs";
import {runV31Worker} from "./worker-v31.mjs";

// One IPC request per child process. No inbound public network listener or shell.
export function startWorker(agent){
  if(!/^[A-H]$/.test(agent)||!process.send)throw Error("IPC_REQUIRED");
  process.once("message",async payload=>{
    try{
      if(payload?.metadata?.protocol==="3.1"){
        const result=await runV31Worker(agent,payload);
        process.send({ok:true,...result},()=>{if(process.connected)process.disconnect()});
        return;
      }
      if(payload?.metadata?.agent!==agent||typeof payload.model!=="string"||
         payload.store!==false||payload.max_output_tokens!==1800||
         typeof payload.instructions!=="string"||typeof payload.input!=="string"||
         !["DIRECT","PRIMARY","QC2","SYNTHESIS"].includes(payload.metadata.phase)||
         (agent==="H")!==(payload.metadata.phase==="SYNTHESIS"))throw Error("WRONG_AGENT_OR_PAYLOAD");
      let response;
      if(process.env.ARI_INTERNAL_TEST==="1"){
        if(payload.input==="TEST_FAIL_"+agent)throw Error("HTTP_429");
        const input=payload.metadata.phase==="QC2"?JSON.parse(payload.input):null;
        const text=input?JSON.stringify({verdict:"READY",findings:"mock QC "+agent,issues:input.issues.map(i=>({id:i.id,verdict:"READY",reason:"mock"}))}):"mock #"+agent+" pid="+process.pid;
        response={id:"mock-"+randomUUID(),status:"completed",output:[{type:"message",role:"assistant",content:[{type:"output_text",text}]}]};
      }else{
        response=await makeTransport(process.env.OPENAI_API_KEY)(payload);
      }
      process.send({ok:true,response},()=>process.disconnect());
    }catch(e){
      const error=/^(WRONG_AGENT_OR_PAYLOAD|HTTP_[0-9]{3}|TIMEOUT|NETWORK_ERROR|DIRECTIVE_HASH_MISMATCH|DIRECTIVE_CONTEXT_INVALID|INVALID_PHASE_INPUT|WORKER_FAILED)$/.test(e?.message)?e.message:"WORKER_FAILED";
      process.send({ok:false,error,providerRequestId:e?.providerRequestId??null},()=>{if(process.connected)process.disconnect()});
    }
  });
}
