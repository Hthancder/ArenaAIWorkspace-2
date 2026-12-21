import type {Track} from '../../types/music';

export const recordingYear = (t:Track) => {
  const y=t.releaseYear;
  return y!==undefined&&Number.isInteger(y)&&y>=1877&&y<=2100?String(y):'';
};
export const recordingLength = (t:Track) => {
  const sec=Math.floor(t.durationSec);
  if(t.isLive||t.durationEstimated||!Number.isFinite(sec)||sec<1||sec>86400)return '';
  const m=Math.floor(sec/60),s=String(sec%60).padStart(2,'0');
  return m<60?m+':'+s:Math.floor(m/60)+':'+String(m%60).padStart(2,'0')+':'+s;
};
