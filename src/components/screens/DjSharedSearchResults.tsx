import React, {useRef, useState} from 'react';
import {Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T, themedSheet} from '../../theme/ui';
import type {Track} from '../../types/music';
import {editionKey, type SharedSearchGroup} from '../../services/ai-dj/catalogueEvidence';
import {Tap} from '../ui/Tap';
import {Reveal} from '../ui/Reveal';
import {DjDraftAudition} from './DjDraftAudition';

interface Props {
  vi: boolean;
  groups: readonly SharedSearchGroup[];
  tracks: readonly Track[];
  active: boolean;
  choose: (group: SharedSearchGroup, track: Track) => Promise<boolean>;
  validate: (track: Track) => Promise<boolean>;
  revise?: () => void;
}

export function DjSharedSearchResults({vi, groups, tracks, active, choose, validate, revise}: Props) {
  const [expanded, setExpanded] = useState<string>();
  const [limit, setLimit] = useState(3);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const changing = useRef(false);
  const selected = new Set(tracks.map(editionKey));
  const t = (vn:string, en:string) => vi ? vn : en;
  const pick = async (group:SharedSearchGroup, track:Track) => {
    if (!active || changing.current) return;
    changing.current = true;
    setPending(true);
    try {
      if (await choose(group, track)) {
        setNotice(t('Đã cập nhật bản nháp', 'Draft updated') + ' · ' + track.title);
        setExpanded(undefined);
      } else {
        setNotice(t('Kết quả đã thay đổi. Hãy kiểm tra lại.', 'These results have changed. Review them again.'));
      }
    } finally {
      changing.current = false;
      setPending(false);
    }
  };
  if (!groups.length) return null;
  return <View style={s.card} testID="dj-shared-results">
    <View style={s.heading}>
      <Ionicons name="search-outline" color={T.gold} size={16}/>
      <Text accessibilityRole="header" style={s.label}>{t('Từ đoạn bạn gửi', 'From your text')}</Text>
    </View>
    {groups.map(group => {
      const {items,phrase,key,partial} = group;
      const chosen = items.filter(item => selected.has(item.row.key));
      const previous = chosen.length===1 ? chosen[0].row : undefined;
      const open = expanded === key;
      const count = items.length;
      const pickedName = previous && [previous.title,previous.edition].filter(Boolean).join(' · ');
      const hint = pickedName && !open && !partial ? pickedName : !count ? partial ? t('Chưa tra đủ nguồn','Search incomplete') : t('Chưa có kết quả','No results')
        : t(count + ' kết quả', count + (count === 1 ? ' result' : ' results')) +
          (partial ? t(' · một phần',' · partial') : '') +
          (chosen.length ? t(' · đã chọn ', ' · selected ') + chosen.length : t(' · chưa chọn', ' · none selected'));
      return <View style={s.section} key={key}>
        <Tap testID={'dj-matches-'+key} accessibilityRole="button" accessibilityLabel={phrase + ' · ' + hint}
          accessibilityState={{expanded:open,disabled:!count || pending}} disabled={!count || pending}
          onPress={()=>{setNotice('');setLimit(3);setExpanded(open ? undefined : key);}} style={s.row}>
          <Ionicons name={chosen.length?'checkmark-circle':count?'disc-outline':partial?'cloud-offline-outline':'search-outline'}
            size={19} color={chosen.length?T.gold:T.text2}/>
          <View style={s.flex}>
            <Text style={s.title} numberOfLines={open?undefined:2}>{phrase}</Text>
            <Text style={[s.meta,previous && s.pickedText]}>{hint}</Text>
          </View>
          {count>0 && <Ionicons name={open?'chevron-up':'chevron-down'} size={15} color={T.text2}/>}
        </Tap>
        {open && <Reveal><DjDraftAudition vi={vi} active={active&&!pending} tracks={items.slice(0,limit).map(i=>i.track)} validate={validate}>
          {control=><View style={s.choices}>
            {items.slice(0,limit).map(({row,track},index)=>{
              const isChosen=selected.has(row.key);
              const seconds=track.durationSec;
              const clock=seconds>0 && !track.durationEstimated ? Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0') : '';
              const label=isChosen ? t('Trong bản nháp','In draft') :
                previous ? t('Thay cho ', 'Replace ') + [previous.title,previous.edition].filter(Boolean).join(' · ') :
                  t('Thêm vào nháp','Add to draft');
              const canChange=active&&!pending&&!isChosen&&chosen.length<=1;
              return <View key={row.key} style={[s.choice,isChosen && s.picked]}>
                <View style={s.row}>
                  <View style={s.flex}>
                    <Text style={s.title}>{row.title}</Text>
                    <Text style={s.meta}>{row.artist}</Text>
                    {!!(row.edition || clock) && <Text style={s.edition}>{[row.edition,clock].filter(Boolean).join(' · ')}</Text>}
                  </View>
                  {control(track,index)}
                </View>
                {(isChosen || canChange) && <Tap testID={'dj-pick-match-'+key+'-'+index} accessibilityRole="button"
                  accessibilityLabel={[label,row.title,row.artist,row.edition].filter(Boolean).join(' · ')}
                  disabled={!canChange} accessibilityState={{disabled:!canChange,selected:isChosen}}
                  style={[s.action,s.pickButton]} onPress={()=>void pick(group,track)}>
                  <Ionicons name={isChosen?'checkmark':chosen.length?'swap-horizontal':'add'} size={17} color={T.gold}/>
                  <Text style={s.actionLabel}>{label}</Text>
                </Tap>}
              </View>;
            })}
            {count>limit && <Tap style={s.action} accessibilityRole="button" onPress={()=>setLimit(n=>n+3)}>
              <Ionicons name="chevron-down" size={16} color={T.gold}/>
              <Text style={s.actionLabel}>{t('Xem thêm bản thu','More recordings')} · {count-limit}</Text>
            </Tap>}
          </View>}
        </DjDraftAudition></Reveal>}
      </View>;
    })}
    {!!notice && <Reveal key={notice}><Text style={s.meta} accessibilityLiveRegion="polite">{notice}</Text></Reveal>}
    {revise && groups.some(g=>!g.items.length) && <Tap testID="dj-revise-share" style={s.action}
        accessibilityRole="button" disabled={pending} onPress={revise}>
      <Ionicons name="pencil-outline" size={16} color={T.gold}/>
      <Text style={s.actionLabel}>{t('Sửa đoạn để tìm lại','Edit text to search again')}</Text>
    </Tap>}
  </View>;
}

const s=themedSheet(()=>({
  card:{alignSelf:'stretch',backgroundColor:T.fg(.035),borderRadius:15,paddingHorizontal:12,paddingVertical:6,gap:3},
  heading:{flexDirection:'row',alignItems:'center',gap:7,paddingVertical:7},
  label:{fontSize:14,lineHeight:19,color:T.text,fontWeight:'700',flexShrink:1},
  section:{borderTopWidth:1,borderTopColor:T.fg(.10)},
  row:{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:7,minHeight:52},
  flex:{flex:1,minWidth:0,gap:2},
  title:{fontSize:14,lineHeight:19,fontWeight:'600',color:T.text},
  meta:{fontSize:12,lineHeight:17,color:T.text2},
  pickedText:{color:T.gold},
  edition:{fontSize:13,lineHeight:18,fontWeight:'600',color:T.text},
  choices:{gap:9},
  picked:{borderColor:T.gold},
  pickButton:{backgroundColor:T.dark?'rgba(252,211,77,.10)':'rgba(161,98,7,.09)',borderRadius:10,justifyContent:'center',paddingHorizontal:8,paddingVertical:6},
  choice:{backgroundColor:T.fg(.045),borderWidth:1,borderColor:T.fg(.08),borderRadius:15,padding:9},
  action:{flexDirection:'row',gap:6,alignItems:'center',minHeight:44},
  actionLabel:{flexShrink:1,fontSize:13,lineHeight:18,fontWeight:'600',color:T.gold},
}));
