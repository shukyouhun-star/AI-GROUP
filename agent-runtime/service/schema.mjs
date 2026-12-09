import {readFile} from "node:fs/promises";
export const schemas=Object.freeze(Object.fromEntries(await Promise.all(["request","review","plan","qc","synthesis","receipt","direct_input","plan_input","primary_input","qc1_input","qc2_input","synthesis_input"].map(async name=>[name,JSON.parse(await readFile(new URL("./schemas/"+name+".schema.json",import.meta.url),"utf8"))]))));
// Strict local validator for the JSON Schema keywords used by these versioned schemas.
// Unknown schema keywords fail closed instead of silently weakening validation.
const supported=new Set(["$schema","title","type","const","enum","properties","required","additionalProperties","items","minItems","maxItems","uniqueItems","minLength","maxLength","pattern","minimum","maximum","oneOf"]);
const isObject=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
function matches(v,t){switch(t){case "object":return isObject(v);case "array":return Array.isArray(v);case "integer":return Number.isSafeInteger(v);case "number":return typeof v==="number"&&Number.isFinite(v);case "null":return v===null;default:return typeof v===t;}}
function check(s,v,path){
  if(!isObject(s)||Object.keys(s).some(k=>!supported.has(k)))throw Error("UNSUPPORTED_SCHEMA");
  const bad=()=>{throw Error("SCHEMA_INVALID:"+path);};
  if(s.oneOf){let n=0;for(const option of s.oneOf){try{check(option,v,path);n++}catch(e){if(!e.message.startsWith("SCHEMA_INVALID:"))throw e}}if(n!==1)bad()}
  if(Object.hasOwn(s,"const")&&v!==s.const)bad();
  if(s.enum&&!s.enum.includes(v))bad();
  if(s.type&&!(Array.isArray(s.type)?s.type:[s.type]).some(t=>matches(v,t)))bad();
  if(typeof v==="string"){
    const n=[...v].length;
    if(n<(s.minLength??0)||n>(s.maxLength??Infinity)||s.pattern&&!new RegExp(s.pattern).test(v))bad();
  }
  if(typeof v==="number"&&(v<(s.minimum??-Infinity)||v>(s.maximum??Infinity)))bad();
  if(Array.isArray(v)){
    if(v.length<(s.minItems??0)||v.length>(s.maxItems??Infinity)||s.uniqueItems&&new Set(v.map(x=>JSON.stringify(x))).size!==v.length)bad();
    if(s.items)v.forEach((x,i)=>check(s.items,x,path+"["+i+"]"));
  }
  if(isObject(v)){
    for(const k of s.required??[])if(!Object.hasOwn(v,k))bad();
    for(const [k,x] of Object.entries(v)){
      if(s.properties&&Object.hasOwn(s.properties,k))check(s.properties[k],x,path+"."+k);
      else if(s.additionalProperties===false)bad();
    }
  }
  return v;
}
export function validate(name,value){if(!Object.hasOwn(schemas,name))throw Error("UNKNOWN_SCHEMA");return check(schemas[name],value,name);}
