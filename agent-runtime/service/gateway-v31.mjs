import {randomUUID} from "node:crypto";
import {mkdir,lstat,readFile,writeFile,rename,rm,readdir} from "node:fs/promises";
import {resolve} from "node:path";
import {loadRegistry,registryView} from "./registry.mjs";
import {schemas} from "./schema.mjs";
import {normalizeRequest,newRun,executeV31,requestHash} from "./orchestrator-v31.mjs";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const send=(res,status,value)=>{if(!res.destroyed){res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(value));}};
const userError=/^(SCHEMA_INVALID:|INVALID_TASK_OR_PROJECT$|DUPLICATE_AGENT$|DEPENDENCIES_REQUIRE_SELECTIVE$|INVALID_DEPENDENCY$|INVALID_AGENT_PLAN$|DEPENDENCY_CYCLE$|DIRECT_REQUIRES_ONE_ROUND$|JSON_REQUIRED$|BODY_TOO_LARGE$|INVALID_JSON$)/;
export async function makeV31Handler({dir,model,key,test,maxJobs,lock,body}){
  const registry=await loadRegistry(),instanceId=randomUUID(),stateDir=resolve(dir,"v31");
  await mkdir(stateDir,{mode:0o700,recursive:true});
  const st=await lstat(stateDir);
  if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||(process.getuid&&st.uid!==process.getuid()))throw Error("PRIVATE_V31_STATE_REQUIRED");
  let activeTask=null;
  const pathOf=id=>resolve(stateDir,id+".json");
  async function read(id){
    try{return JSON.parse(await readFile(pathOf(id),"utf8"))}catch(e){if(e.code==="ENOENT")return null;throw e}
  }
  function visible(state){
    if(state?.execution_status==="RUNNING"&&(state.owner_instance_id!==instanceId||activeTask!==state.task_id)){
      return {...state,execution_status:"INTERRUPTED_RECONCILE",validation_status:"BLOCKED",review_status:"BLOCKED",release_status:"BLOCKED",error_code:"INTERRUPTED",error_reason:"Reconcile reserved requests and provider usage manually. No automatic repeat.",final_gate:{protocol:"BLOCKED",api_connection:"BLOCKED",external_execution:"BLOCKED",release:"BLOCKED",confirmed_cost:"BLOCKED"}};
    }
    return state;
  }
  function existingResponse(res,prior,request){
    if(prior.request_hash!==requestHash(request)||prior.mode!==(test?"test":"live"))return send(res,409,{error:"TASK_ID_CONFLICT"});
    return send(res,200,visible(prior));
  }
  async function atomicWrite(path,snapshot){
    const tmp=path+"."+randomUUID()+".tmp";
    try{await writeFile(tmp,snapshot,{flag:"wx",mode:0o600});await rename(tmp,path)}
    finally{await rm(tmp,{force:true}).catch(()=>{})}
  }
  return async function handle(req,res){
    try{
      if(req.method==="GET"&&req.url==="/v2/agents")return send(res,200,{...registryView(registry),mode:test?"test":"live",api_connection:"NOT_VERIFIED_BY_REGISTRY"});
      const schemaMatch=/^\/v2\/schemas\/([a-z_]+)$/.exec(req.url??"");
      if(req.method==="GET"&&schemaMatch&&Object.hasOwn(schemas,schemaMatch[1]))return send(res,200,schemas[schemaMatch[1]]);
      const match=/^\/v2\/runs\/([0-9a-f-]+)$/.exec(req.url??"");
      if(req.method==="GET"&&match&&uuid.test(match[1])){
        const state=await read(match[1]);return state?send(res,200,visible(state)):send(res,404,{error:"NOT_FOUND"});
      }
      if(req.method!=="POST"||req.url!=="/v2/run")return send(res,404,{error:"NOT_FOUND"});
      const request=normalizeRequest(await body(req),registry);
      const prior=await read(request.task_id);
      if(prior)return existingResponse(res,prior,request);
      if(lock.busy)return send(res,409,{error:"BUSY"});
      lock.busy=true;activeTask=request.task_id;
      try{
        const prior2=await read(request.task_id);
        if(prior2)return existingResponse(res,prior2,request);
        const count=(await readdir(stateDir)).filter(f=>f.endsWith(".json")&&uuid.test(f.slice(0,-5))).length;
        if(count>=maxJobs)return send(res,429,{error:"JOB_LIMIT"});
        const state=newRun(request,registry,test,instanceId,model),path=pathOf(request.task_id);
        try{await writeFile(path,JSON.stringify(state),{flag:"wx",mode:0o600})}
        catch(e){if(e.code==="EEXIST"){const other=await read(request.task_id);return other?existingResponse(res,other,request):send(res,409,{error:"TASK_RESERVED"})}throw e}
        let queue=Promise.resolve();
        const checkpoint=s=>{
          const snapshot=JSON.stringify(s);
          const next=queue.then(()=>atomicWrite(path,snapshot));
          queue=next.catch(()=>{});return next;
        };
        const result=await executeV31({state,registry,test,key,checkpoint});
        return send(res,200,result);
      }finally{activeTask=null;lock.busy=false}
    }catch(e){
      const message=e?.message??"";
      if(userError.test(message))return send(res,400,{error:message.startsWith("SCHEMA_INVALID:")?"SCHEMA_INVALID":message});
      return send(res,500,{error:"V31_GATEWAY_FAILED"});
    }
  };
}
