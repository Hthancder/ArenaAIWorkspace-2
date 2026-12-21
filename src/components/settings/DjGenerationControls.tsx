import React, {useState} from 'react';
import {Text, TextInput, View, useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T as UI, themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {EFFORTS, VERBOSITIES, FIELD_LIMITS, effectiveOutputTokens,
  type GenerationDraft, type GenerationOptions, type NumericSetting,
} from '../../services/ai/providers/generationProfiles';
import type {CustomProviderApiFormat} from '../../services/ai/providers/customOpenAiCompatible';
import type {AiContextBudget} from '../../services/ai-dj/contextPlan';

type Props = {
  vi:boolean; busy:boolean; model:string; format:CustomProviderApiFormat;
  draft?:GenerationDraft; options?:GenerationOptions; error?:NumericSetting|'invalid';
  dirty:boolean; isNewEndpoint:boolean; compatibility:boolean;
  context:AiContextBudget; timeout:number;
  onChange:(draft?:GenerationDraft)=>void; onRevert:()=>void;
  onBudget:(target:'behavior'|'memory')=>void;
};
type Choice='effort'|'verbosity'|'limit';
const breaking = (s:string)=>s.replaceAll('_','_\u200b');

/** One disclosure, directly under Model ID. It edits the same, unsaved connection
 * form as the endpoint. It never starts generation to "check" model capabilities. */
export function DjGenerationControls(p:Props) {
  const {vi,draft,options,error,busy,onChange}=p;
  const [open,setOpen]=useState(false);
  // RN native reports Dynamic Type via fontScale. Web can also have larger text
  // without a viewport change, so observe the rendered heading.
  const {fontScale}=useWindowDimensions();
  const [largeHeading,setLargeHeading]=useState(false);
  const stack=fontScale>1.35||largeHeading;
  const [choice,setChoice]=useState<Choice>();
  const [extras,setExtras]=useState(false);
  const chat=p.format==='chat_completions';
  const custom=!!draft;
  const invalidExtras=!!error&&['presencePenalty','frequencyPenalty','seed'].includes(error);
  const authority=vi?'Theo ứng dụng':'App defaults';
  const provider=vi?'Theo model':'Model defaults';
  const mode=custom ? Object.keys(options??{}).length ? (vi?'Tùy chỉnh':'Custom') : provider : p.compatibility ? provider : authority;
  const numbers:Record<NumericSetting,string>={
    temperature:'Temperature', topP:'Top P',
    outputTokens:vi?'Trần token đầu ra':'Output token cap',
    frequencyPenalty:vi?'Giảm lặp từ':'Frequency penalty',
    presencePenalty:vi?'Đổi chủ đề':'Presence penalty',
    seed:'Seed',
  };
  const number=(key:NumericSetting)=>{
    const [min,max]=FIELD_LIMITS[key];
    const signed=min<0;
    const integer=key==='seed'||key==='outputTokens';
    const invalid=key===error;
    const range=[min,max].join(' – ');
    return <View style={[styles.number,stack&&styles.stacked]}>
      <Text style={styles.label}>{numbers[key]}</Text>
      <TextInput testID={'dj-gen-'+key} editable={!busy} value={draft?.[key]??''}
        accessibilityLabel={numbers[key]} accessibilityHint={range}
        autoCorrect={false} autoCapitalize="none" returnKeyType="done"
        keyboardType={signed?'numbers-and-punctuation':integer?'number-pad':'decimal-pad'}
        style={[styles.input,invalid&&styles.badInput]}
        placeholder="—" placeholderTextColor={UI.text3}
        onChangeText={value=>onChange({...draft,[key]:value})}/>
      <Text style={[styles.help,invalid&&styles.problem]}>{range}</Text>
      {invalid&&<Text accessibilityLiveRegion="polite" style={styles.problem}>{integer?
        (vi?'Nhập số nguyên trong khoảng trên.':'Use an integer in this range.'):
        (vi?'Nhập số trong khoảng trên, tối đa 6 chữ số thập phân.':'Use a number in range with up to six decimal places.')}</Text>}
    </View>;
  };
  const picker=(id:Choice,label:string,current:string,values:readonly string[],select:(v:string)=>void)=>{
    const expanded=choice===id;
    const display=(value:string)=>value?breaking(value):provider;
    return <View>
      <Tap testID={'dj-gen-'+id} accessibilityRole="button" disabled={busy}
        accessibilityLabel={label+': '+(current||provider)}
        accessibilityState={{expanded,disabled:busy}} aria-expanded={expanded}
        style={styles.picker} onPress={()=>setChoice(expanded?undefined:id)}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.accent}>{display(current)} {expanded?'▴':'▾'}</Text>
      </Tap>
      {expanded&&<View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choices}>
        {values.map(v=><Tap key={v} testID={'dj-gen-'+id+'-'+(v||'default')} accessibilityRole="radio"
          disabled={busy} accessibilityState={{checked:v===current,disabled:busy}} aria-checked={v===current}
          onPress={()=>{select(v);setChoice(undefined);}} style={[styles.option,v===current&&styles.selected]}>
          <Text style={v===current?styles.accent:styles.label}>{display(v)}</Text>
        </Tap>)}
      </View>}
    </View>;
  };
  const activeTokens=effectiveOutputTokens(16000,p.context.reserveForOutputTokens,options?.outputTokens);
  const note=vi?'Chưa lưu · bấm Lưu cấu hình':'Unsaved · tap Save config';
  const title=vi?'Thông số nâng cao':'Advanced parameters';
  const status=error?(vi?'Kiểm tra dữ liệu nhập':'Check the values'):p.dirty?note:mode;
  const action=(name:string,label:string,run:()=>void)=><Tap testID={'dj-gen-'+name}
    accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}}
    style={styles.action} onPress={run}><Text style={styles.accent}>{label}</Text></Tap>;
  return <View testID="dj-generation" style={styles.wrap}>
    <Tap testID="dj-gen-open" accessibilityRole="button" accessibilityLabel={title}
      accessibilityState={{expanded:open}} aria-expanded={open} style={styles.header} onPress={()=>setOpen(x=>!x)}>
      <Ionicons name="options-outline" color={UI.gold} size={19}/>
      <View style={styles.copy}>
        <Text style={styles.title} onLayout={e=>setLargeHeading(e.nativeEvent.layout.height>23)}>{title}</Text>
        <Text accessibilityLiveRegion="polite" style={error?styles.problem:styles.help}>{status}</Text>
      </View>
      <Ionicons name={open?'chevron-up':'chevron-down'} color={UI.text2} size={17}/>
    </Tap>
    {p.isNewEndpoint&&<Text style={styles.warning}>{vi?
      'Lưu endpoint mới sẽ xóa các thông số riêng của endpoint trước.':
      'Saving a different endpoint clears the previous endpoint’s overrides.'}</Text>}
    {open&&(!p.model?<Text style={styles.help}>{vi?'Nhập endpoint và chọn model hợp lệ trước.':'Enter a valid endpoint and choose a model first.'}</Text>:
    <View style={styles.panel}>
      <Text style={styles.label}>{p.model} · {chat?'Chat Completions':'Responses'}</Text>
      <Text style={styles.help}>{custom?(vi?
        'Ô trống theo model. Mức nhiệt trong Vai trò không áp dụng.':
        'Blanks use model defaults, not the Wording preset.'):
        (vi?'Điền để tùy chỉnh riêng cho model và định dạng này. Để các ô còn lại trống cho model tự chọn.':
        'Edit to customize just this model and format. Other blank fields will use model defaults.')}</Text>
      {custom&&p.compatibility&&<Text style={styles.warning}>{vi?
        'Các thông số bạn nhập vẫn được gửi trong Chế độ tương thích.':
        'Your explicit overrides are still sent in Compatibility mode.'}</Text>}
      <View style={styles.row}>{number('temperature')}{number('topP')}</View>
      <Text style={styles.help}>{vi?'Giá trị thấp giúp ít biến đổi. Thường chỉ cần chỉnh một trong hai.':
        'Lower values reduce variation. Usually, adjust just one.'}</Text>
      <View style={styles.row}>{number('outputTokens')}</View>
      {error!=='outputTokens'&&<Text testID="dj-gen-cap" style={styles.help}>{vi?
        'Chat tối đa '+activeTokens+' token, tính cả suy luận và giới hạn ngữ cảnh. Tác vụ khác có thể ngắn hơn.':
        'Regular Chat: up to '+activeTokens+' tokens including reasoning, within the answer reserve. Tool steps can be shorter.'}</Text>}
      {picker('effort',vi?'Mức suy luận':'Reasoning effort',draft?.effort??'',['',...EFFORTS],
        v=>onChange({...draft,effort:v as GenerationDraft['effort']||undefined}))}
      {options?.effort&&options.effort!=='none'&&(options.temperature!==undefined||options.topP!==undefined)&&
        <Text style={styles.warning}>{vi?'Một số model suy luận không nhận Temperature hoặc Top P.':'Some reasoning models reject Temperature or Top P.'}</Text>}
      {picker('verbosity',vi?'Độ chi tiết':'Verbosity',draft?.verbosity??'',['',...VERBOSITIES],
        v=>onChange({...draft,verbosity:v as GenerationDraft['verbosity']||undefined}))}
      {chat?<View>
        {picker('limit',vi?'Trường giới hạn':'Token field',draft?.completionTokens?'max_completion_tokens':'max_tokens',
          ['max_tokens','max_completion_tokens'],v=>onChange({...draft,completionTokens:v==='max_completion_tokens'?true:undefined}))}
        <Tap testID="dj-gen-extra" accessibilityRole="button" disabled={busy}
          accessibilityState={{expanded:extras,disabled:busy}} aria-expanded={extras}
          style={styles.picker} onPress={()=>setExtras(x=>!x)}>
          <Text style={invalidExtras?styles.problem:styles.label}>{vi?'Độ lặp & Seed':'Penalties & seed'}</Text>
          <Ionicons name={extras?'chevron-up':'chevron-down'} size={16} color={UI.text2}/>
        </Tap>
        {extras&&<View style={styles.panel}>
          <View style={styles.row}>{number('frequencyPenalty')}{number('presencePenalty')}</View>
          <Text style={styles.help}>{vi?'Số dương giảm lặp theo tần suất hoặc theo sự xuất hiện của từ. Số âm làm ngược lại.':
            'Positive values discourage words by frequency or prior use. Negative values do the opposite.'}</Text>
          <View style={styles.row}>{number('seed')}</View>
          <Text style={styles.help}>{vi?'Thử nghiệm. Cùng Seed không bảo đảm cùng câu trả lời.':'Experimental. The same seed does not guarantee identical replies.'}</Text>
        </View>}
      </View>:<Text style={styles.help}>{vi?'Responses dùng max_​output_​tokens và không gửi Seed hay mức phạt lặp.':
        'Responses uses max_​output_​tokens and does not send seed or penalties.'}</Text>}
      <Text style={styles.help}>{vi?'Model có thể từ chối hoặc bỏ qua tham số. Tải danh sách model không kiểm tra các tùy chọn này.':
        'Models can reject or ignore options. Loading the model list does not test them.'}</Text>
      <View style={styles.actions}>
        {custom ? action('reset',vi?'Về mặc định ứng dụng':'Restore app defaults',()=>onChange()) :
          action('defaults',vi?'Dùng mặc định model':'Use model defaults',()=>onChange({}))}
        {p.dirty&&action('undo',vi?'Hủy sửa':'Discard edits',p.onRevert)}
      </View>
      <View style={styles.links}>
        {action('context',(vi?'Ngữ cảnh · ':'Context · ')+p.context.contextWindowTokens,()=>p.onBudget('memory'))}
        {action('timeout',(vi?'Chờ · ':'Idle · ')+p.timeout+' s',()=>p.onBudget('behavior'))}
      </View>
      {p.dirty&&<Text style={error?styles.problem:styles.help}>{error?(vi?'Sửa ô chưa hợp lệ trước khi lưu.':'Correct invalid values to save.'):note}</Text>}
    </View>)}
  </View>;
}
const styles=themedSheet(()=>({
  wrap:{borderTopWidth:1,borderColor:UI.fg(0.09),gap:5,paddingTop:5},
  header:{minHeight:56,flexDirection:'row',gap:10,alignItems:'center'},
  copy:{flex:1,minWidth:0,gap:3},
  title:{fontSize:14,fontWeight:'700',color:UI.text},
  label:{fontSize:13,fontWeight:'600',color:UI.text,flexShrink:1},
  help:{fontSize:12,color:UI.text2,flexShrink:1},
  warning:{fontSize:12,color:'#E9B861'},
  problem:{fontSize:12,color:'#E68181'},
  accent:{fontSize:13,fontWeight:'600',color:UI.gold,flexShrink:1},
  row:{flexDirection:'row',gap:10,flexWrap:'wrap'},
  panel:{gap:9},
  number:{minWidth:110,flexGrow:1,flexBasis:'43%',gap:5},
  stacked:{flexBasis:'100%'},
  input:{minHeight:46,paddingHorizontal:10,paddingVertical:8,borderRadius:11,borderWidth:1,
    backgroundColor:UI.fg(.04),borderColor:UI.fg(.15),color:UI.text,fontSize:16,fontVariant:['tabular-nums']},
  badInput:{borderColor:'#E68181'},
  picker:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:5,
    minHeight:46,paddingVertical:5,borderTopWidth:1,borderColor:UI.fg(.09)},
  choices:{flexDirection:'row',flexWrap:'wrap',gap:5,paddingBottom:6},
  option:{justifyContent:'center',alignItems:'center',paddingHorizontal:10,minHeight:44,minWidth:44,
    maxWidth:'100%',borderRadius:12,backgroundColor:UI.fg(.05)},
  selected:{backgroundColor:UI.gold+'19'},
  action:{justifyContent:'center',minHeight:44,minWidth:44,maxWidth:'100%'},
  actions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:12},
  links:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:12,
    borderTopWidth:1,borderColor:UI.fg(.09)},
}));
