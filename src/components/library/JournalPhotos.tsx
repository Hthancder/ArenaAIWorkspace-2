import React,{useEffect,useState} from 'react';
import {ActivityIndicator,Image,Text,View} from 'react-native';
import {photos} from '../../services/library/journalFiles';
import {jpegUri} from '../../services/library/journalJpeg';
import type {PhotoMap} from '../../services/library/journalAssets';
import {useUi} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {Action} from './JournalActions';

type Props={keys:readonly string[];vi:boolean;pending?:PhotoMap;disabled?:boolean;remove?:(id:string)=>void};
function Photo({id,index,vi,pending,remove,disabled}:Omit<Props,'keys'>&{id:string;index:number}){
  const u=useUi();
  const [expanded,setExpanded]=useState(false),[uri,setUri]=useState<string|null>();
  const label=(vi?'Ảnh ':'Photo ')+(index+1);
  useEffect(()=>{
    let active=true;
    setUri(undefined);
    const memory=pending?.get(id);
    const result=memory?Promise.resolve(expanded?memory.jpeg:memory.thumb):photos.read(id,!expanded);
    void result.then(bytes=>{if(active)setUri(jpegUri(bytes));},()=>{if(active)setUri(null);});
    return ()=>{active=false;};
  },[id,pending,expanded]);
  return <View style={{width:expanded?'100%':84,gap:3}}>
    <Tap testID={'journal-photo-'+index} accessibilityRole="button" feedback="opacity"
      accessibilityLabel={label+(uri===null?(vi?', không đọc được':', unavailable'):'')}
      accessibilityState={{expanded}} disabled={disabled} onPress={()=>setExpanded(!expanded)}
      style={{height:expanded?260:84,justifyContent:'center',backgroundColor:u.field,overflow:'hidden',borderRadius:10}}>
      {uri?<Image source={{uri}} resizeMode={expanded?'contain':'cover'} style={{width:'100%',height:'100%'}} onError={()=>setUri(null)}/>:
        uri===null?<Text style={{fontSize:13,textAlign:'center',color:u.text2}}>{vi?'Ảnh lỗi':'Missing photo'}</Text>:
          <ActivityIndicator color={u.text2}/>}
    </Tap>
    {remove&&<Action id={'journal-remove-photo-'+index} icon="remove-circle-outline" disabled={disabled}
      label={(vi?'Gỡ ':'Remove ')+label.toLowerCase()} run={()=>remove(id)}/>}
  </View>;
}

export function JournalPhotos({keys,...props}:Props){
  if(!keys.length)return null;
  return <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
    {keys.map((id,index)=><Photo {...props} key={id} id={id} index={index}/>)}
  </View>;
}
