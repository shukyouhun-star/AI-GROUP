import {randomUUID} from "node:crypto";
import {makeTransport,testSuite} from "./runtime.mjs";
import {runCycle,testV2} from "./cycle-v2.mjs";
import {verifySmoke,testGate} from "./smoke-gate.mjs";
try {
 const flag=process.argv[2];
 if(flag==="--test"){
  const a=await testSuite(), b=await testV2(), c=testGate();
  console.log(JSON.stringify({mode:"test",v1:a.total,v2:b.total,receiptGate:c.length,total:a.total+b.total+c.length,status:"TEST_PASSED"}));
 }else if(flag==="--live"){
  if(process.env.ARI_ALLOW_BILLABLE!=="YES")throw Error("EXPLICIT_AUTHORIZATION_REQUIRED");
  const model=process.env.OPENAI_MODEL;
  if(!model||!model.trim())throw Error("OPENAI_MODEL_REQUIRED");
  const transport=makeTransport(process.env.OPENAI_API_KEY);
  // Only synthetic, non-confidential text. No user input or private files.
  const task="Review a synthetic generic example: A function must reject an empty string and accept a nonempty string. No real source code or execution evidence is provided. Provide a short proposed test case and note limitations. This is a connectivity smoke test, not a release approval.";
  const state=await runCycle({task,issues:[],sessionId:randomUUID(),model,transport,mode:"live",maxRounds:1});
  const summary=verifySmoke(state,"live");
  // Public logs must never include prompts, responses, IDs, credentials or raw error payloads.
  console.log(JSON.stringify({mode:"live",...summary}));
  if(!summary.connectionPassed)process.exitCode=2;
 }else throw Error("USE_--test_OR_--live");
}catch(e){const msg=e?.message;console.error(["EXPLICIT_AUTHORIZATION_REQUIRED","OPENAI_MODEL_REQUIRED","OPENAI_API_KEY_REQUIRED","USE_--test_OR_--live"].includes(msg)?msg:"SMOKE_EXECUTION_FAILED");process.exitCode=2;}
