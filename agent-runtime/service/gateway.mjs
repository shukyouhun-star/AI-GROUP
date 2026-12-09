import {createServer} from "node:http";
import {randomUUID,timingSafeEqual} from "node:crypto";
import {mkdir,realpath,stat,writeFile,readFile,rename} from "node:fs/promises";
import {resolve,relative,isAbsolute,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {roles,runCycle} from "../cycle-v2.mjs";
import {parseRoute,invokeAgents} from "../route-cli.mjs";
import {processTransport} from "./process-transport.mjs";
import {makeV31Handler} from "./gateway-v31.mjs";
const root=fileURLToPath(new URL("../../",import.meta.url));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const json=(res,status,obj)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(obj));};
function equal(a,b){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
function invalid(code){throw Error(code)}
async function body(req){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"]??""))invalid("JSON_REQUIRED");
  let size=0;const chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>65536)invalid("BODY_TOO_LARGE");chunks.push(chunk)}
  try{return JSON.parse(Buffer.concat(chunks).toString("utf8"))}catch{invalid("INVALID_JSON")}
}
export async function makeGateway({token,model,key,stateDir,test=false,maxJobs=10}){
  if(typeof token!=="string"||token.length<32||/\s/.test(token)||typeof model!=="string"||!model.trim()||!Number.isInteger(maxJobs)||maxJobs<1||maxJobs>100)invalid("INVALID_CONFIG");
  if(!test&&(typeof key!=="string"||!key.trim()||key!==key.trim()))invalid("OPENAI_API_KEY_REQUIRED");
  if(typeof stateDir!=="string"||!isAbsolute(stateDir))invalid("ABSOLUTE_STATE_DIR_REQUIRED");
  const dir=await realpath(stateDir);
  const rel=relative(await realpath(root),dir);
  if(!rel||(!isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+sep)))invalid("PRIVATE_STATE_OUTSIDE_REPOSITORY");
  const st=await stat(dir);if(!st.isDirectory()||(st.mode&0o077)!==0||(process.getuid&&st.uid!==process.getuid()))invalid("PRIVATE_STATE_DIR_REQUIRED");
  const transport=processTransport({test,key});
  const lock={busy:false};let used=0;
  const v31=await makeV31Handler({dir,model,key,test,maxJobs,lock,body});
  const server=createServer(async(req,res)=>{
    try{
      if(!equal(req.headers.authorization??"","Bearer "+token))return json(res,401,{error:"UNAUTHORIZED"});
      if(req.url?.startsWith("/v2/"))return await v31(req,res);
      if(req.method==="GET"&&req.url==="/health")return json(res,200,{status:"READY",mode:test?"test":"live",agents:[..."ABCDEFGH"],busy:lock.busy,jobsRemaining:maxJobs-used,apiConnection:"NOT_VERIFIED_BY_HEALTH"});
      const match=/^\/v1\/runs\/([0-9a-f-]+)$/.exec(req.url??"");
      if(req.method==="GET"&&match&&uuid.test(match[1])){
        try{return json(res,200,JSON.parse(await readFile(resolve(dir,match[1]+".json"),"utf8")))}catch(e){return json(res,e.code==="ENOENT"?404:500,{error:e.code==="ENOENT"?"NOT_FOUND":"RECEIPT_READ_FAILED"})}
      }
      if(req.method!=="POST"||req.url!=="/v1/run")return json(res,404,{error:"NOT_FOUND"});
      const b=await body(req);
      if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["command","task","authorize","issues"].includes(k))||b.authorize!==true||typeof b.task!=="string"||!b.task.trim()||b.task.length>12000)invalid("INVALID_REQUEST");
      const command=typeof b.command==="string"?b.command.trim().toUpperCase():"";
      const full=command==="#H";
      if(!full)parseRoute(command);
      if(b.issues!==undefined&&!full)invalid("ISSUES_REQUIRE_H");
      if(full&&b.issues!==undefined&&(!Array.isArray(b.issues)||b.issues.length>30||new Set(b.issues.map(x=>x?.id)).size!==b.issues.length||b.issues.some(x=>!x||typeof x.id!=="string"||!/^[A-Z][A-Z0-9_-]{1,39}$/.test(x.id)||!Object.hasOwn(roles,x.owner)||typeof x.title!=="string"||!x.title.trim()||x.title.length>240)))invalid("INVALID_ISSUES");
      if(lock.busy)return json(res,409,{error:"BUSY"});
      if(used>=maxJobs)return json(res,429,{error:"JOB_LIMIT"});
      lock.busy=true;
      const sessionId=randomUUID(),mode=test?"test":"live",path=resolve(dir,sessionId+".json");
      try{
        await writeFile(path,JSON.stringify({sessionId,mode,status:"RUNNING",release:"BLOCKED_EXTERNAL_EVIDENCE_AND_APPROVAL"}),{flag:"wx",mode:0o600});
        used++;
        let result;
        try{
          result=full?await runCycle({task:b.task,issues:b.issues??[],sessionId,model,transport,mode,maxRounds:1}):await invokeAgents({command,task:b.task,model,roles,transport,mode,sessionId});
        }catch{result={sessionId,mode,status:"BLOCKED",error:"RUN_FAILED",release:"BLOCKED_EXTERNAL_EVIDENCE_AND_APPROVAL"}}
        const tmp=path+".tmp";await writeFile(tmp,JSON.stringify(result),{flag:"wx",mode:0o600});await rename(tmp,path);
        return json(res,200,result);
      }finally{lock.busy=false}
    }catch(e){if(!res.destroyed&&!res.headersSent)json(res,/^(INVALID_REQUEST|INVALID_ROUTE|DUPLICATE_AGENT|JSON_REQUIRED|BODY_TOO_LARGE|INVALID_JSON|INVALID_ISSUES|ISSUES_REQUIRE_H)$/.test(e?.message)?400:500,{error:/^(INVALID_REQUEST|INVALID_ROUTE|DUPLICATE_AGENT|JSON_REQUIRED|BODY_TOO_LARGE|INVALID_JSON|INVALID_ISSUES|ISSUES_REQUIRE_H)$/.test(e?.message)?e.message:"GATEWAY_FAILED"});}
  });
  server.requestTimeout=30000;server.headersTimeout=10000;
  return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(process.env.ARI_ALLOW_BILLABLE!=="YES")invalid("EXPLICIT_BILLABLE_AUTHORIZATION_REQUIRED");
    const port=Number(process.env.ARI_PORT??8787);
    if(!Number.isInteger(port)||port<1024||port>65535)invalid("INVALID_PORT");
    const server=await makeGateway({token:process.env.ARI_GATEWAY_TOKEN,key:process.env.OPENAI_API_KEY,model:process.env.OPENAI_MODEL,stateDir:process.env.ARI_STATE_DIR,maxJobs:Number(process.env.ARI_MAX_JOBS??10)});
    server.listen(port,"127.0.0.1",()=>console.log("ARI gateway listening on loopback; API not yet verified"));
  }catch(e){console.error("GATEWAY_START_BLOCKED");process.exitCode=2}
}
