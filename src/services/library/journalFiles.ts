import AsyncStorage from '@react-native-async-storage/async-storage';
import {Platform} from 'react-native';
import {photoVault,type PictureKV} from './journalAssets';

// Web localStorage shares a small quota with playlists and history. Use the private
// IndexedDB origin for photos. iOS AsyncStorage lives in Application Support, unlike
// the app's public Documents folder, which the music scanner can see. Each native
// value stays below one SQLite row on Android. No library backup subscribes to it.
function webPictures():PictureKV{
  let opening:Promise<IDBDatabase>|undefined;
  function database(){
    if(!opening)opening=new Promise<IDBDatabase>((resolve,reject)=>{
      const open=indexedDB.open('HolySicPrivateJournal',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('pages');
      open.onerror=()=>reject(Error('photo_db'));
      open.onsuccess=()=>{
        open.result.onversionchange=()=>{open.result.close();opening=undefined;};
        resolve(open.result);
      };
    }).catch(e=>{opening=undefined;throw e;});
    return opening;
  }
  async function request<T>(mode:IDBTransactionMode,start:(store:IDBObjectStore)=>IDBRequest<T>){
    const db=await database();
    return new Promise<T>((resolve,reject)=>{
      const tx=db.transaction('pages',mode);
      const req=start(tx.objectStore('pages'));
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(Error('photo_storage'));
    });
  }
  return {
    getItem:async key=>(await request<string|undefined>('readonly',s=>s.get(key)))??null,
    getAllKeys:async()=>(await request('readonly',s=>s.getAllKeys())).filter((k):k is string=>typeof k==='string'),
    setItem:async(key,value)=>{await request('readwrite',s=>s.put(value,key));},
    removeItem:async key=>{await request('readwrite',s=>s.delete(key));},
  };
}
export const photos=photoVault(Platform.OS==='web'?webPictures():AsyncStorage);
