import React, {useEffect, useRef, useState} from 'react';
import {ScrollView, Text, View, type LayoutRectangle} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {T, themedSheet} from '../../theme/ui';
import {Tap} from './Tap';

type Item<Id> = {id: Id; label: string; caption?: string};

export function FilterRail<Id extends string>({items, selected, onSelect, compact=false}: {
  compact?: boolean;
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
        }} style={[s.hit,compact&&s.tightHit]}>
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
