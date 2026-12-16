import {useEffect,type RefObject} from 'react';
import {Platform,type ScrollView} from 'react-native';
import {canMeasure,markBlock} from '../../services/home/foldDays';
import {HOME_BLOCKS} from '../../services/home/homeLayout';
import {watchErasure} from '../../services/storage/listeningAccess';

// A mounted shelf is not evidence of a visit. Only count an explicit keyboard
// arrival followed by verified, uninterrupted, unobscured visibility. If a
// browser (or native VoiceOver) can't attest both, stay silent.
export function useFoldEvidence(active:boolean,region:RefObject<ScrollView|null>){
  useEffect(()=>{
    if(Platform.OS!=='web'||!active||!canMeasure())return;
    const root=region.current as unknown as HTMLElement;
    if(!root)return;
    let tab=false, live=true;
    let observer:IntersectionObserver|undefined, timer:ReturnType<typeof setTimeout>|undefined;
    const cancel=()=>{observer?.disconnect();observer=undefined;clearTimeout(timer);timer=undefined};
    const block=(node:HTMLElement)=>HOME_BLOCKS.find(b=>node.dataset.testid==='home-region-'+b.id);
    const find=(e:Event)=>(e.target as HTMLElement)?.closest<HTMLElement>('[data-testid^="home-region-"]');
    const press=(e:KeyboardEvent)=>{tab=e.isTrusted && e.key==='Tab'};
    const end=()=>{tab=false};
    const open=(e:Event)=>{
      cancel();
      const node=find(e), b=node && block(node);
      if(b)markBlock(b.id,'open');
    };
    const focus=(e:FocusEvent)=>{
      cancel();
      if(!tab || !e.isTrusted)return;
      tab=false;
      const node=find(e), b=node && block(node);
      if(!node || !b)return;
      const active=()=>live && root.contains(node) && document.activeElement===e.target &&
        document.visibilityState==='visible' && document.hasFocus();
      const visible=(r:IntersectionObserverEntry)=>r.intersectionRatio>.5 &&
        (r as IntersectionObserverEntry & {isVisible:boolean}).isVisible===true;
      try{
        const probe=new IntersectionObserver(entries=>{
          if(probe!==observer || !active())return;
          if(!entries.every(visible)){clearTimeout(timer);timer=undefined;return}
          if(timer)return;
          timer=setTimeout(()=>{
            if(probe!==observer)return;
            if(active() && probe.takeRecords().every(visible))markBlock(b.id,'seen');
            cancel();
          },2100);
        },{threshold:[0,.500001,1],trackVisibility:true,delay:100} as IntersectionObserverInit);
        observer=probe;probe.observe(node);
      }catch{cancel()}
    };
    const off=watchErasure(cancel);
    window.addEventListener('keydown',press,true);
    window.addEventListener('keyup',end,true);
    window.addEventListener('blur',cancel);
    document.addEventListener('visibilitychange',cancel);
    root.addEventListener('scroll',cancel,true);
    root.addEventListener('focusin',focus);
    root.addEventListener('focusout',cancel);
    root.addEventListener('click',open,true);
    root.addEventListener('contextmenu',open,true);
    return ()=>{
      live=false;off();cancel();
      window.removeEventListener('keydown',press,true);
      window.removeEventListener('keyup',end,true);
      window.removeEventListener('blur',cancel);
      document.removeEventListener('visibilitychange',cancel);
      root.removeEventListener('scroll',cancel,true);
      root.removeEventListener('focusin',focus);
      root.removeEventListener('focusout',cancel);
      root.removeEventListener('click',open,true);
      root.removeEventListener('contextmenu',open,true);
    };
  },[active,region]);
}
