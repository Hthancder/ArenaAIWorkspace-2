import {hasMvOptimize} from '../../../modules/holysic-mv-optimize';
import type {HolySicPreferences} from '../../constants/preferences';
import {ToastStore} from '../ui/toastStore';
import {MvCache} from './mvCache';

export function mvSavedToast(id:string,title:string,vi:boolean,mode:HolySicPreferences['mvOptimize']){
  const m=MvCache.byTrack(id);
  const ask=mode==='ask'&&hasMvOptimize()&&!!m&&MvCache.candidates().some(x=>x===m);
  ToastStore.show(vi?'Đã lưu MV: '+title:'Video saved: '+title,ask?5500:undefined,
    ask?{label:vi?'Thử bản nhẹ':'Make a smaller copy',onPress:()=>{
      const ok=!!m&&MvCache.requestReview(m.videoId);
      ToastStore.show(ok?
        (vi?'Sẽ chuẩn bị khi ngừng phát. Xem trong Dung lượng → MV đã lưu.':'Will prepare when playback stops. Review in Storage → Saved music videos.'):
        (vi?'Chưa thể chuẩn bị. Xem trong Dung lượng → MV đã lưu.':'Not ready to prepare. See Storage → Saved music videos.'));
    }}:undefined);
}
