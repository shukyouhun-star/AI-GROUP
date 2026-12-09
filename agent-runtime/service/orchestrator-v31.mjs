import {randomUUID} from "node:crypto";
import {validate} from "./schema.mjs";
import {directive,sha256} from "./registry.mjs";
import {processTransport} from "./process-transport.mjs";

const agents=[..."ABCDEFG"];
const all=new Set(agents);
const statuses=["PASS","PARTIAL","FAIL","BLOCKED"];
const fail=code=>{throw Error(code)};
export const canonical=v=>Array.isArray(v)?"["+v.map(canonical).join(",")+"]":v&&typeof v==="object"?"{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}":JSON.stringify(v);
export const requestHash=v=>sha256(canonical(v));
const same=(a,b)=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
export function dag(assignments,expected=null){
  const ids=assignments.map(x=>x.agent_id);
  if(!ids.length||ids.length>7||new Set(ids).size!==ids.length||ids.some(x=>!all.has(x))||expected&&!same(ids,expected))fail("INVALID_AGENT_PLAN");
  for(const x of assignments){
    if(!Array.isArray(x.depends_on)||new Set(x.depends_on).size!==x.depends_on.length||x.depends_on.some(y=>y===x.agent_id||!ids.includes(y)))fail("INVALID_DEPENDENCY");
  }
  const done=new Set(),layers=[];
  while(done.size<ids.length){
    const layer=assignments.filter(x=>!done.has(x.agent_id)&&x.depends_on.every(y=>done.has(y)));
    if(!layer.length)fail("DEPENDENCY_CYCLE");
    layers.push(layer);layer.forEach(x=>done.add(x.agent_id));
  }
  return layers;
}
export function normalizeRequest(raw,registry){
  validate("request",raw);
  if(!raw.task.trim()||!Object.hasOwn(registry.projects,raw.project))fail("INVALID_TASK_OR_PROJECT");
  const command=raw.command??"#H",full=command==="#ALL"||command==="#A~#G";
  const orchestrated=full||command==="#H";
  const selected=orchestrated?(full?agents.slice():[]):command.split(",").map(x=>x.trim().slice(1));
  if(!orchestrated&&new Set(selected).size!==selected.length)fail("DUPLICATE_AGENT");
  const execution_mode=orchestrated?"ORCHESTRATION":selected.length===1?"DIRECT":"SELECTIVE";
  if(raw.dependencies!==undefined&&execution_mode!=="SELECTIVE")fail("DEPENDENCIES_REQUIRE_SELECTIVE");
  const deps=raw.dependencies??[];
  if(new Set(deps.map(x=>x.agent_id)).size!==deps.length||deps.some(x=>!selected.includes(x.agent_id)))fail("INVALID_DEPENDENCY");
  const assignments=orchestrated?[]:selected.map(a=>({agent_id:a,objective:"Perform assigned specialist review of the task.",depends_on:deps.find(x=>x.agent_id===a)?.depends_on??[]}));
  if(!orchestrated)dag(assignments,selected);
  const b=raw.budget??{},rounds=b.max_rounds??1;
  if(execution_mode==="DIRECT"&&rounds!==1)fail("DIRECT_REQUIRES_ONE_ROUND");
  const count=execution_mode==="DIRECT"?1:execution_mode==="SELECTIVE"?selected.length*3*rounds+1:21*rounds+2;
  const max_requests=b.max_requests??count, per=b.max_output_tokens_per_call??1800;
  const budget={max_requests,max_output_tokens_per_call:per,max_total_output_tokens:b.max_total_output_tokens??max_requests*per,max_input_bytes_per_call:b.max_input_bytes_per_call??98304,max_total_input_bytes:b.max_total_input_bytes??Math.min(max_requests*98304,4325376),timeout_ms:b.timeout_ms??95000,max_rounds:rounds,max_cost_usd:b.max_cost_usd??null};
  return {task_id:raw.task_id,command,task:raw.task,project:raw.project,authorize:true,execution_mode,required_agents:selected,assignments,budget};
}
export function newRun(request,registry,test,instanceId,model){
  return {version:"3.1.0",task_id:request.task_id,trace_id:randomUUID(),owner_instance_id:instanceId,request_hash:requestHash(request),request,mode:test?"test":"live",execution_mode:request.execution_mode,project:request.project,registry_hash:registry.hash,directive_version:registry.version,model_id:model,started_at:new Date().toISOString(),finished_at:null,execution_status:"RUNNING",validation_status:"BLOCKED",review_status:"BLOCKED",release_status:"BLOCKED",error_code:null,error_reason:null,plan:null,rounds:[],executions:[],budget_used:{requests_reserved:0,input_bytes_reserved:0,output_tokens_reserved:0,reported_input_tokens:0,reported_output_tokens:0,reported_total_tokens:0,usage_records:0},final_report:null,final_gate:null};
}
const reasons={
  HTTP_401:"Provider rejected API authentication. Verify the environment and secret; no automatic retry.",
  HTTP_403:"Provider denied access. Verify API project, model permissions and policy.",
  HTTP_404:"Provider resource or model unavailable. Verify exact model ID and access.",
  HTTP_429:"Provider rate limit or quota rejection; no automatic retry.",
  TIMEOUT:"Worker or upstream request exceeded its deadline; provider may still have processed it.",
  WORKER_EXITED:"Worker process exited before producing a receipt.",
  WORKER_FAILED:"Worker could not produce an authenticated response.",
  NETWORK_ERROR:"Network or provider response decoding failed.",
  BUDGET_LIMIT:"The next complete wave would exceed the configured request, byte or output-token reservation limit.",
  CURRENCY_CAP_UNVERIFIED:"Confirmed currency charging is not available to this service; refusing a requested monetary hard cap.",
  DIRECTIVE_HASH_MISMATCH:"Worker registry or directives differ from gateway.",
  DUPLICATE_RESPONSE_ID:"Repeated provider response identifier detected.",
  INCOMPLETE_RESPONSE:"Provider response was not completed or was empty.",
  INVALID_OUTPUT:"Response did not conform to the phase JSON Schema.",
  INVALID_PHASE_INPUT:"Internal specialist request did not conform to the phase input schema.",
  RECEIPT_INCOMPLETE:"Live response lacks provider request ID, resolved model or token usage.",
  TOKEN_CAP_EXCEEDED:"Provider reported output tokens above the configured cap.",
  INVALID_AGENT_PLAN:"Planner selected missing, duplicate or unauthorized specialists.",
  INVALID_DEPENDENCY:"Dependency references an unavailable or identical specialist.",
  DEPENDENCY_CYCLE:"The dependency graph contains a cycle.",
  SYNTHESIS_COVERAGE:"Synthesis did not account for exactly the specialist participants.",
  PERSIST_FAILED:"Private receipt could not be persisted. Reconcile manually before resubmitting."
};
const safeCode=e=>{const s=e?.message??"";return Object.hasOwn(reasons,s)||/^HTTP_[1-5][0-9]{2}$/.test(s)?s:s.startsWith("SCHEMA_INVALID:")?"INVALID_OUTPUT":"WORKER_FAILED"};
const classify=code=>code==="RECEIPT_INCOMPLETE"?"PARTIAL":/^(HTTP_|TIMEOUT$|NETWORK_ERROR$|BUDGET_LIMIT$|CURRENCY_CAP_UNVERIFIED$|PERSIST_FAILED$)/.test(code)?"BLOCKED":"FAIL";
const safeId=v=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,200}$/.test(v)?v:null;
const usageOf=r=>{
  const u=r?.usage;
  return u&&["input_tokens","output_tokens","total_tokens"].every(k=>Number.isSafeInteger(u[k])&&u[k]>=0)?{input_tokens:u.input_tokens,output_tokens:u.output_tokens,total_tokens:u.total_tokens}:null;
};
function readOutput(response,schema){
  if(response?.status!=="completed"||!safeId(response.id))fail("INCOMPLETE_RESPONSE");
  const text=(response.output??[]).filter(x=>x?.type==="message"&&x.role==="assistant").flatMap(x=>x.content??[]).filter(x=>x?.type==="output_text"&&typeof x.text==="string").map(x=>x.text).join("\n").trim();
  if(!text||Buffer.byteLength(text)>131072)fail("INCOMPLETE_RESPONSE");
  let data;try{data=JSON.parse(text);validate(schema,data)}catch{fail("INVALID_OUTPUT")}
  return data;
}
const recIds=rs=>rs.map(r=>r.execution_id);
const usable=rs=>rs.length>0&&rs.every(r=>r.validation_status==="PASS");
function integrate(primary,qc1,qc2,synthesis=null){
  const seen=new Map();
  for(const p of primary)for(const text of p.output?.findings??[]){
    const k=text.trim().replace(/\s+/g," ").toLowerCase();
    if(!seen.has(k))seen.set(k,{text,agent_ids:[],source_execution_ids:[]});
    const row=seen.get(k);if(!row.agent_ids.includes(p.agent_id))row.agent_ids.push(p.agent_id);
    if(!row.source_execution_ids.includes(p.execution_id))row.source_execution_ids.push(p.execution_id);
  }
  const flags=(key)=>[...qc1,...qc2].flatMap(r=>(r.output?.[key]??[]).map(text=>({text,reviewer:r.agent_id,target:r.input.target_agent_id??r.agent_id,execution_id:r.execution_id})));
  return {agent_ids:primary.map(x=>x.agent_id),findings:[...seen.values()],conflicts:flags("conflicts"),missing:flags("missing"),self_qc:primary.map(r=>({agent_id:r.agent_id,status:r.output?.self_qc?.status??"BLOCKED",issues:r.output?.self_qc?.issues??[]})),review_sources:[...primary,...qc1,...qc2].map(r=>r.execution_id),synthesis:synthesis?.output??null,synthesis_execution_id:synthesis?.execution_id??null,limitations:["Exact-text duplicates are merged; semantic conflicts are reviewer-reported, not independently proven.","Model review does not establish external execution, factual correctness or production approval."]};
}
export async function executeV31({state,registry,test,key,checkpoint,transportFactory=processTransport}){
  const req=state.request,b=req.budget,usedIds=new Set(),used=state.budget_used;
  const transport=transportFactory({test,key,withReceipt:true,timeoutMs:b.timeout_ms});
  const save=async()=>{try{await checkpoint(state)}catch{fail("PERSIST_FAILED")}};
  async function wave(specs){
    const prepared=specs.map(spec=>{
      const d=directive(registry,spec.agent,req.project,req.execution_mode,spec.phase);
      try{validate(d.inputSchema,spec.input)}catch{fail("INVALID_PHASE_INPUT")}
      const payload={model:state.model_id,instructions:d.instructions,input:JSON.stringify(spec.input),store:false,max_output_tokens:b.max_output_tokens_per_call,metadata:{protocol:"3.1",agent:spec.agent,phase:spec.phase,session:state.trace_id,project:req.project,execution_mode:req.execution_mode,directive_hash:d.hash,directive_version:d.version,round:String(spec.round)}};
      return {spec,d,payload,bytes:Buffer.byteLength(JSON.stringify(payload))};
    });
    const sum=prepared.reduce((a,p)=>a+p.bytes,0),n=prepared.length;
    if(!n||prepared.some(p=>p.bytes>b.max_input_bytes_per_call)||used.requests_reserved+n>b.max_requests||used.output_tokens_reserved+n*b.max_output_tokens_per_call>b.max_total_output_tokens||used.input_bytes_reserved+sum>b.max_total_input_bytes)fail("BUDGET_LIMIT");
    const records=prepared.map((p,i)=>{
      const index=state.executions.length+i,ref=req.task_id+".json#/executions/"+index;
      return {execution_id:randomUUID(),task_id:req.task_id,trace_id:state.trace_id,agent_id:p.spec.agent,process_id:null,execution_mode:req.execution_mode,phase:p.spec.phase,round:p.spec.round,directive_version:p.d.version,directive_hash:p.d.hash,registry_hash:registry.hash,project:req.project,model_id:state.model_id,provider_model_id:null,provider_request_id:null,model_response_id:null,started_at:new Date().toISOString(),finished_at:null,input_ref:ref+"/input",output_ref:ref+"/output",final_artifact_ref:req.task_id+".json#/final_report",input:p.spec.input,output:null,token_usage:null,confirmed_cost_usd:null,cost_status:"UNAVAILABLE",validation_status:"BLOCKED",error_code:null,error_reason:null};
    });
    records.forEach(r=>validate("receipt",r));
    state.executions.push(...records);used.requests_reserved+=n;used.output_tokens_reserved+=n*b.max_output_tokens_per_call;used.input_bytes_reserved+=sum;
    await save(); // durable reservation before any paid request
    const outcomes=await Promise.allSettled(prepared.map(async(p,i)=>{
      const r=records[i];
      try{
        const x=await transport(p.payload);
        r.process_id=Number.isInteger(x?.processId)?x.processId:null;
        r.provider_request_id=safeId(x?.providerRequestId);
        const response=x?.response;
        r.model_response_id=safeId(response?.id);
        r.provider_model_id=safeId(response?.model);
        r.token_usage=usageOf(response);
        if(r.token_usage){used.reported_input_tokens+=r.token_usage.input_tokens;used.reported_output_tokens+=r.token_usage.output_tokens;used.reported_total_tokens+=r.token_usage.total_tokens;used.usage_records++;}
        if(r.token_usage&&r.token_usage.output_tokens>b.max_output_tokens_per_call)fail("TOKEN_CAP_EXCEEDED");
        if(r.model_response_id&&usedIds.has(r.model_response_id))fail("DUPLICATE_RESPONSE_ID");
        if(r.model_response_id)usedIds.add(r.model_response_id);
        r.output=readOutput(response,p.d.schema);
        if(!test&&(!r.provider_request_id||!r.provider_model_id||!r.token_usage||r.model_response_id?.startsWith("mock-")))fail("RECEIPT_INCOMPLETE");
        if(!r.process_id)fail("RECEIPT_INCOMPLETE");
        r.validation_status="PASS";
      }catch(e){
        if(Number.isInteger(e?.processId))r.process_id=e.processId;
        if(safeId(e?.providerRequestId))r.provider_request_id=safeId(e.providerRequestId);
        const code=safeCode(e);r.error_code=code;r.error_reason=reasons[code]??"Provider request failed; raw response intentionally omitted.";r.validation_status=classify(code);
      }finally{r.finished_at=new Date().toISOString();}
      validate("receipt",r);await save();
      return r;
    }));
    if(outcomes.some(x=>x.status==="rejected"))fail("PERSIST_FAILED");
    return records;
  }
  function requireWave(rs){if(!usable(rs)){const r=rs.find(x=>x.validation_status!=="PASS");fail(r?.error_code??"WORKER_FAILED")}}
  const spec=(agent,phase,round,extra={})=>({agent,phase,round,input:{task:req.task,...extra}});
  const final=(status,review,error=null)=>{
    if(!statuses.includes(status)||!statuses.includes(review))fail("INVALID_FINAL_STATUS");
    state.validation_status=status;state.review_status=review;state.execution_status=error?"BLOCKED_OR_FAILED":"COMPLETED";
    state.error_code=error;state.error_reason=error?(reasons[error]??"Execution stopped without an acceptable evidence receipt."):null;
    state.finished_at=new Date().toISOString();
    const received=state.executions.filter(r=>r.model_response_id&&r.validation_status==="PASS").length;
    const liveComplete=!test&&status==="PASS"&&state.executions.length>0&&state.executions.every(r=>r.validation_status==="PASS");
    state.final_gate={protocol:status,review_readiness:review,api_connection:test?"BLOCKED":liveComplete?"PASS":received?"PARTIAL":"BLOCKED",external_execution:"BLOCKED",release:"BLOCKED",confirmed_cost:"BLOCKED",evidence_scope:test?"MOCK_MODEL_REAL_PROCESS":"LIVE_MODEL_RESPONSE_ONLY",complete_receipts:received};
  };
  try{
    if(b.max_cost_usd!==null)fail("CURRENCY_CAP_UNVERIFIED");
    if(req.execution_mode==="DIRECT"){
      const a=req.required_agents[0];state.plan={assignments:req.assignments,rationale:"Direct invocation"};
      const primary=await wave([spec(a,"DIRECT",1,{assignment:req.assignments[0]})]);
      requireWave(primary);
      state.rounds.push({round:1,primary:recIds(primary),qc1:[],qc2:[],synthesis:[]});
      state.final_report=integrate(primary,[],[]);
      state.final_report.direct_review=primary[0].output;
      const review=primary[0].output.self_qc.status;
      final("PASS",review);
      await save();return state;
    }
    let assignments=req.assignments;
    if(req.execution_mode==="ORCHESTRATION"){
      const plan=await wave([spec("H","PLAN",0,{required_agents:req.required_agents})]);requireWave(plan);
      assignments=plan[0].output.assignments;
      dag(assignments,req.required_agents.length?req.required_agents:null);
      state.plan={...plan[0].output,execution_id:plan[0].execution_id};
    }else state.plan={assignments,rationale:"Caller-selected specialists and explicit dependency graph"};
    const layers=dag(assignments),ids=assignments.map(x=>x.agent_id),minimum=ids.length*3+1;
    // Check known future request and output reservations before any specialist launch.
    if(used.requests_reserved+minimum>b.max_requests||used.output_tokens_reserved+minimum*b.max_output_tokens_per_call>b.max_total_output_tokens)fail("BUDGET_LIMIT");
    let feedback=[],review="BLOCKED";
    for(let round=1;round<=b.max_rounds;round++){
      const record={round,layers:layers.map(l=>l.map(x=>x.agent_id)),primary:[],qc1:[],qc2:[],synthesis:[]};
      state.rounds.push(record);
      const primary=[];
      for(const layer of layers){
        const rs=await wave(layer.map(a=>spec(a.agent_id,"PRIMARY",round,{assignment:a,predecessors:primary.filter(p=>a.depends_on.includes(p.agent_id)).map(p=>({agent_id:p.agent_id,execution_id:p.execution_id,output:p.output})),rework_feedback:feedback})));
        primary.push(...rs);record.primary.push(...recIds(rs));requireWave(rs);
      }
      const q1=await wave(primary.map(p=>spec(p.agent_id,"QC1",round,{target_agent_id:p.agent_id,primary_execution_id:p.execution_id,primary:p.output})));
      record.qc1=recIds(q1);requireWave(q1);
      const cross=ids.length===1?[{reviewer:"H",target:ids[0]}]:ids.map((a,i)=>({reviewer:a,target:ids[(i+1)%ids.length]}));
      const q2=await wave(cross.map(x=>{
        const p=primary.find(r=>r.agent_id===x.target),q=q1.find(r=>r.agent_id===x.target);
        return spec(x.reviewer,"QC2",round,{target_agent_id:x.target,primary_execution_id:p.execution_id,primary:p.output,qc1_execution_id:q.execution_id,qc1:q.output});
      }));
      record.qc2=recIds(q2);requireWave(q2);
      const allQC=[...q1,...q2];
      const blocked=allQC.some(r=>r.output.verdict==="BLOCKED")||primary.some(r=>r.output.self_qc.status==="BLOCKED");
      const rework=allQC.some(r=>r.output.verdict==="REWORK")||primary.some(r=>["FAIL","PARTIAL"].includes(r.output.self_qc.status));
      review=blocked?"BLOCKED":rework?"PARTIAL":"PASS";
      state.final_report=integrate(primary,q1,q2);
      if(rework&&!blocked&&round<b.max_rounds&&used.requests_reserved+minimum<=b.max_requests&&used.output_tokens_reserved+minimum*b.max_output_tokens_per_call<=b.max_total_output_tokens){
        feedback=allQC.filter(r=>r.output.verdict!=="READY").map(r=>({reviewer:r.agent_id,target:r.input.target_agent_id,execution_id:r.execution_id,review:r.output}));
        for(const p of primary.filter(r=>r.output.self_qc.status!=="PASS"))feedback.push({reviewer:p.agent_id,target:p.agent_id,execution_id:p.execution_id,review:p.output.self_qc});
        continue;
      }
      const coordinator=req.execution_mode==="ORCHESTRATION"?"H":ids[0],phase=coordinator==="H"?"SYNTHESIS":"COLLAB_SYNTHESIS";
      const syn=await wave([spec(coordinator,phase,round,{agent_ids:ids,primary:primary.map(p=>({agent_id:p.agent_id,execution_id:p.execution_id,output:p.output})),qc:allQC.map(q=>({agent_id:q.agent_id,target:q.input.target_agent_id,execution_id:q.execution_id,output:q.output})),review_readiness:review})]);
      record.synthesis=recIds(syn);requireWave(syn);
      if(!same(syn[0].output.agent_ids,ids))fail("SYNTHESIS_COVERAGE");
      state.final_report=integrate(primary,q1,q2,syn[0]);break;
    }
    final("PASS",review);await save();return state;
  }catch(e){
    const code=safeCode(e);final(classify(code),"BLOCKED",code);
    await save();return state;
  }
}
