import {File} from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';

type Progress=(received:number,total:number)=>void;
const seconds=60_000;
// No wall-clock limit on a healthy large file. Only a transfer with no new
// bytes should yield its slot. A reconnect is not consent to use more data.
function monitor(signal?:AbortSignal) {
  const local=new AbortController();
  const stop=()=>local.abort();
  signal?.addEventListener('abort',stop);
  let timer:ReturnType<typeof setTimeout>;
  const tick=()=>{clearTimeout(timer);timer=setTimeout(stop,seconds);};
  tick();
  if(signal?.aborted)stop();
  return {signal:local.signal,tick,release(){clearTimeout(timer);signal?.removeEventListener('abort',stop);}};
}

// Some login and streaming manifest endpoints return HTTP 200. Keep the
// same guard at both transports, in addition to the file signature check.
const notAudio=/^(?:text\/|image\/|(?:application|audio)\/(?:json|xml|(?:problem|ld)\+json|(?:x-)?(?:mpegurl|m3u8)|vnd\.apple\.mpegurl))/i;
function contentLength(headers:Headers){
  const size=Number(headers.get('content-length'));
  return !headers.get('content-encoding')&&Number.isSafeInteger(size)&&size>0?size:0;
}

/** Only a complete response can become an audio copy. Keep a temporary
 * sibling until after cancellation, status and length checks. */
export async function downloadWithProgress(
  url:string, target:File, headers?:Record<string,string>, progress?:Progress, signal?:AbortSignal
):Promise<File>{
  if(signal?.aborted)throw Error('cancelled');
  const part=new File(target.parentDirectory,target.name+'.part');
  if(part.exists)throw Error('download collision');
  const watch=monitor(signal);
  try{
    if(typeof LegacyFS.createDownloadResumable!=='function'){
      // Only when the module is genuinely absent. Never turn a rejected
      // request, a disk error, or cancellation into a second transfer.
      const file=await File.downloadFileAsync(url,part,{idempotent:false,...(headers?{headers}:{})});
      if(watch.signal.aborted||!file.exists||!file.size)throw Error('incomplete download');
      progress?.(file.size,file.size);
    }else{
      let received=0,expected=0;
      const task=LegacyFS.createDownloadResumable(url,part.uri,headers?{headers}:{},e=>{
        if(watch.signal.aborted||e.totalBytesWritten<=received)return;
        received=e.totalBytesWritten;
        if(e.totalBytesExpectedToWrite>0)expected=e.totalBytesExpectedToWrite;
        watch.tick();progress?.(received,expected);
      });
      let cancelled=false;
      const detach=()=>{
        if(!cancelled)void task.cancelAsync().catch(()=>{});
        cancelled=true;
      };
      watch.signal.addEventListener('abort',detach);
      try{
        const res=await task.downloadAsync();
        if(watch.signal.aborted||!res||res.status!==200)throw Error('incomplete download');
        const reply=new Headers(res.headers);
        const length=contentLength(reply);
        if(notAudio.test(reply.get('content-type')||'')||reply.has('content-range')||!part.exists||!part.size||
            (length&&length!==part.size)||(!reply.has('content-encoding')&&expected&&expected!==part.size))
          throw Error('incomplete download');
      }finally{
        watch.signal.removeEventListener('abort',detach);
        // Expo 55 Legacy tasks unregister their progress listeners on cancel,
        // not after downloadAsync resolves; detach even on the success path.
        detach();
      }
    }
    if(watch.signal.aborted||target.exists)throw Error('download conflict');
    // File.move also updates that File object's uri. Keep the temporary
    // path separate, so cleanup cannot delete a successful move.
    new File(part.uri).move(target);
    return new File(target.uri);
  }finally{
    watch.release();
    try{if(part.exists)part.delete();}catch{/* owned orphan: no published index */}
  }
}

/** Samples each Web response chunk without retaining a second JS copy. */
export async function downloadAudioBlob(
  url:string, headers?:Record<string,string>, progress?:Progress, signal?:AbortSignal
){
  if(signal?.aborted)throw Error('cancelled');
  const watch=monitor(signal);
  try{
    const res=await fetch(url,{headers,signal:watch.signal});
    const type=res.headers.get('content-type')||'application/octet-stream';
    if(res.status!==200||res.headers.has('content-range')||
        notAudio.test(type)){
      void res.body?.cancel().catch(()=>{});
      throw Error('Not a complete audio response');
    }
    const expected=contentLength(res.headers);
    let received=0;
    const measured=res.body&&typeof TransformStream!=='undefined'
      ?new Response(res.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,output){
            if(watch.signal.aborted)throw Error('cancelled');
            if(chunk.byteLength)watch.tick();
            received+=chunk.byteLength;
            progress?.(received,expected);
            output.enqueue(chunk);
          }
        })),{headers:{'Content-Type':type}}):res;
    const blob=await measured.blob();
    if(watch.signal.aborted||!blob.size||(expected&&expected!==blob.size))throw Error('incomplete audio');
    return blob;
  }finally{watch.release();}
}
