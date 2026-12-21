import {Platform} from 'react-native';
import {File,Paths} from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';

function decode(bytes:Uint8Array,limit:number) {
  if(bytes.byteLength>limit)throw new Error('size');
  // Reject malformed UTF-8 also on runtimes whose TextDecoder ignores the fatal option.
  const text=new TextDecoder('utf-8').decode(bytes);
  const encoded=new TextEncoder().encode(text);
  if(encoded.length!==bytes.length||encoded.some((b,i)=>bytes[i]!==b))throw new Error('format');
  return text;
}
export async function pickPrivateJSON(suffix:string,limit:number):Promise<string|undefined>{
  const result=await Picker.getDocumentAsync({type:'*/*',multiple:false,copyToCacheDirectory:true,base64:false});
  if(result.canceled)return;
  const input=result.assets[0];
  const check=()=>{
    if(!input.name.toLowerCase().endsWith(suffix))throw new Error('extension');
  };
  if(Platform.OS==='web'){
    try{
      check();
      if(!input.file)throw new Error('format');
      return decode(new Uint8Array(await input.file.slice(0,limit+1).arrayBuffer()),limit);
    }finally{if(input.uri.startsWith('blob:')) URL.revokeObjectURL(input.uri)}
  }
  const local=new File(input.uri);
  const temporary=local.uri.startsWith(Paths.cache.uri.replace(/\/$/,'')+'/');
  if(!temporary)throw new Error('format');
  try{
    check();
    const handle=local.open();
    try{return decode(handle.readBytes(limit+1),limit)}
    finally{handle.close()}
  }finally{try{if(local.exists)local.delete()}catch{}}
}
export async function sharePrivateJSON(payload:string,stem:string,suffix:string,limit:number,guard?:()=>void){
  if(new TextEncoder().encode(payload).length>limit)throw new Error('size');
  const filename=stem+suffix;
  if(Platform.OS==='web'){
    const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));
    const link=document.createElement('a');
    try{guard?.();link.href=url;link.download=filename;document.body.append(link);link.click()}
    finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
    return;
  }
  if(!await Sharing.isAvailableAsync())throw new Error('share');
  const file=new File(Paths.cache,stem+'-'+Date.now()+'-'+Math.random().toString(36).slice(2)+suffix);
  guard?.();
  file.create();
  try{file.write(payload);guard?.();await Sharing.shareAsync(file.uri,{mimeType:'application/json',UTI:'public.json'})}
  finally{try{if(file.exists)file.delete()}catch{}}
}
