import {readFile,writeFile} from "node:fs/promises";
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
    const result=await dispatch({task,model,transport,mode:"live"});
    await writeFile(output,JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});
    console.log(JSON.stringify({status:result.status,workers:result.workers.map(({agent,status,id})=>({agent,status,id})),supervisor:{status:result.supervisor.status,id:result.supervisor.id}},null,2));
    if(result.status!=="LIVE_RESPONSES_RECEIVED")process.exitCode=2;
  } else {throw Error("Usage: node cli.mjs --test | --live INPUT OUTPUT");}
} catch(e){console.error(e.message);process.exitCode=2;}
