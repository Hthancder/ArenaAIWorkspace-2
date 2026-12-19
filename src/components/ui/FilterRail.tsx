import React, {useEffect, useRef, useState} from 'react';
import {ScrollView, Text, View, type LayoutRectangle} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {T, themedSheet} from '../../theme/ui';
import {Tap} from './Tap';

type Item<Id> = {id: Id; label: string; caption?: string};

export function FilterRail<Id extends string>({items, selected, onSelect, compact=false, cellMin}: {
  cellMin?: number;
  compact?: boolean;
  items: readonly Item<Id>[];
  selected?: Id;
  onSelect: (id: Id) => void;
}) {
  const {ambient,palette,haptic,prefs}=useHolySic();
  const still=ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off';
  const rail = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [content, setContent] = useState(0);
  const [frames, setFrames] = useState(new Map<Id, LayoutRectangle>());
  // Keep a whole number of captions visible next to a fixed section picker.
  const columns=cellMin && width ? Math.max(1,Math.floor(width/cellMin)) : 0;
  const cell=columns && columns<items.length ? width/columns : undefined;
  const frame = selected && frames.get(selected);
  useEffect(() => {
    if (!frame || !width || !content) return;
    const center = frame.x + frame.width / 2;
    const target=cell ? Math.round(frame.x/cell-Math.floor(columns/2))*cell : center-width/2;
    const x = Math.max(0, Math.min(content - width, target));
    rail.current?.scrollTo({x, animated: !still});
  }, [frame, width, content, still, cell, columns]);

  return <ScrollView ref={rail} horizontal showsHorizontalScrollIndicator={false}
    keyboardShouldPersistTaps="handled" style={{flexGrow:0}} snapToInterval={cell}
    contentContainerStyle={[s.row,cell!=null&&{paddingHorizontal:0}]}
    onLayout={event=>setWidth(event.nativeEvent.layout.width)}
    onContentSizeChange={setContent}>
    {items.map(({id, label, caption}) => {
      const active = selected === id;
      const color = active ? T.text : T.text2;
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
        }} style={[s.hit,compact&&s.tightHit,cell!=null&&{width:cell,paddingHorizontal:1,alignItems:'center'}]}>
        <View style={[s.underline, active && {borderBottomColor: palette.accent}]}>
          <Text style={[s.label,compact&&s.tightLabel,{color},active&&s.activeLabel]}>{caption??label}</Text>
        </View>
      </Tap>;
    })}
  </ScrollView>;
}

const s = themedSheet(()=>({
  row: { paddingHorizontal: 6, alignItems: 'center' },
  hit: { minWidth: 44, minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
  underline: { borderBottomWidth: 2, borderColor: 'transparent', paddingVertical: 10 },
  label: { fontSize: 14, fontWeight: '600' },
  tightHit: { paddingHorizontal: 5 },
  tightLabel: { fontSize: 13 },
  activeLabel:{fontWeight:'700'},
}));
