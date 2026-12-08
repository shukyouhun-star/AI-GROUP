import {readFile,open} from "node:fs/promises";
import {dispatch,makeTransport,testSuite} from "./runtime.mjs";
try {
  const [flag,input,output] = process.argv.slice(2);
  if(flag==="--test"){console.log(JSON.stringify(await testSuite(),null,2));}
  else if(flag==="--live"&&input&&output){
    const key=process.env.OPENAI_API_KEY;
    const model=process.env.OPENAI_MODEL;
    const transport=makeTransport(key);
    if(!model)throw Error("OPENAI_MODEL_REQUIRED");
    const task=await readFile(input,"utf8");
    if(!task.trim()||task.length>12000)throw Error("INVALID_TASK");
    // Reserve a private, non-existing output file before any billable calls.
    const handle=await open(output,"wx",0o600);
    let result;
    try {
      result=await dispatch({task,model,transport,mode:"live"});
      await handle.writeFile(JSON.stringify(result,null,2)+"\n");
      await handle.sync();
    } finally {await handle.close();}
    console.log(JSON.stringify({status:result.status,workers:result.workers.map(({agent,status,id})=>({agent,status,id})),supervisor:{status:result.supervisor.status,id:result.supervisor.id}},null,2));
    if(result.status!=="LIVE_RESPONSES_RECEIVED")process.exitCode=2;
  } else {throw Error("Usage: node cli.mjs --test | --live INPUT OUTPUT");}
} catch(e){console.error(e.message);process.exitCode=2;}
