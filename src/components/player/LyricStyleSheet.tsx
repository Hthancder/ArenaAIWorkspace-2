import {useSpaceHold} from '../../services/spaces/runtime';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ScrollView, Text, View, useWindowDimensions} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import Svg, {Path} from 'react-native-svg';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {LyricsEffect, LyricsPosition} from '../../constants/preferences';
import {useHolySic} from '../../context/HolySicContext';
import {useAppActive} from '../../services/appActivity';
import {families, lyricType, transitions, validFamily, type LyricType, type LineTransition} from '../../services/lyrics/lyricStyle';
import type {LyricLine} from '../../types/music';
import {T as UI, themedSheet} from '../../theme/ui';
import {SheetModal} from '../ui/SheetModal';
import {Tap} from '../ui/Tap';
import {LineMotion, LyricTime, QuietLyrics} from './LyricMotion';
import {importLyricFont, useLyricFont} from './lyricFonts';
import type {PreviewRowProps} from './LyricsView';

interface Props {
  effects: {id: LyricsEffect; vi: string; en: string; descVi: string; descEn: string}[];
  settings: boolean;
  scopedMotion?:boolean;
  onClose: () => void;
  Row: React.ComponentType<PreviewRowProps>;
}

// Static line drawings keep the chooser still while the single live sample runs.
const motif: Partial<Record<LyricsEffect,string>>={
  silk:'M1 14C9 -2 16 25 27 6M1 18C11 2 18 28 27 10',
  echo:'M4 9Q8 12 4 15M9 6Q16 12 9 18M15 4Q24 12 15 20M21 2Q32 12 21 22',
  tonal:'M1 12Q5 4 9 12T17 14L27 4M21 4H27V10',
  glass:'M1 7H11L19 3H27M1 12H10L18 12H27M1 17H9L17 21H27M14 2L7 22',
  ink:'M14 2C10 8 6 10 6 14A8 8 0 1 0 22 14C22 10 18 8 14 2ZM10 14Q10 18 14 18',
  wave:'M2 15V10M8 19V6M14 22V2M20 19V6M26 15V10',
  minimal:'M4 12H24',typewriter:'M3 5H16M9 5V20M6 20H12M21 4V20',
  marker:'M3 21H22M5 16L8 10L17 2L23 8L14 16ZM8 10L14 16',
  glitch:'M4 6H19V10H23M1 12H10M14 12H27M6 14H9V18H23',
  bloom:'M14 2V22M4 12H24M7 5L21 19M21 5L7 19',
  spectrum:'M2 12H5L8 4L12 21L16 9L19 16L22 8L24 12H27',
  lift:'M4 18H24M7 11L14 4L21 11M14 4V14',
  scramble:'M2 7H7C14 7 14 18 21 18H26L23 15M2 18H7Q9 18 11 16M17 9Q19 7 21 7H26L23 4',
  ball:'M2 19Q8 1 15 19Q20 9 25 19M16 6A2.5 2.5 0 1 0 21 6A2.5 2.5 0 1 0 16 6',
  pen:'M1 18C16 12 13 -3 8 8S8 23 14 14S16 21 21 15L27 11',
  bubble:'M9 4H19A7 7 0 0 1 19 18H12L6 22L7 18A7 7 0 0 1 9 4Z',
};
const noop = () => {};
const samples = ['Mây trắng về', 'Gió vẫn đợi', 'Nắng qua thềm'];
function makeLine(text:string, index:number): LyricLine {
  const words = text.split(' ');
  return {id:String(index), text, startSec:0, endSec:2.3, words:words.map((word, i) => ({
    text:word, startSec:i * 0.57, endSec:i === words.length - 1 ? 2.2 : (i + 1) * 0.57,
  }))};
}

// A local clock lets the actual renderer run even with the player paused or empty.
// Advancing the sample never calls seek, updates playback history or touches the queue.
function Preview({Row, effect, mode, size, fontFamily, accent, align, quiet, duet, vi, rate}: {
  Row: Props['Row']; effect:LyricsEffect; mode:LineTransition; size:number;
  fontFamily?:string; accent:string; align:LyricsPosition; quiet:boolean; duet:boolean; vi:boolean; rate:number;
}) {
  const [index,setIndex] = useState(0);
  const active = useAppActive();
  const {width} = useWindowDimensions();
  const short = (width - 78) / size < 8.5;
  const lines = useMemo(() => {
    const sample = short ? (vi || effect === 'tonal' ? ['Mơ về', 'Nắng', 'Vẫn đợi'] : ['Drift','We go','So far']) :
      effect === 'tonal' ? ['Mơ về biển', 'Nắng vẫn đợi', 'Lặng giữa trời'] :
      vi ? samples : ['Soft as rain', 'We drift home', 'Over the sea'];
    return sample.map(makeLine);
  }, [effect, vi, short]);
  const period = duet || mode === 'cross' ? 1.86 : 2.34;
  const clock = useMemo(() => {
    const epoch = Date.now();
    return {now:() => rate * (Date.now()-epoch)/1000, rate:() => rate, subscribe:() => noop};
  }, [index, active, rate]);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setIndex(n => n + 1), period * 1000 / rate);
    return () => clearTimeout(timer);
  }, [index, active, period, rate]);
  const font = size;
  const lineH = Math.ceil(font * 1.4);
  const rowH=lineH+26;
  const motion=quiet?'none':mode;
  if (!active) return null;
  return <QuietLyrics.Provider value={quiet}>
    <LyricTime.Provider value={clock}>
      {/* No independent scrolling layer here: it used to make all the
          samples look like the same move. Watch the exact live renderer. */}
      <View testID="lyric-style-preview" pointerEvents="none" style={{height:rowH*2, overflow:'hidden'}}
        accessible accessibilityLabel={lines[index%3].text}>
        {motion==='cross'&&!duet&&<View aria-hidden accessible={false} pointerEvents="none"
          style={{position:'absolute',top:0,left:12,right:12,height:rowH,justifyContent:'center'}}>
          <LineMotion preview mode={motion} distance={-1} step={index} leaving duration={460/rate} toneSize={font}>
            {!!index&&<Text numberOfLines={1} style={{color:accent,fontFamily,fontSize:font,lineHeight:lineH,
              fontWeight:'800',textAlign:align==='CENTER'?'center':align==='RIGHT'?'right':'left'}}>
              {lines[(index-1)%3].text}
            </Text>}
          </LineMotion>
        </View>}
        {[index,duet&&index?index-1:index+1].map(n => <View key={n} style={{height:rowH,justifyContent:'center'}}>
          <Row preview line={lines[n%3]} idx={n}
            voiceSide={duet ? (n % 2 ? 'right' : 'left') : undefined}
            isActive={n<=index} isPast={n<index} endSec={2.3} effect={effect} accent={accent}
            offset={n<index ? -period : 0} playing={n<=index} baseAlign={align==='CENTER'?'center':align==='RIGHT'?'right':'left'}
            fontFamily={fontFamily} font={font} lineH={lineH} onRowLayout={noop} onRowPress={noop}
            transition={n<index?'none':motion} transitionMs={460/rate} distance={n-index}/>
        </View>)}
      </View>
    </LyricTime.Provider>
  </QuietLyrics.Provider>;
}

export function LyricStyleSheet({Row, effects, settings, scopedMotion, onClose}: Props) {
  useSpaceHold();
  const {rawPrefs:prefs, currentTrack, updatePrefs, haptic, palette, darkPalette, ambient} = useHolySic();
  const {width, height} = useWindowDimensions();
  const vi = prefs.language === 'vi';
  const {bottom} = useSafeAreaInsets();
  const [track] = useState(currentTrack);
  const key = track ? 'song:' + track.id : '';
  const [tab,setTab] = useState(0);
  const [manage,setManage] = useState(false);
  const [effect,setEffect] = useState(() => effects.find(item => item.id === prefs.lyricsEffect)?.id ?? 'lift');
  const [hidden,setHidden] = useState(() => effects.filter(item => item.id !== effect &&
    prefs.hiddenLyricEffects?.includes(item.id)).map(item => item.id));
  const [mode,setMode] = useState(prefs.lyricTransition);
  const [align,setAlign] = useState(prefs.lyricsPosition);
  const [global,setGlobal] = useState(() => lyricType(prefs));
  const [local,setLocal] = useState<LyricType | undefined>(() =>
    key && prefs.songLyricTypes[key] ? lyricType(prefs, track?.id) : undefined);
  const [perSong,setPerSong] = useState(!settings && !!local);
  const [duet,setDuet] = useState(false);
  const [rate,setRate] = useState(1);
  const [epoch,restart] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const alive = useRef(true);
  useEffect(() => {alive.current = true; return () => {alive.current = false;};}, []);
  const type = perSong && local ? local : global;
  const {fontFamily,missing} = useLyricFont(type.family, prefs.fontStyle);
  const changeType = (patch: Partial<LyricType>) => {
    const next = {...type,...patch};
    if (perSong) setLocal(next);
    else setGlobal(next);
  };
  const importFont = async () => {
    setBusy(true);
    setError(false);
    try {
      const result = await importLyricFont();
      if (result) {
        updatePrefs({lyricFontNames:{...prefs.lyricFontNames, [result.id]:result.name}});
        if (alive.current) changeType({family:result.id});
      }
    } catch { if (alive.current) setError(true); }
    finally { if (alive.current) setBusy(false); }
  };
  const apply = () => {
    const overrides = {...prefs.songLyricTypes};
    if (key && local) overrides[key] = local;
    else if (key) delete overrides[key];
    updatePrefs({
      lyricsEffect:effect, lyricTransition:mode, lyricsPosition:align, hiddenLyricEffects:hidden,
      lyricPoints:global.size, lyricFamily:global.family, songLyricTypes:overrides,
      lyricsSize:global.size <= 22 ? 'S' : global.size >= 29 ? 'L' : 'M',
      ...(prefs.pipEffect !== 'app' && hidden.includes(prefs.pipEffect) ? {pipEffect:'app' as const} : {}),
    });
    haptic('selection');
    onClose();
  };
  const toggleHidden = (id:LyricsEffect) => {
    if (hidden.includes(id)) {setHidden(hidden.filter(x => x !== id));return;}
    const replacement = effects.find(e => e.id !== id && !hidden.includes(e.id));
    if (!replacement) return;
    if (id === effect) setEffect(replacement.id);
    setHidden([...hidden,id]);
  };
  const choice = (label:string, selected:boolean, action:()=>void, id:string) =>
    <Tap key={id} testID={'style-'+id} accessibilityRole="radio" accessibilityState={{checked:selected}} aria-checked={selected}
      onPress={action} style={[s.choice, selected && {borderColor:palette.accent,backgroundColor:UI.fg(0.09)}]}>
      <Text style={[s.label, selected && {color:palette.accent}]}>{label}</Text>
    </Tap>;
  const quiet = ambient.lowPower || ambient.reduceMotion || prefs.motionFx==='off';
  const tabs = vi ? ['Hiệu ứng', 'Chuyển câu', 'Kiểu chữ'] : ['Effects', 'Transitions', 'Text'];
  const selected = effects.find(e => e.id === effect)!;
  const compact = height < 550;
  const sample = <View style={[s.stage,{backgroundColor:darkPalette.gradient?.[0] || '#181721'}]}>
    <LinearGradient pointerEvents="none" colors={['#08060b55','#0a070ee0']} style={{position:'absolute',top:0,bottom:0,left:0,right:0}}/>
    <View style={s.row}>
      <Tap onPress={() => setDuet(!duet)} accessibilityRole="button" accessibilityState={{selected:duet}} style={s.tool}>
        <Ionicons name={duet?'people':'person'} size={16} color="#fff"/>
        <Text style={s.white}>{duet ? (vi?'Song ca':'Duet') : (vi?'Đơn ca':'Solo')}</Text>
      </Tap>
      <View style={{flexDirection:'row'}}>
      <Tap accessibilityRole="button" accessibilityState={{selected:rate<1}}
        accessibilityLabel={vi?'Xem chậm một nửa':'Half speed preview'}
        onPress={() => setRate(rate === 1 ? 0.5 : 1)} style={s.tool}>
        <Text style={[s.white,{fontWeight:'600'}]}>{rate===1?'1×':'0.5×'}</Text>
      </Tap>
      <Tap accessibilityRole="button" accessibilityLabel={vi?'Xem lại':'Replay'} style={s.tool} onPress={() => restart(n => n+1)}>
        <Ionicons name="refresh" size={18} color="#fff"/>
      </Tap>
      </View>
    </View>
    <Preview key={[epoch,effect,mode,duet,tab,rate].join('/')} Row={Row} effect={effect} mode={mode}
      size={type.size} fontFamily={fontFamily} accent={darkPalette.accent} align={align}
      quiet={quiet} duet={duet} vi={vi} rate={rate}/>
  </View>;
  return <SheetModal visible title={vi?'Kiểu lời nhạc':'Lyrics style'} onClose={onClose}
    closeLabel={vi?'Hủy':'Cancel'} action={<Tap testID="style-save" accessibilityRole="button" style={s.tool}
      disabled={busy} onPress={apply}><Text style={[s.label,{color:palette.accent}]}>{vi?'Lưu':'Save'}</Text></Tap>}>
    {!compact && sample}
    <View style={s.tabs} accessibilityRole="tablist">{tabs.map((name,i) =>
      <Tap key={name} accessibilityRole="tab" accessibilityState={{selected:tab===i}}
        onPress={() => {setTab(i); setManage(false);}} style={[s.tab,tab===i && {backgroundColor:UI.fg(0.12)}]}>
        <Text style={[s.label,tab!==i && {color:UI.text2}]}>{name}</Text>
      </Tap>)}</View>
    <ScrollView key={tab} style={{flex:1,minHeight:0}} contentContainerStyle={{paddingHorizontal:16,paddingBottom:bottom+28}}>
      {compact && sample}
      {quiet && <Text style={s.note}>{vi?'Đang giảm chuyển động theo cài đặt hiện tại.':'Reduced motion is active.'}</Text>}
      {tab===0 && <>
        <View style={s.row}>
          <Text style={[s.note,{flex:1}]}>{manage ? (vi?'Chọn các kiểu muốn hiện':'Choose visible effects') :
            vi ? selected.descVi : selected.descEn}</Text>
          <Tap style={s.tool} accessibilityRole="button" onPress={() => setManage(!manage)}>
            <Ionicons name={manage?'checkmark':'options-outline'} size={19} color={palette.accent}/>
            <Text style={{color:palette.accent}}>{manage ? (vi?'Xong':'Done') : (vi?'Ẩn bớt':'Manage')}</Text>
          </Tap>
        </View>
        {manage && <Tap style={s.tool} onPress={() => setHidden([])}><Text style={s.label}>{vi?'Hiện tất cả':'Show all'}</Text></Tap>}
        <View style={s.grid}>
          {effects.filter(e => manage || !hidden.includes(e.id)).map(e => {
            const shown = !hidden.includes(e.id);
            const checked = manage ? shown : e.id===effect;
            return <Tap key={e.id} testID={'lyric-'+e.id} accessibilityRole={manage?'checkbox':'button'}
              accessibilityState={manage ? {checked} : {selected:checked}}
              disabled={manage && shown && hidden.length===effects.length-1}
              onPress={() => manage ? toggleHidden(e.id) : setEffect(e.id)}
              style={[s.tile,{width:width>=520?'31%':'48%'},checked && {backgroundColor:UI.fg(.08),borderColor:palette.accent}]}>
              {!manage && motif[e.id] && <Svg width={24} height={22} viewBox="0 0 28 24" accessible={false}>
                <Path d={motif[e.id]} fill="none" stroke={checked?palette.accent:UI.text2} strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round"/>
              </Svg>}
              <Text style={[s.label,{flex:1,textAlign:'left'}, !shown && {color:UI.text3}]}>{vi?e.vi:e.en}</Text>
              {(checked || manage) && <Ionicons name={checked?'checkmark-circle':'ellipse-outline'} size={18}
                color={checked?palette.accent:UI.text3}/>}
            </Tap>;
          })}
        </View>
      </>}
      {tab===1 && <>
        {!quiet&&scopedMotion===false&&mode!=='none'&&<Text style={s.note}>
          {vi?'Kiểu nghe hiện tại đã tắt chuyển động. Vẫn có thể xem trước ở đây.'
             :'Motion is off for the current player look. You can still preview it here.'}
        </Text>}
        <Text style={s.note}>{(vi ? {
          cascade:'Câu đang hát lướt lên, dòng sau theo nhẹ hơn.',
          spring:'Câu mới bật lên, nảy một nhịp rồi đứng yên.',
          horizon:'Câu mới nghiêng từ xa rồi tiến gần và dựng thẳng.',
          cinema:'Câu mới mở dần theo chiều dọc rồi vào nét.',
          cross:'Câu trước mờ dần bên trái, câu mới lướt vào từ phải.',
          none:'Giữ cuộn theo nhạc, tắt hiệu ứng chuyển câu.',
        } : {
          cascade:'The sung line glides up, with the next one following.',
          spring:'The next line springs up and bounces into place.',
          horizon:'The new line tilts from a distance and comes into view.',
          cinema:'The new line opens vertically and comes into focus.',
          cross:'The last line fades left as the new line enters from the right.',
          none:'Follow the music without a transition.',
        })[mode]}</Text>
        <View style={s.grid} accessibilityRole="radiogroup" accessibilityLabel={vi?'Kiểu chuyển câu':'Line transition'}>
        {transitions.map(([id,v,e]) => choice(vi?v:e,mode===id,() => setMode(id),id))}
      </View></>}
      {tab===2 && <>
        {!!track && <>
          <View style={s.grid}>
            {choice(vi?'Tất cả bài':'All songs',!perSong,()=>setPerSong(false),'all')}
            {choice(vi?'Riêng bài này':'This song',perSong,()=>setPerSong(true),'song')}
          </View>
          <Text numberOfLines={2} style={s.note}>{perSong ? track.title :
            local ? (vi?'Bài đang nghe có kiểu chữ riêng.':'This song has its own type style.') :
              (vi?'Áp dụng cho các bài dùng kiểu chung.':'Used for songs without overrides.')}</Text>
          {perSong && local && <Tap style={s.tool} accessibilityRole="button" onPress={()=>setLocal(undefined)}>
            <Text style={{color:palette.accent}}>{vi?'Dùng lại kiểu chung':'Use global style'}</Text>
          </Tap>}
        </>}
        <View style={s.row}>
          <Text style={s.label}>{vi?'Cỡ chữ':'Size'} · {type.size}</Text>
          <View style={s.grid}>{[-1,1].map(delta => <Tap key={delta} style={s.tool}
            accessibilityRole="button" accessibilityLabel={delta===1?(vi?'Tăng cỡ chữ':'Larger'):(vi?'Giảm cỡ chữ':'Smaller')}
            onPress={()=>changeType({size:Math.min(42,Math.max(16,type.size+delta))})}>
            <Ionicons name={delta===1?'add':'remove'} size={22} color={UI.text}/>
          </Tap>)}</View>
        </View>
        <View style={s.grid}>
          {families.map(([id,v,e])=>choice(vi?v:e,type.family===id,()=>changeType({family:id}),id))}
          {Object.entries(prefs.lyricFontNames).map(([id,name])=>validFamily(id) && id.startsWith('file-') &&
            typeof name==='string' && choice(name,type.family===id,()=>changeType({family:id}),id))}
        </View>
        <Tap style={s.tool} disabled={busy} accessibilityRole="button" onPress={importFont}>
          <Ionicons name="add" color={palette.accent} size={20}/>
          <Text style={{color:palette.accent}}>{busy?'…':vi?'Nhập phông chữ TTF hoặc OTF':'Import TTF or OTF'}</Text>
        </Tap>
        {(error || missing) && <Text style={s.note}>{vi?'Không mở được phông. Chọn tệp TTF hoặc OTF tối đa 12 MB.':'Cannot load font. Choose a TTF or OTF up to 12 MB.'}</Text>}
        <Text style={s.note}>{vi?'Căn lề chung':'Global alignment'}</Text>
        <View style={s.grid}>{(['LEFT','CENTER','RIGHT'] as const).map((id,i) =>
          choice((vi?['Trái','Giữa','Phải']:['Left','Centre','Right'])[i],align===id,()=>setAlign(id),id))}</View>
      </>}
    </ScrollView>
  </SheetModal>;
}

const s = themedSheet(()=>({
  stage:{marginHorizontal:16,marginTop:10,paddingHorizontal:6,paddingBottom:4,borderRadius:20,overflow:'hidden'},
  row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6},
  tool:{minWidth:44,minHeight:44,paddingHorizontal:9,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6},
  white:{color:'#fff',fontSize:14},
  tabs:{flexDirection:'row',margin:16,marginBottom:8,padding:3,borderRadius:14,backgroundColor:UI.fg(0.05)},
  tab:{flex:1,borderRadius:11,minHeight:42,alignItems:'center',justifyContent:'center'},
  grid:{flexDirection:'row',flexWrap:'wrap',gap:8,marginVertical:8},
  choice:{flexGrow:1,maxWidth:'100%',paddingHorizontal:12,minHeight:46,alignItems:'center',justifyContent:'center',
    borderRadius:14,borderWidth:1,borderColor:UI.fg(0.12)},
  tile:{minHeight:50,paddingHorizontal:9,flexDirection:'row',gap:5,alignItems:'center',
    justifyContent:'space-between',borderRadius:13,borderWidth:1,borderColor:UI.fg(0.09)},
  label:{fontSize:14,fontWeight:'600',textAlign:'center',color:UI.text},
  note:{color:UI.text2,fontSize:14,lineHeight:20,marginVertical:6},
}));
