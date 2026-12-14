import {FORMAT_LIMIT, portable, readStyle, type StyleFile} from './signature';
import {pickPrivateJSON,sharePrivateJSON} from './privateJsonFile';

const suffix='.holysic-style.json';

export async function importStyle():Promise<StyleFile|undefined>{
  const raw=await pickPrivateJSON(suffix,FORMAT_LIMIT);
  return raw===undefined ? undefined : readStyle(raw);
}
export async function shareStyle(style:StyleFile){
  const payload=JSON.stringify(portable(style.name,style.visual),null,2);
  await sharePrivateJSON(payload,'Signature',suffix,FORMAT_LIMIT);
}
