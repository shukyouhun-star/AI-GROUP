import {readFile,open,realpath} from "node:fs/promises";
import {resolve,dirname,basename,relative,isAbsolute} from "node:path";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import {makeTransport,testSuite} from "./runtime.mjs";
import {runCycle,testV2} from "./cycle-v2.mjs";
try {
 const [flag,taskPath,issuePath,outputPath,priorPath,roundLimit="2"]=process.argv.slice(2);
 if(flag==="--test"){console.log(JSON.stringify({v1:await testSuite(),v2:await testV2()},null,2));}
 else if(flag==="--live"&&taskPath&&issuePath&&outputPath){
  if(process.env.ARI_ALLOW_BILLABLE!=="YES")throw Error("EXPLICIT_BILLABLE_AUTHORIZATION_REQUIRED");
  const model=process.env.OPENAI_MODEL;
  if(!model)throw Error("OPENAI_MODEL_REQUIRED");
  const transport=makeTransport(process.env.OPENAI_API_KEY);
  const maxRounds=Number(roundLimit);if(!Number.isInteger(maxRounds)||maxRounds<1||maxRounds>3)throw Error("ROUND_LIMIT");
  const task=await readFile(taskPath,"utf8");const issues=JSON.parse(await readFile(issuePath,"utf8"));
  let previous=null;if(priorPath&&priorPath!=="-"){const lines=(await readFile(priorPath,"utf8")).trim().split("\n");previous=JSON.parse(lines.at(-1));}
  const root=await realpath(fileURLToPath(new URL("../",import.meta.url)));
  const out=resolve(await realpath(dirname(resolve(outputPath))),basename(outputPath));const rel=relative(root,out);if(!rel||(!rel.startsWith(".."+(process.platform==="win32"?"\\":"/"))&&rel!==".."&&!isAbsolute(rel)))throw Error("PRIVATE_OUTPUT_OUTSIDE_REPOSITORY_REQUIRED");
  const handle=await open(out,"wx",0o600);
  let state;try{state=await runCycle({task,issues,previous,sessionId:randomUUID(),model,transport,mode:"live",maxRounds,checkpoint:async s=>{await handle.appendFile(JSON.stringify(s)+"\n");await handle.sync()}})}finally{await handle.close()}
  console.log(JSON.stringify({status:state.status,release:state.release,sessionId:state.sessionId,requests:state.requests,issues:state.issues},null,2));
  // Review-ready is not a release pass. Nonzero if rework or blocked.
  if(state.status!=="REVIEW_READY")process.exitCode=2;
 }else throw Error("Usage: node cycle-cli.mjs --test | --live TASK ISSUES OUTPUT [PRIOR|-] [MAX_ROUNDS]");
}catch(e){console.error(e.message);process.exitCode=2;}
