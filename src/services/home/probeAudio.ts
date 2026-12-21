import { File } from 'expo-file-system';
import { Platform } from 'react-native';

// Check actual local bytes without reading the whole song or requesting any remote URL.
export async function probeAudio(uri:string):Promise<boolean>{
  try{
    if(Platform.OS==='web'){
      if(!uri.startsWith('blob:'))return false;
      const result=await fetch(uri,{headers:{Range:'bytes=0-0'}});
      if(!result.ok)return false;
      if(!result.body)return result.status===206 && (await result.arrayBuffer()).byteLength>0;
      const reader=result.body.getReader();
      try{return !!(await reader.read()).value?.byteLength;}
      finally{void reader.cancel().catch(()=>{});}
    }
    if(!uri.startsWith('file:///'))return false;
    const file=new File(uri);
    if(!file.exists || !file.size)return false;
    const handle=file.open();
    try{return handle.readBytes(1).length===1;}
    finally{handle.close();}
  }catch{return false;}
}
