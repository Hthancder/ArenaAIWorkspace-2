export async function forgetPlaybackSession(clear:()=>Promise<boolean>,forgetReceipt:()=>Promise<void>){
  if(!await clear())return false;
  try{await forgetReceipt()}catch{return false}
  return true;
}
