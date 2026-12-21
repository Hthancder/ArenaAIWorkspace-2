import React,{useState} from 'react';
import {Text,View} from 'react-native';
import {Tap} from '../ui/Tap';
import {useUi} from '../../theme/ui';
import {MOODS,hasContent,type JournalBody} from '../../services/library/journal';
import type {Choice,ImportDay} from '../../services/library/journalArchive';
import {Action,dayTitle} from './JournalActions';
import {JournalPhotos} from './JournalPhotos';

function Item({body,item,vi,label}:{body:JournalBody;item:ImportDay;vi:boolean;label:string}){
  const u=useUi();
  return <View style={{gap:6,borderTopWidth:1,borderTopColor:u.border,paddingTop:8}}>
    <Text style={{color:u.text2,fontSize:14}}>{label}</Text>
    {!!body.mood&&<Text style={{color:u.text,fontSize:16,fontWeight:'600'}}>{MOODS[body.mood][vi?0:1]}</Text>}
    {!!body.text&&<Text selectable style={{color:u.text,fontSize:16}}>{body.text}</Text>}
    <JournalPhotos vi={vi} keys={body.photos??[]} pending={item.assets}/>
  </View>;
}

type Props={vi:boolean;items:ImportDay[];busy:boolean;select:(i:number,choice:Choice)=>void;apply:()=>void;top:()=>void};
export function JournalImport({vi,items,busy,select,apply,top}:Props){
  const [i,setIndex]=useState(0),[confirm,setConfirm]=useState(false);
  const u=useUi(),say=(v:string,e:string)=>vi?v:e;
  const body={color:u.text,fontSize:16},sub={color:u.text2,fontSize:14};
  const total=items.length,kept=items.filter(x=>x.choice==='keep').length;
  const duplicates=items.filter(x=>x.duplicate).length;
  const chosen=items.filter(x=>x.choice!=='keep'),count=chosen.length;
  const row=items[i];
  const jump=(next:number)=>{setIndex(next);top();};
  const choose=(choice:Choice,label:string)=><Tap testID={'journal-import-'+choice} feedback="opacity"
    accessibilityRole="radio" accessibilityState={{checked:row.choice===choice,disabled:busy}} accessibilityLabel={label}
    aria-checked={row.choice===choice} onPress={()=>select(i,choice)} disabled={busy}
    style={{minHeight:44,paddingHorizontal:12,paddingVertical:8,borderRadius:10,justifyContent:'center',
      backgroundColor:row.choice===choice?u.field:'transparent'}}>
    <Text style={body}>{(row.choice===choice?'✓ ':'')+label}</Text>
  </Tap>;
  return <View testID="journal-import-review" style={{gap:12}}>
    <Text style={sub}>{say('Chọn '+count+'/'+total+' ngày · '+duplicates+' trùng khớp',count+'/'+total+' selected · '+duplicates+' identical')}</Text>
    {confirm?<View style={{gap:10}}>
      <Text accessibilityRole="alert" style={body}>{say('Nhập '+count+' ngày? Bản nháp và lịch sử nghe vẫn còn.',
        'Import '+count+' days? Drafts and listening history will stay intact.')}</Text>
      {(['replace','merge'] as const).map(option=>{
        const rows=chosen.filter(x=>x.choice===option);
        if(!rows.length)return null;
        const revised=rows.filter(x=>!!x.before.saved).length;
        return <Text key={option} style={sub}>{option==='merge'?say('Gộp: ','Merge: ')+rows.length:
          say('Thêm: '+(rows.length-revised)+' · Thay thế: '+revised,'Add: '+(rows.length-revised)+' · Replace: '+revised)}</Text>;
      })}
      {!!kept&&<Text style={sub}>{say('Bỏ qua: ','Skip: ')+kept}</Text>}
      {chosen.some(x=>x.missing>0)&&<Text style={sub}>{say('Ảnh không đọc được sẽ không được nhập.','Unreadable pictures will not be imported.')}</Text>}
      {chosen.some(x=>x.before.version>0&&!x.before.saved)&&<Text style={body}>
        {say('Có ngày từng chỉnh sửa hoặc xóa sẽ hiện lại.','Includes dates previously edited or deleted that will reappear.')}</Text>}
      <Action id="journal-import-confirm" main label={say('Xác nhận nhập','Confirm import')} disabled={busy} run={apply}/>
      <Action id="journal-import-cancel" label={say('Xem lại','Review again')} disabled={busy} run={()=>{setConfirm(false);top();}}/>
    </View>:<>
      {total>1&&<View style={{flexDirection:'row',alignItems:'center'}}>
        <Action id="journal-import-prev" icon="chevron-back" label={say('Ngày trước','Previous')} disabled={!i||busy} run={()=>jump(i-1)}/>
        <Text style={[body,{flex:1,textAlign:'center'}]}>{i+1}/{total}</Text>
        <Action id="journal-import-next" icon="chevron-forward" label={say('Ngày sau','Next')} disabled={i===total-1||busy} run={()=>jump(i+1)}/>
      </View>}
      <Text accessibilityRole="header" style={[body,{fontWeight:'700'}]}>{dayTitle(row.before.day,vi)}</Text>
      {!!row.before.draft&&<Text style={sub}>{say('Có nháp trên máy. Nhập lại không ghi đè nháp.','A draft exists here. Import won’t overwrite it.')}</Text>}
      {!!row.missing&&<Text style={body} accessibilityRole="alert">{say('Không đọc được '+row.missing+' ảnh.','Couldn’t read '+row.missing+' photos.')}</Text>}
      {!row.before.saved&&row.before.version>0&&<Text style={body}>
        {say('Ngày này từng chỉnh sửa hoặc xóa. Chọn nhập để hiện lại.','Previously edited or deleted. Choose Import to restore it.')}</Text>}
      {!!row.before.saved&&<Item vi={vi} item={row} body={row.before.saved} label={say('Trên máy','On this device')}/>}
      {row.duplicate?<Text style={body}>{say('Giống hệt, tự bỏ qua.','Identical. Skipped automatically.')}</Text>:<>
        {hasContent(row.incoming)?<>
          <Item vi={vi} item={row} body={row.incoming} label={say('Trong bản sao','In the backup')}/>
          <View style={{gap:6}}>
            {choose('keep',row.before.saved?say('Giữ hiện tại','Keep current'):say('Bỏ qua','Skip'))}
            {choose('replace',row.before.saved?say('Thay thế','Replace'):say('Nhập ngày này','Import day'))}
            {row.combined&&choose('merge',say('Gộp','Merge'))}
          </View>
          {row.choice==='replace'&&row.before.saved?.photos.some(key=>!row.incoming.photos.includes(key))&&
            <Text accessibilityRole="alert" style={body}>{say('Ảnh hiện có nhưng không có trong bản sao sẽ bị gỡ.',
              'Current photos missing from this backup will be removed.')}</Text>}
          {row.before.saved&&!row.combined&&<Text style={sub}>{say('Gộp sẽ quá 2.000 ký tự hoặc 4 ảnh.','A merge would exceed 2,000 characters or 4 photos.')}</Text>}
          {row.choice==='merge'&&!!row.combined&&<Item vi={vi} item={row} body={row.combined}
            label={say('Sau khi gộp · ưu tiên cảm xúc trên máy','Merged result · keeps local mood when set')}/>}
        </>:<Text style={body}>{say('Không còn nội dung đọc được, bỏ qua.','No readable content. Skipped.')}</Text>}
      </>}
      {!!count&&<Action id="journal-import-apply" main disabled={busy}
        label={say('Duyệt '+count+' ngày đã chọn','Review '+count+' selected days')} run={()=>{setConfirm(true);top();}}/>}
    </>}
  </View>;
}
