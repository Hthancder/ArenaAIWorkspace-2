// Derive optional fields from this request's own registered DJ tools.
// Strict APIs need every key. A null filler is an omission only if the
// *local* schema marked that key optional; never drop unknown arguments.
export type Schema = Record<string,unknown>;
export const optionalType=(v:unknown)=>typeof v==='string'&&['string','array','integer','number','boolean'].includes(v);
export function strictToolParameters(id:string, schema:Schema):Schema {
  if(!id.startsWith('dj-') || !schema.properties || !Array.isArray(schema.required)) return schema;
  const properties={...schema.properties as Record<string,Schema>};
  const required=[...schema.required];
  for(const k of Object.keys(properties)) {
    const p=properties[k];
    if(!p || required.includes(k) || !optionalType(p.type))continue;
    properties[k]={...p,type:[p.type,'null'],...(Array.isArray(p.enum)?{enum:[...p.enum,null]}:{})};
    required.push(k);
  }
  return {...schema,properties,required};
}
