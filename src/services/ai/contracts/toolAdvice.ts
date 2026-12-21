// Advisory, not a second authority. Called after a rejected operation. Only
// names from the sealed registry may leave here, never raw values or unknown
// keys, data rows, host failure text, or the existence of an unoffered tool.
type MapValue=Record<string,unknown>;
const map=(v:unknown):v is MapValue=>!!v&&typeof v==='object'&&!Array.isArray(v);
export interface ToolIssue {code:'missing'|'invalid'|'unknown_field';fields:string[]}
const scalar=(v:unknown,t:unknown)=>t==='integer'?Number.isSafeInteger(v):
 t==='array'?Array.isArray(v):t==='object'?map(v):t==='null'?v===null:typeof v===t;
function wrong(spec:unknown,value:unknown,depth=0):boolean {
 if(!map(spec)||depth>1)return false;
 const t=spec.type;
 if(t!==undefined&&!(Array.isArray(t)?t:[t]).some(kind=>scalar(value,kind)))return true;
 if(Array.isArray(spec.enum)&&!spec.enum.includes(value))return true;
 if(typeof value==='number')return !Number.isFinite(value)||
    typeof spec.minimum==='number'&&value<spec.minimum||typeof spec.maximum==='number'&&value>spec.maximum;
 if(typeof value==='string')return typeof spec.minLength==='number'&&value.length<spec.minLength||
    typeof spec.maxLength==='number'&&value.length>spec.maxLength;
 if(Array.isArray(value))return typeof spec.minItems==='number'&&value.length<spec.minItems||
    typeof spec.maxItems==='number'&&value.length>spec.maxItems||value.some(v=>wrong(spec.items,v,depth+1));
 return false;
}
export function toolIssue(schema:Readonly<MapValue>|undefined,args:unknown):ToolIssue|undefined {
 const fields=schema?.properties;
 if(!map(fields))return;
 if(!map(args))return {code:'invalid',fields:[]};
 const own=(r:MapValue,k:string)=>Object.prototype.hasOwnProperty.call(r,k);
 const known=Object.keys(fields).filter(k=>/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(k));
 const missing=known.filter(k=>{
   const field=fields[k];
   // Compact gateways may omit unused nullable slots of strict declarations.
   if(map(field)&&Array.isArray(field.type)&&field.type.includes('null'))return false;
   return Array.isArray(schema?.required)&&schema.required.includes(k)&&!own(args,k);
 });
 if(missing.length)return {code:'missing',fields:missing.slice(0,6)};
 const invalid=known.filter(k=>own(args,k)&&wrong(fields[k],args[k]));
 if(invalid.length)return {code:'invalid',fields:invalid.slice(0,6)};
 if(schema?.additionalProperties===false&&Object.keys(args).some(k=>!own(fields,k)))
   return {code:'unknown_field',fields:[]};
}
