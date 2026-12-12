import React, {useEffect, useRef, useState} from 'react';
import {ScrollView, Text, View, type LayoutRectangle} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useHolySic} from '../../context/HolySicContext';
import {T, themedSheet} from '../../theme/ui';
import {Tap} from './Tap';

type Item<Id> = {id: Id; label: string; icon?: keyof typeof Ionicons.glyphMap};

export function FilterRail<Id extends string>({items, selected, onSelect}: {
  items: readonly Item<Id>[];
  selected?: Id;
  onSelect: (id: Id) => void;
}) {
  const {ambient, palette, haptic} = useHolySic();
  const still = ambient.reduceMotion || ambient.lowPower;
  const rail = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [content, setContent] = useState(0);
  const [frames, setFrames] = useState(new Map<Id, LayoutRectangle>());
  const frame = selected && frames.get(selected);
  useEffect(() => {
    if (!frame || !width || !content) return;
    const center = frame.x + frame.width / 2;
    const x = Math.max(0, Math.min(content - width, center - width / 2));
    rail.current?.scrollTo({x, animated: !still});
  }, [frame, width, content, still]);

  return <ScrollView ref={rail} horizontal showsHorizontalScrollIndicator={false}
    keyboardShouldPersistTaps="handled" style={{flexGrow:0}} contentContainerStyle={s.row}
    onLayout={event=>setWidth(event.nativeEvent.layout.width)}
    onContentSizeChange={setContent}>
    {items.map(({id, label, icon}) => {
      const active = selected === id;
      const color = active ? palette.onAccent : T.text2;
      return <Tap key={id} accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{selected:active}} feedback={still?'opacity':'scale'}
        onLayout={event=>{
          const layout = event.nativeEvent.layout;
          setFrames(previous => {
            const old = previous.get(id);
            if (old?.x === layout.x && old.width === layout.width) return previous;
            return new Map(previous).set(id, layout);
          });
        }}
        onPress={()=>{
          if (!active) haptic('selection');
          onSelect(id);
        }} style={s.hit}>
        <View style={[s.chip,active && {backgroundColor:palette.accent,borderColor:palette.accent}]}>
          {icon && <Ionicons name={icon} size={15} color={color}/>}
          <Text style={[s.label,{color}]}>{label}</Text>
        </View>
      </Tap>;
    })}
  </ScrollView>;
}

const s = themedSheet(()=>({
  row:{paddingHorizontal:13,alignItems:'center'},
  hit:{minHeight:44,justifyContent:'center',paddingHorizontal:3},
  chip:{flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:13,paddingVertical:8,
    backgroundColor:T.fg(.055),borderColor:T.fg(.1),borderWidth:1,borderRadius:22},
  label:{fontSize:13,fontWeight:'600'},
}));
