import {requireOptionalNativeModule} from 'expo';

export type MvCandidate={file:string;bytes:number;seconds:number;width:number;height:number;fps:number;originalProof:string;proof:string};
export type MvOutcome={status:'ready';candidate:MvCandidate}|{status:'busy'|'power'|'space'|'unsupported'|'no-gain'|'changed'|'cancelled'|'failed'};
interface MvNative{
  available():boolean;
  prepare(id:string,file:string,bytes:number):Promise<MvOutcome>;
  cancel(id:string):void;
  verify(original:string,proof:string,result:string,resultProof:string):Promise<boolean>;
}
export const MvOptimizeNative=requireOptionalNativeModule<MvNative>('HolySicMvOptimize');
export const hasMvOptimize=()=>MvOptimizeNative?.available()===true;
