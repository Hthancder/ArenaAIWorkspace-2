// Proposed notes are local UI state, not a transcript turn or a permission to send memory.
import React, { useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Text, TextInput, View } from 'react-native';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { AI_DJ_MEMORY_MAX_NOTE_LENGTH, type AiDjMemoryNote } from '../../services/ai-dj/memoryNotes';
import {
  confirmAiDjMemorySuggestion, dismissAiDjMemorySuggestion, validAiDjSuggestedPreference,
  type AiDjMemorySuggestion, type AiDjSuggestionSave,
} from '../../services/ai-dj/memorySuggestion';

const statusCopy: Record<Exclude<AiDjSuggestionSave, { ok: true }>['reason'], [string, string]> = {
  invalid: ['Dùng ghi chú ngắn, tối đa 160 ký tự.', 'Use a short note, up to 160 characters.'],
  duplicate: ['Ghi chú này đã có trên máy.', 'This note is already saved on this device.'],
  full: ['Danh sách ghi chú đã đầy. Xoá bớt một ghi chú trước.', 'Your notes are full. Remove one before saving this one.'],
  changed: ['Danh sách ghi chú đã thay đổi. Đề nghị cũ chưa được lưu.', 'Your notes changed. The old suggestion was not saved.'],
  expired: ['Đề nghị này đã hết hiệu lực.', 'This suggestion is no longer active.'],
  storage: ['Không lưu được trên máy. Hãy thử lại.', 'Could not save the note on this device. Try again.'],
};

export function AiDjMemorySuggestionCard({ suggestion, vi, onDismiss, onSaved, assertCurrent, onReviewDraft }: {
  suggestion: AiDjMemorySuggestion; vi: boolean; onDismiss: () => void;
  assertCurrent:()=>Promise<void>;
  onReviewDraft:(text:string)=>void;
  onSaved: (notes: readonly AiDjMemoryNote[]) => void;
}) {
  const [draft, setDraft] = useState(suggestion.text);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const settled = useRef(false);
  const [expired, setExpired] = useState(false);
  const [changed, setChanged] = useState(false);
  const valid = validAiDjSuggestedPreference(draft.trim());
  const save = async () => {
    if (!valid || expired || settled.current) return;
    settled.current = true; setBusy(true); setError('');
    const result = await confirmAiDjMemorySuggestion(suggestion, draft.trim(), assertCurrent);
    if (result.ok) { onSaved(result.notes); return; }
    setExpired(result.reason === 'expired' || result.reason === 'changed');
    setChanged(result.reason === 'changed');
    settled.current = false; setBusy(false); setError(statusCopy[result.reason][vi ? 0 : 1]);
  };
  return <View style={styles.card} testID="dj-memory-review-card">
    <View style={styles.eyebrow}><Ionicons name="bookmark-outline" size={14} color={UI.gold}/><Text style={styles.eyebrowLabel}>{vi?'BỘ NHỚ · CHỜ BẠN DUYỆT':'MEMORY · AWAITING REVIEW'}</Text></View>
    <Text style={styles.title}>{vi ? 'Giữ lại cho lần sau?' : 'Keep this for next time?'}</Text>
    <Text style={styles.help}>{vi ? 'Bạn có thể sửa trước khi lưu trên máy. Lưu không bật chia sẻ với AI.' : 'Edit before saving on this device. Saving does not turn on AI sharing.'}</Text>
    <TextInput accessibilityLabel={vi ? 'Sửa ghi chú được đề nghị' : 'Edit suggested note'} style={styles.input}
      multiline value={draft} maxLength={AI_DJ_MEMORY_MAX_NOTE_LENGTH} editable={!busy && !expired} onChangeText={(text) => { setDraft(text); setError(''); }} />
    {error || (!valid && draft.trim()) ? <Text accessibilityLiveRegion="polite" style={styles.help}>{error || statusCopy.invalid[vi ? 0 : 1]}</Text> : null}
    {changed ? <Tap accessibilityRole="button" onPress={() => onReviewDraft(draft)} style={styles.dismiss}>
      <Text style={styles.dismissLabel}>{vi ? 'Xem ghi chú và bản nháp' : 'Review notes and draft'}</Text>
    </Tap> : null}
    <View style={styles.actions}>
      <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Lưu ghi chú đề nghị' : 'Save suggested note'}
        disabled={!valid || busy || expired} style={[styles.save, (!valid || busy || expired) && { opacity: 0.5 }]} onPress={() => { void save(); }}>
        <Text style={styles.saveLabel}>{busy ? (vi ? 'Đang lưu…' : 'Saving…') : (vi ? 'Lưu ghi chú' : 'Save note')}</Text>
      </Tap>
      <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Bỏ qua ghi chú đề nghị' : 'Dismiss suggested note'}
        disabled={busy} style={styles.dismiss} onPress={() => {
          if (settled.current) return;
          settled.current = true; dismissAiDjMemorySuggestion(suggestion); onDismiss();
        }}>
        <Text style={styles.dismissLabel}>{vi ? 'Bỏ qua' : 'Not now'}</Text>
      </Tap>
    </View>
  </View>;
}
const styles = themedSheet(() => ({
  card:{marginVertical:6,padding:14,gap:8,borderRadius:16,borderWidth:1,borderColor:UI.gold+'60',backgroundColor:UI.gold+'09'},
  eyebrow:{flexDirection:'row',alignItems:'center',gap:6},eyebrowLabel:{color:UI.gold,fontWeight:'700',fontSize:10.5,letterSpacing:1,flexShrink:1},
  title: { color: UI.text, fontWeight: '700', fontSize: 17,lineHeight:23 },
  help: { color: UI.text2, fontSize: 12, lineHeight: 17 },
  input: { color: UI.text, borderColor: UI.fg(0.15), borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, minHeight: 44,fontSize:16,lineHeight:22,paddingVertical:9,backgroundColor:UI.fg(.04) },
  actions: {flexWrap:'wrap',flexDirection: 'row', alignItems: 'center', gap: 10 },
  save: {minHeight:44,justifyContent:'center',backgroundColor: UI.gold, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  saveLabel: { color: UI.bg, fontWeight: '600', fontSize: 13 },
  dismiss: {minHeight:44,justifyContent:'center',paddingVertical: 8, paddingHorizontal: 10 },
  dismissLabel: { color: UI.text2, fontSize: 13 },
}));
