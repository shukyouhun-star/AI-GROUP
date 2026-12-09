import {randomUUID,randomBytes,createHash} from "node:crypto";
import {mkdtemp,chmod,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {makeGateway} from "./gateway.mjs";
import {validate} from "./schema.mjs";

const hash=s=>typeof s==="string"&&s?createHash("sha256").update(s).digest("hex"):null;
const safeCode=s=>typeof s==="string"&&/^[A-Z_0-9]{1,80}$/.test(s)?s:"LIVE_SMOKE_FAILED";
const check=(v,code)=>{if(!v)throw Error(code)};
let server,temporaryDir,report=null;
try{
  const scenario=process.argv[2];
  check(["direct-c","direct-f","orchestration"].includes(scenario),"INVALID_SCENARIO");
  check(process.env.ARI_ALLOW_BILLABLE==="YES","EXPLICIT_BILLABLE_AUTHORIZATION_REQUIRED");
  const key=process.env.OPENAI_API_KEY,model=process.env.OPENAI_MODEL;
  check(typeof key==="string"&&key.trim()&&key===key.trim(),"OPENAI_API_KEY_REQUIRED");
  check(typeof model==="string"&&model.trim()&&model===model.trim(),"OPENAI_MODEL_REQUIRED");
  const stateDir=process.env.ARI_STATE_DIR||await mkdtemp(join(tmpdir(),"ari-v31-live-"));
  if(!process.env.ARI_STATE_DIR){temporaryDir=stateDir;await chmod(stateDir,0o700)}
  const token=randomBytes(32).toString("hex");
  server=await makeGateway({token,model,key,stateDir,maxJobs:100});
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const url="http://127.0.0.1:"+server.address().port;
  const direct=scenario!=="orchestration",command=direct?(scenario==="direct-c"?"#C":"#F"):"#H";
  const task=direct?"Synthetic review only: describe a reproducible validation plan for a toy CSV of 100 chronological records with fields timestamp, feature and target. No dataset or tools are provided. State limits and self-QC; do not claim external work.":"Synthetic review only: plan validation of a toy chronological dataset with 100 records, timestamp, feature and target. Select only necessary specialists, ideally two. Assess provenance, leakage and a reproducible evaluation protocol from the stated specification. No external data, tools, deployment or real-world release is authorized.";
  const max=direct?1:23;
  const payload={task_id:randomUUID(),command,task,project:"generic",authorize:true,budget:{max_requests:max,max_output_tokens_per_call:1800,max_total_output_tokens:max*1800,max_rounds:1,timeout_ms:95000}};
  const headers={authorization:"Bearer "+token,"Content-Type":"application/json"};
  const http=await fetch(url+"/v2/run",{method:"POST",headers,body:JSON.stringify(payload),signal:AbortSignal.timeout(20*60*1000)});
  check(http.status===200,"GATEWAY_HTTP_FAILED");const run=await http.json();
  const receipt=await fetch(url+"/v2/runs/"+payload.task_id,{headers});
  check(receipt.status===200,"RECEIPT_HTTP_FAILED");const stored=await receipt.json();
  check(JSON.stringify(stored)===JSON.stringify(run),"RECEIPT_MISMATCH");
  const executions=Array.isArray(run.executions)?run.executions:[];
  report={scenario,mode:run.mode,task_id:run.task_id,trace_id:run.trace_id,registry_hash:run.registry_hash,directive_version:run.directive_version,execution_mode:run.execution_mode,validation_status:run.validation_status,review_status:run.review_status,release_status:run.release_status,api_connection:run.final_gate?.api_connection??"BLOCKED",error_code:run.error_code??null,requests_reserved:run.budget_used?.requests_reserved??0,reported_total_tokens:run.budget_used?.reported_total_tokens??0,confirmed_cost:"UNAVAILABLE",stored_receipt_matches:true,executions:executions.map(x=>({execution_id:x.execution_id,agent_id:x.agent_id,process_id:x.process_id,phase:x.phase,directive_hash:x.directive_hash,started_at:x.started_at,finished_at:x.finished_at,provider_request_id_sha256:hash(x.provider_request_id),model_response_id_sha256:hash(x.model_response_id),token_usage:x.token_usage,validation_status:x.validation_status,error_code:x.error_code}))};
  check(run.mode==="live"&&run.validation_status==="PASS"&&run.final_gate?.api_connection==="PASS","LIVE_PROTOCOL_BLOCKED");
  check(run.release_status==="BLOCKED"&&run.final_gate.external_execution==="BLOCKED","RELEASE_GATE_BROKEN");
  check(executions.length>=1&&executions.length<=max,"REQUEST_LIMIT_BROKEN");
  for(const x of executions){validate("receipt",x);check(x.validation_status==="PASS"&&x.process_id>0&&x.provider_request_id&&x.provider_model_id&&x.model_response_id&&!x.model_response_id.startsWith("mock-")&&x.token_usage,"LIVE_RECEIPT_INCOMPLETE")}
  check(new Set(executions.map(x=>x.model_response_id)).size===executions.length,"DUPLICATE_RESPONSE_ID");
  if(direct){
    check(run.execution_mode==="DIRECT"&&executions.length===1&&executions[0].agent_id===command.slice(1)&&executions[0].phase==="DIRECT","DIRECT_ROUTE_BROKEN");
  }else{
    const assigned=run.plan?.assignments?.map(a=>a.agent_id)??[],n=assigned.length;
    const count=phase=>executions.filter(x=>x.phase===phase).length;
    check(n>=1&&n<=7&&new Set(assigned).size===n&&executions.every(x=>x.agent_id==="H"||assigned.includes(x.agent_id)),"ORCHESTRATION_PLAN_BROKEN");
    check(run.execution_mode==="ORCHESTRATION"&&executions.length===3*n+2&&count("PLAN")===1&&count("PRIMARY")===n&&count("QC1")===n&&count("QC2")===n&&count("SYNTHESIS")===1,"ORCHESTRATION_PHASE_BROKEN");
    check(executions[0].agent_id==="H"&&executions[0].phase==="PLAN"&&executions.at(-1).agent_id==="H"&&executions.at(-1).phase==="SYNTHESIS"&&executions.filter(x=>x.phase==="QC2").every(x=>x.agent_id!==x.input.target_agent_id),"ORCHESTRATION_QC_BROKEN");
  }
  console.log(JSON.stringify({result:"LIVE_SMOKE_PASS",scope:"LIVE_MODEL_RESPONSE_AND_ROUTING_ONLY",...report}));
}catch(e){
  console.log(JSON.stringify({result:"LIVE_SMOKE_BLOCKED_OR_FAILED",error:safeCode(e?.message),...(report?{receipt:report}:{})}));
  process.exitCode=2;
}finally{
  if(server?.listening){server.close();await once(server,"close")}
  if(temporaryDir)await rm(temporaryDir,{recursive:true,force:true});
}
