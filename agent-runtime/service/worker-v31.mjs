import {randomUUID} from "node:crypto";
import {loadRegistry,directive} from "./registry.mjs";
import {validate} from "./schema.mjs";

const safeId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(v)?v:null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function mock(agent,payload){
  const input=JSON.parse(payload.input),phase=payload.metadata.phase,task=input.task??"",round=Number(payload.metadata.round);
  if(["DIRECT","PRIMARY"].includes(phase)){
    if(task.includes("MOCK_FAIL_"+agent))throw Error("HTTP_429");
    if(task.includes("MOCK_EXIT_"+agent))process.exit(9);
    if(task.includes("MOCK_TIMEOUT_"+agent))await sleep(2500);
    if(task.includes("MOCK_PARALLEL"))await sleep(150);
  }
  let result;
  if(phase==="PLAN"){
    const ids=input.required_agents?.length?input.required_agents:task.includes("MOCK_SINGLE")?["C"]:["C","F"];
    result={assignments:ids.map(a=>({agent_id:a,objective:"Mock objective "+a,depends_on:task.includes("MOCK_CYCLE")?(a==="C"?["F"]:a==="F"?["C"]:[]):task.includes("MOCK_DAG")&&a==="F"&&ids.includes("C")?["C"]:[]})),rationale:"Synthetic plan only"};
  }else if(phase==="DIRECT"||phase==="PRIMARY"){
    result={summary:"Mock review "+agent,findings:["Shared mock finding","Mock finding "+agent],evidence:["Synthetic fixture; predecessor IDs "+(input.predecessors??[]).map(x=>x.agent_id).join(",")],limitations:["No external execution"],counterexamples:["Synthetic counterexample"],self_qc:{status:"PASS",issues:[]}};
  }else if(phase==="QC1"||phase==="QC2"){
    const verdict=task.includes("MOCK_BLOCKED")?"BLOCKED":task.includes("MOCK_REWORK")&&round===1&&agent==="C"?"REWORK":"READY";
    result={verdict,findings:["Mock "+phase+" by "+agent],conflicts:verdict==="REWORK"?["Synthetic conflict"]:[],missing:verdict==="BLOCKED"?["External evidence"]:[]};
  }else{
    result={summary:"Mock synthesis",agent_ids:input.agent_ids,findings:["Synthetic integration"],conflicts:[],unresolved:[],limitations:["No external execution"]};
  }
  const id=task.includes("MOCK_DUPLICATE")&&phase==="PRIMARY"?"mock-duplicate":"mock-"+randomUUID();
  const text=task.includes("MOCK_BAD_JSON_"+agent)&&["PRIMARY","DIRECT"].includes(phase)?"not JSON":JSON.stringify(result);
  return {response:{id,model:"mock",status:"completed",usage:{input_tokens:40,output_tokens:30,total_tokens:70},output:[{type:"message",role:"assistant",content:[{type:"output_text",text}]}]},providerRequestId:null};
}

export async function runV31Worker(agent,payload){
  const m=payload?.metadata??{}, phase=m.phase;
  const phases=agent==="H"?["PLAN","QC2","SYNTHESIS"]:["DIRECT","PRIMARY","QC1","QC2","COLLAB_SYNTHESIS"];
  if(m.agent!==agent||m.protocol!=="3.1"||!phases.includes(phase)||typeof payload.model!=="string"||!payload.model||
     payload.store!==false||!Number.isInteger(payload.max_output_tokens)||payload.max_output_tokens<64||payload.max_output_tokens>1800||
     typeof payload.input!=="string"||typeof payload.instructions!=="string"||Object.keys(payload).some(k=>!["model","instructions","input","store","max_output_tokens","metadata"].includes(k)))throw Error("WRONG_AGENT_OR_PAYLOAD");
  const r=await loadRegistry();
  const d=directive(r,agent,m.project,m.execution_mode,phase);
  if(m.directive_version!==d.version||m.directive_hash!==d.hash||payload.instructions!==d.instructions)throw Error("DIRECTIVE_HASH_MISMATCH");
  try{
    const input=JSON.parse(payload.input);validate(d.inputSchema,input);
    if(["DIRECT","PRIMARY"].includes(phase)&&input.assignment.agent_id!==agent||phase==="QC1"&&input.target_agent_id!==agent||phase==="QC2"&&input.target_agent_id===agent||phase==="COLLAB_SYNTHESIS"&&!input.agent_ids.includes(agent))throw Error("PHASE_AGENT_MISMATCH");
  }catch{throw Error("INVALID_PHASE_INPUT")}
  if(process.env.ARI_INTERNAL_TEST==="1")return mock(agent,payload);
  const key=process.env.OPENAI_API_KEY;
  if(!key||key!==key.trim())throw Error("WORKER_FAILED");
  let requestId=null;
  try{
    const response=await fetch("https://api.openai.com/v1/responses",{
      method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(90000)
    });
    requestId=safeId(response.headers.get("x-request-id"));
    if(!response.ok)throw Object.assign(Error("HTTP_"+response.status),{providerRequestId:requestId});
    return {response:await response.json(),providerRequestId:requestId};
  }catch(e){
    const code=/^HTTP_[0-9]{3}$/.test(e?.message)?e.message:e?.name==="TimeoutError"||e?.name==="AbortError"?"TIMEOUT":"NETWORK_ERROR";
    throw Object.assign(Error(code),{providerRequestId:requestId});
  }
}
