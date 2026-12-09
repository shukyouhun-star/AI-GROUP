import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtemp,rm,chmod,readdir,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {makeGateway} from "./gateway.mjs";
const token="mock-token-012345678901234567890123456789";
test("eight process entry points, HTTP auth, parallel execution, failure, and persistent receipts",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"ari-test-"));await chmod(dir,0o700);
  let server,url;
  const start=async()=>{server=await makeGateway({token,model:"mock",stateDir:dir,test:true,maxJobs:20});server.listen(0,"127.0.0.1");await once(server,"listening");url="http://127.0.0.1:"+server.address().port};
  const stop=async()=>{if(server?.listening){server.close();await once(server,"close")}};
  const req=async(path,b,auth=token)=>{const r=await fetch(url+path,{method:b===undefined?"GET":"POST",headers:{authorization:"Bearer "+auth,"Content-Type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});return [r.status,await r.json()]};
  const run=(command,task="synthetic task",extra={})=>req("/v1/run",{command,task,authorize:true,...extra});
  try{
    await start();
    await t.test("auth and health does not claim live connection",async()=>{assert.equal((await req("/health",undefined,"bad"))[0],401);const [s,h]=await req("/health");assert.equal(s,200);assert.equal(h.apiConnection,"NOT_VERIFIED_BY_HEALTH");assert.equal(h.agents.length,8)});
    for(const a of "ABCDEFG")await t.test("independent child #"+a,async()=>{const [s,r]=await run("#"+a);assert.equal(s,200);assert.equal(r.mode,"test");assert.equal(r.status,"TEST_PASSED");assert.equal(r.workers.length,1);assert.match(r.workers[0].text,new RegExp("mock #"+a+" pid=\\d+"));assert.match(r.release,/BLOCKED/)});
    let first;
    await t.test("all seven isolated processes and unique IDs",async()=>{const [s,r]=await run("#ALL");assert.equal(s,200);assert.equal(r.status,"TEST_PASSED");assert.equal(new Set(r.workers.map(w=>w.text.split("pid=")[1])).size,7);assert.equal(new Set(r.workers.map(w=>w.id)).size,7);first=r.sessionId});
    await t.test("H full cycle executes 7+7+1 process requests",async()=>{const [s,r]=await run("#H","synthetic task",{issues:[{id:"TEST-1",owner:"A",title:"Data check"}]});assert.equal(s,200);assert.equal(r.requests,15);assert.equal(r.rounds[0].primary.length,7);assert.equal(r.rounds[0].quality.length,7);assert.match(r.rounds[0].supervisor.text,/mock #H pid=\d+/);assert.equal(r.status,"REVIEW_READY");assert.match(r.release,/BLOCKED/)});
    await t.test("isolated worker error blocks aggregate",async()=>{const [,r]=await run("#ALL","TEST_FAIL_C");assert.equal(r.status,"BLOCKED");assert.equal(r.workers.filter(w=>w.status==="RESPONSE_RECEIVED").length,6);assert.equal(r.workers.find(w=>w.agent==="C").error,"HTTP_429")});
    await t.test("invalid command and missing authorization rejected",async()=>{assert.equal((await run("#Z"))[0],400);assert.equal((await req("/v1/run",{command:"#A",task:"x",authorize:false}))[0],400);assert.equal((await run("#H","x",{issues:[{}]}))[0],400)});
    await t.test("different sessions and private receipts survive restart",async()=>{const [,r]=await run("#A");assert.notEqual(r.sessionId,first);await stop();await start();const [s,p]=await req("/v1/runs/"+first);assert.equal(s,200);assert.equal(p.sessionId,first);for(const f of await readdir(dir))assert.equal((await stat(join(dir,f))).mode&0o077,0)});
  }finally{await stop();await rm(dir,{recursive:true,force:true})}
});
