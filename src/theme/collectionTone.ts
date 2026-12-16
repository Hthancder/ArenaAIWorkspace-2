import type {ArtColors} from '../services/artwork/artworkColors';
import {contrast} from '../services/ui/signature';
import {mix} from './colorMath';

export function sleeveBackdrop(base:string,ink:string,cover:ArtColors|null,influence:number,dark:boolean) {
  if(!cover||!Number.isFinite(influence)||influence<=0)return base;
  let weight=Math.sqrt(Math.min(1,influence))*(dark?.28:.17)*(cover.mono?.66:1);
  // A custom Signature can be exactly at its contrast threshold. It is
  // better to dim or skip this optional tint than wash out a saved palette.
  for(let i=0;i<7;i++,weight*=.64){
    const tone=mix(base,cover.primary,weight);
    if(contrast(tone,ink)>=4.5)return tone;
  }
  return base;
}
