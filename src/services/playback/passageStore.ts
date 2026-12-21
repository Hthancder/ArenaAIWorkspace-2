import AsyncStorage from '@react-native-async-storage/async-storage';
import {appDurable} from '../storage/store';
import {readPassages,changePassages,type Passage} from './listeningPassage';

export const getPassages=async(key:string)=>readPassages(await AsyncStorage.getItem(key));
/** A stale sheet refreshes instead of silently resurrecting or undoing a
 * change another tab made. Share the tab lock across read + receipt. */
export async function editPassage(key:string,revision:number,range:Passage,add:boolean) {
  const run=async()=>{
    const book=await getPassages(key);
    if(book.revision!==revision)return {book,stale:true};
    const update=changePassages(book,range,add);
    if(book!==update&&(!await appDurable.writeChecked(key,update)||
      JSON.stringify(await getPassages(key))!==JSON.stringify(update)))throw Error('save time mark');
    return {book:update,stale:false};
  };
  const locks=typeof navigator==='undefined'?undefined:navigator.locks;
  return locks?.request?locks.request(key,{mode:'exclusive'},run):run();
}
