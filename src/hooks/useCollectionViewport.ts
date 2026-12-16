import {useCallback,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {LayoutChangeEvent} from 'react-native';
import type {Track} from '../types/music';

const MIN_LONG=24;
const SAMPLE=8;

/** RN caps the scrollbar at measured cells without getItemLayout. Keep a
 * full estimated scroll range for long lists; each actual row then reports
 * its natural height rather than being clipped to a uniform slot. */
export class CollectionLayout {
  private readonly heights:Float32Array;
  private readonly offsets:Float64Array;
  private sampled:number[]=[];
  constructor(private readonly count:number,private estimate:number,private header=0) {
    this.heights=new Float32Array(count);
    this.offsets=new Float64Array(count+1);
    this.rebuild();
  }
  measure(index:number,height:number) {
    if(index<0||index>=this.count||!Number.isFinite(height)||height<=0||
      Math.abs(this.heights[index]-height)<.5)return false;
    if(!this.heights[index]&&this.sampled.length<SAMPLE) {
      this.sampled.push(height);
      if(this.sampled.length===SAMPLE)
        this.estimate=this.sampled.slice().sort((a,b)=>a-b)[SAMPLE/2];
    }
    this.heights[index]=height;
    return true;
  }
  measureHeader(height:number) {
    if(!Number.isFinite(height)||height<0||Math.abs(this.header-height)<.5)return false;
    this.header=height;
    return true;
  }
  rebuild() {
    for(let i=0;i<this.count;i++)this.offsets[i+1]=this.offsets[i]+(this.heights[i]||this.estimate);
  }
  frame(index:number) {
    const start=this.offsets[index];
    return {length:this.offsets[index+1]-start,offset:this.header+start,index};
  }
}

export function useCollectionViewport(rows:Track[],layoutKey:string,estimate:number) {
  // The header view persists across filtering and selecting. onLayout may
  // not run again if its height is unchanged, even when the row index resets.
  const lastHeader=useRef(0);
  const layout=useMemo(()=>rows.length>=MIN_LONG?new CollectionLayout(rows.length,estimate,lastHeader.current):null,
    [rows,layoutKey,estimate]);
  const raf=useRef(0);
  const live=useRef(layout);
  const [,refresh]=useState(0);
  useLayoutEffect(()=>{
    live.current=layout;
    return ()=>{if(raf.current)cancelAnimationFrame(raf.current);raf.current=0;};
  },[layout]);
  const update=useCallback(()=>{
    if(!layout||raf.current)return;
    raf.current=requestAnimationFrame(()=>{
      raf.current=0;
      if(live.current!==layout)return;
      layout.rebuild();
      refresh(n=>n+1);
    });
  },[layout]);
  return {
    getItemLayout:layout?(_:unknown,index:number)=>layout.frame(index):undefined,
    row:layout?(index:number,height:number)=>{if(layout.measure(index,height))update();}:undefined,
    header:(e:LayoutChangeEvent)=>{
      const height=e.nativeEvent.layout.height;
      if(!Number.isFinite(height)||height<0)return;
      lastHeader.current=height;
      if(layout?.measureHeader(height))update();
    },
  };
}
