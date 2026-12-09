import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {mkdtemp,rm,chmod,readFile,writeFile,stat,cp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {processTransport} from "./process-transport.mjs";
import {makeGateway} from "./gateway.mjs";
import {loadRegistry,directive} from "./registry.mjs";
import {validate} from "./schema.mjs";

const token="mock-token-v31-012345678901234567890123456789";
const mk=(command,task="synthetic task",extra={})=>({task_id:randomUUID(),command,task,project:"generic",authorize:true,...extra});
const phases=(r,p)=>r.executions.filter(x=>x.phase===p);
function receiptCheck(r){
  for(let i=0;i<r.executions.length;i++){
    const x=r.executions[i];validate("receipt",x);
    assert.equal(x.task_id,r.task_id);assert.equal(x.trace_id,r.trace_id);assert.equal(x.registry_hash,r.registry_hash);
    assert.equal(x.input_ref,r.task_id+".json#/executions/"+i+"/input");
    assert.equal(x.output_ref,r.task_id+".json#/executions/"+i+"/output");
    assert.equal(x.final_artifact_ref,r.task_id+".json#/final_report");
    assert.equal(x.confirmed_cost_usd,null);assert.equal(x.cost_status,"UNAVAILABLE");
  }
  assert.equal(new Set(r.executions.map(x=>x.execution_id)).size,r.executions.length);
  assert.equal(r.release_status,"BLOCKED");assert.equal(r.final_gate.external_execution,"BLOCKED");
}
async function harness(maxJobs=100){
  const dir=await mkdtemp(join(tmpdir(),"ari-v31-test-"));await chmod(dir,0o700);
  let server,url;
  return {dir,
    async start(){server=await makeGateway({token,model:"mock",stateDir:dir,test:true,maxJobs});server.listen(0,"127.0.0.1");await once(server,"listening");url="http://127.0.0.1:"+server.address().port},
    async stop(){if(server?.listening){server.close();await once(server,"close")}},
    async request(path,b,auth=token){const r=await fetch(url+path,{method:b===undefined?"GET":"POST",headers:{authorization:"Bearer "+auth,"Content-Type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});return [r.status,await r.json()]},
    async close(){await this.stop();await rm(dir,{recursive:true,force:true})}
  };
}

test("registry version, manifest integrity, and project isolation",async t=>{
  const r=await loadRegistry();
  assert.equal(r.version,"3.1.0");assert.deepEqual(Object.keys(r.agents),[..."ABCDEFGH"]);
  assert.deepEqual(Object.keys(r.projects).sort(),["generic","nq","prohorse"]);
  const p=directive(r,"C","prohorse","DIRECT","DIRECT"),n=directive(r,"C","nq","DIRECT","DIRECT");
  assert.notEqual(p.hash,n.hash);assert.match(p.instructions,/pre-race/);assert.doesNotMatch(p.instructions,/contract rollover/);
  assert.match(n.instructions,/contract rollover/);assert.doesNotMatch(n.instructions,/pre-race/);
  await t.test("tampered registry is rejected before execution",async()=>{
    const dir=await mkdtemp(join(tmpdir(),"ari-registry-"));
    try{await cp(new URL("../directives/",import.meta.url),dir,{recursive:true});const p=join(dir,"agents","C.json");await writeFile(p,(await readFile(p,"utf8"))+" ");
      const u=new URL("file://"+dir+"/");await assert.rejects(loadRegistry(u),/DIRECTIVE_HASH_MISMATCH/);
    }finally{await rm(dir,{recursive:true,force:true})}
  });
});

test("v3.1 authenticated HTTP, real isolated processes with mock provider, and private receipts",async t=>{
  const h=await harness();let first,firstRequest,registry;
  const run=async b=>{const [s,r]=await h.request("/v2/run",b);assert.equal(s,200,JSON.stringify(r));receiptCheck(r);return r};
  try{
    await h.start();
    await t.test("authentication, agent registry and request schema",async()=>{
      assert.equal((await h.request("/v2/agents",undefined,"wrong"))[0],401);
      const [s,r]=await h.request("/v2/agents");assert.equal(s,200);registry=r;
      assert.equal(r.agents.length,8);assert.equal(r.api_connection,"NOT_VERIFIED_BY_REGISTRY");
      const [ss,sc]=await h.request("/v2/schemas/request");assert.equal(ss,200);assert.equal(sc.additionalProperties,false);
      for(const b of [mk("#Z"),mk("#C","x",{authorize:false}),mk("#C","x",{project:"unknown"}),mk("#C","x",{extra:"x"}),mk("#C,#C"),mk("#C","x",{dependencies:[]})])assert.equal((await h.request("/v2/run",b))[0],400);
    });
    for(const a of "ABCDEFG")await t.test("direct #"+a+" invokes exactly one specialist process",async()=>{
      const b=mk("#"+a),r=await run(b);assert.equal(r.validation_status,"PASS");assert.equal(r.execution_mode,"DIRECT");
      assert.equal(r.executions.length,1);const x=r.executions[0];assert.equal(x.agent_id,a);assert.equal(x.phase,"DIRECT");
      assert.ok(Number.isInteger(x.process_id)&&x.process_id>0);assert.match(x.model_response_id,/^mock-/);
      assert.equal(x.provider_request_id,null);assert.equal(r.final_gate.api_connection,"BLOCKED");
      assert.equal(r.budget_used.requests_reserved,1);assert.equal(r.final_report.direct_review.self_qc.status,"PASS");
      if(a==="C"){first=r;firstRequest=b}
    });
    await t.test("idempotency and request conflict do not launch another process",async()=>{
      const r=await run(firstRequest);assert.equal(r.trace_id,first.trace_id);assert.equal(r.executions[0].execution_id,first.executions[0].execution_id);
      assert.equal((await h.request("/v2/run",{...firstRequest,task:"changed"}))[0],409);
    });
    await t.test("same directives across sessions, different project hash",async()=>{
      const x=await run(mk("#C")),y=await run(mk("#C","synthetic task",{project:"nq"}));
      assert.notEqual(x.trace_id,first.trace_id);assert.equal(x.executions[0].directive_hash,first.executions[0].directive_hash);
      assert.notEqual(y.executions[0].directive_hash,x.executions[0].directive_hash);assert.equal(y.registry_hash,registry.registry_hash);
    });
    await t.test("selected DAG parallel wave, dependency evidence, cross-QC, dedup and no H",async()=>{
      const r=await run(mk("#A,#C,#D","MOCK_PARALLEL",{dependencies:[{agent_id:"C",depends_on:["A"]}]}));
      assert.equal(r.validation_status,"PASS");assert.equal(r.execution_mode,"SELECTIVE");assert.equal(r.executions.length,10);
      assert.ok(r.executions.every(x=>["A","C","D"].includes(x.agent_id)));
      assert.deepEqual(r.rounds[0].layers,[["A","D"],["C"]]);
      const p=phases(r,"PRIMARY"),a=p.find(x=>x.agent_id==="A"),c=p.find(x=>x.agent_id==="C"),d=p.find(x=>x.agent_id==="D");
      assert.notEqual(a.process_id,d.process_id);assert.ok(Date.parse(a.started_at)<Date.parse(d.finished_at));assert.ok(Date.parse(d.started_at)<Date.parse(a.finished_at));
      assert.ok(Date.parse(c.started_at)>=Date.parse(a.finished_at));assert.equal(c.input.predecessors[0].execution_id,a.execution_id);
      assert.equal(phases(r,"QC1").length,3);assert.equal(phases(r,"QC2").length,3);
      assert.ok(phases(r,"QC2").every(x=>x.agent_id!==x.input.target_agent_id&&x.input.qc1_execution_id));
      assert.equal(phases(r,"COLLAB_SYNTHESIS")[0].agent_id,"A");
      assert.equal(r.final_report.findings.find(f=>f.text==="Shared mock finding").agent_ids.length,3);
      assert.equal(r.final_report.review_sources.length,9);assert.equal(r.review_status,"PASS");
    });
    await t.test("H selects only required specialists and respects planned dependency",async()=>{
      const r=await run(mk("#H","MOCK_DAG"));assert.equal(r.execution_mode,"ORCHESTRATION");assert.equal(r.validation_status,"PASS");
      assert.deepEqual(r.plan.assignments.map(a=>a.agent_id),["C","F"]);assert.deepEqual(r.rounds[0].layers,[["C"],["F"]]);
      assert.equal(r.executions.length,8);assert.equal(phases(r,"PLAN")[0].agent_id,"H");assert.equal(phases(r,"SYNTHESIS")[0].agent_id,"H");
      assert.ok(r.executions.every(x=>["H","C","F"].includes(x.agent_id)));
    });
    await t.test("no command routes to H; single selected specialist receives independent H QC2",async()=>{
      const b=mk(undefined,"MOCK_SINGLE"),r=await run(b);
      assert.equal(r.execution_mode,"ORCHESTRATION");assert.deepEqual(r.plan.assignments.map(a=>a.agent_id),["C"]);
      assert.equal(r.executions.length,5);assert.equal(phases(r,"QC2")[0].agent_id,"H");assert.equal(phases(r,"QC2")[0].input.target_agent_id,"C");
    });
    await t.test("ALL includes A-G and all five stages, 23 unique real processes/receipts",async()=>{
      const r=await run(mk("#ALL","MOCK_PARALLEL"));assert.equal(r.validation_status,"PASS");assert.equal(r.execution_mode,"ORCHESTRATION");
      assert.equal(r.executions.length,23);assert.deepEqual(phases(r,"PRIMARY").map(x=>x.agent_id),[..."ABCDEFG"]);
      assert.equal(new Set(phases(r,"PRIMARY").map(x=>x.process_id)).size,7);
      assert.equal(new Set(r.executions.map(x=>x.model_response_id)).size,23);
      assert.deepEqual(["PLAN","PRIMARY","QC1","QC2","SYNTHESIS"].map(p=>phases(r,p).length),[1,7,7,7,1]);
      assert.equal(r.budget_used.requests_reserved,23);assert.equal(r.budget_used.usage_records,23);assert.equal(r.budget_used.reported_total_tokens,23*70);
      assert.equal(r.final_gate.evidence_scope,"MOCK_MODEL_REAL_PROCESS");
    });
    await t.test("bounded rework and feedback transfer only to selected specialists",async()=>{
      const r=await run(mk("#C,#F","MOCK_REWORK",{budget:{max_rounds:2}}));
      assert.equal(r.rounds.length,2);assert.equal(r.executions.length,13);assert.equal(r.review_status,"PASS");
      assert.ok(r.executions.every(x=>x.agent_id!=="H"));
      assert.ok(phases(r,"PRIMARY").filter(x=>x.round===2).every(x=>x.input.rework_feedback.length>0));
    });
    await t.test("QC blocked is not a release; no repeated calls",async()=>{
      const r=await run(mk("#C,#F","MOCK_BLOCKED",{budget:{max_rounds:2}}));
      assert.equal(r.validation_status,"PASS");assert.equal(r.review_status,"BLOCKED");assert.equal(r.rounds.length,1);assert.equal(r.release_status,"BLOCKED");
    });
    await t.test("invalid dependency graph rejected; invalid H plan fails before specialist calls",async()=>{
      assert.equal((await h.request("/v2/run",mk("#C,#F","x",{dependencies:[{agent_id:"C",depends_on:["F"]},{agent_id:"F",depends_on:["C"]}]})))[0],400);
      const r=await run(mk("#H","MOCK_CYCLE"));assert.equal(r.validation_status,"FAIL");assert.equal(r.error_code,"DEPENDENCY_CYCLE");assert.equal(r.executions.length,1);
    });
    await t.test("provider 429, process exit, timeout, malformed and duplicate responses fail closed",async()=>{
      for(const [task,code,budget] of [["MOCK_FAIL_C","HTTP_429",{}],["MOCK_EXIT_C","WORKER_EXITED",{}],["MOCK_TIMEOUT_C","TIMEOUT",{timeout_ms:1000}],["MOCK_BAD_JSON_C","INVALID_OUTPUT",{}]]){
        const r=await run(mk("#C",task,{budget}));assert.notEqual(r.validation_status,"PASS");assert.equal(r.error_code,code);assert.equal(r.executions.length,1);
      }
      const r=await run(mk("#C,#F","MOCK_DUPLICATE"));assert.equal(r.error_code,"DUPLICATE_RESPONSE_ID");assert.equal(r.executions.length,2);assert.equal(phases(r,"QC1").length,0);
    });
    await t.test("request, output reservation, input-byte and unverified monetary caps",async()=>{
      const x=await run(mk("#ALL","x",{budget:{max_requests:1}}));assert.equal(x.error_code,"BUDGET_LIMIT");assert.equal(x.executions.length,1);
      for(const [budget,code] of [[{max_total_output_tokens:64},"BUDGET_LIMIT"],[{max_input_bytes_per_call:1024},"BUDGET_LIMIT"],[{max_cost_usd:1},"CURRENCY_CAP_UNVERIFIED"]]){
        const r=await run(mk("#C","x",{budget}));assert.equal(r.error_code,code);assert.equal(r.executions.length,0);
      }
    });
    await t.test("shared gateway admission prevents concurrent unrelated runs",async()=>{
      const [a,b]=await Promise.all([h.request("/v2/run",mk("#C","MOCK_PARALLEL")),h.request("/v2/run",mk("#F","MOCK_PARALLEL"))]);
      assert.deepEqual([a[0],b[0]].sort((x,y)=>x-y),[200,409]);
    });
    await t.test("receipts survive restart and stale RUNNING is blocked without repeat",async()=>{
      const path=join(h.dir,"v31",first.task_id+".json");assert.equal((await stat(path)).mode&0o077,0);
      const staleId=randomUUID(),stale={...first,task_id:staleId,execution_status:"RUNNING"};
      await writeFile(join(h.dir,"v31",staleId+".json"),JSON.stringify(stale),{mode:0o600});
      await h.stop();await h.start();
      const [s,r]=await h.request("/v2/runs/"+first.task_id);assert.equal(s,200);assert.equal(r.trace_id,first.trace_id);
      assert.equal((await run(firstRequest)).executions[0].execution_id,first.executions[0].execution_id);
      const [ss,sr]=await h.request("/v2/runs/"+staleId);assert.equal(ss,200);assert.equal(sr.execution_status,"INTERRUPTED_RECONCILE");assert.equal(sr.validation_status,"BLOCKED");
    });
  }finally{await h.close()}
});

test("persistent v2 job limit survives gateway restart",async()=>{
  const h=await harness(1);
  try{await h.start();assert.equal((await h.request("/v2/run",mk("#A")))[0],200);await h.stop();await h.start();assert.equal((await h.request("/v2/run",mk("#B")))[0],429)}
  finally{await h.close()}
});

test("phase request schemas and worker-side effective directive enforcement",async()=>{
  const registry=await loadRegistry(),d=directive(registry,"C","generic","DIRECT","DIRECT");
  const valid={task:"synthetic",assignment:{agent_id:"C",objective:"review",depends_on:[]}};
  validate(d.inputSchema,valid);assert.throws(()=>validate(d.inputSchema,{...valid,extra:"not permitted"}),/SCHEMA_INVALID/);
  assert.throws(()=>validate("qc2_input",{task:"x",target_agent_id:"C"}),/SCHEMA_INVALID/);
  const transport=processTransport({test:true,withReceipt:true});
  const payload={model:"mock",instructions:d.instructions,input:JSON.stringify(valid),store:false,max_output_tokens:1800,metadata:{protocol:"3.1",agent:"C",phase:"DIRECT",session:randomUUID(),project:"generic",execution_mode:"DIRECT",directive_hash:d.hash,directive_version:d.version,round:"1"}};
  await assert.rejects(transport({...payload,metadata:{...payload.metadata,directive_hash:"0".repeat(64)}}),/DIRECTIVE_HASH_MISMATCH/);
  await assert.rejects(transport({...payload,input:JSON.stringify({...valid,assignment:{...valid.assignment,agent_id:"F"}})}),/INVALID_PHASE_INPUT/);
  const result=await transport(payload);assert.ok(result.processId>0);assert.match(result.response.id,/^mock-/);
});
test("live CLI preflight fails closed without explicit approval, key or model",()=>{
  const script=fileURLToPath(new URL("./gateway-v31-live.mjs",import.meta.url));
  for(const [env,code] of [[{},"EXPLICIT_BILLABLE_AUTHORIZATION_REQUIRED"],[{ARI_ALLOW_BILLABLE:"YES"},"OPENAI_API_KEY_REQUIRED"],[{ARI_ALLOW_BILLABLE:"YES",OPENAI_API_KEY:"synthetic-not-a-real-key"},"OPENAI_MODEL_REQUIRED"]]){
    const result=spawnSync(process.execPath,[script,"direct-c"],{env,encoding:"utf8",timeout:10000});
    assert.equal(result.status,2);const log=JSON.parse(result.stdout.trim());
    assert.equal(log.result,"LIVE_SMOKE_BLOCKED_OR_FAILED");assert.equal(log.error,code);
  }
});
