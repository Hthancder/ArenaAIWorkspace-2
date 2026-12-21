// The AI-owned stores on this device, named once.
//
// "Delete all AI data" is only honest if the list it walks is the list of stores that exist. Both
// halves live here instead of inside `appRuntime.ts` for one reason: this file imports nothing, so a
// test can check the ids against the `@holysic/ai/...` keys found in the source without a React
// Native runtime. The binding from id to "how to empty it" is in `appRuntime.ts`, and it is typed as
// `Record<AiDataPartId, ...>` so a new id cannot be forgotten there either.
//
// What is deliberately *not* in this list: listening history, liked songs, playlists, downloads and
// the music library. They are the app's data, not the AI feature's, and "delete AI data" must not
// quietly become "delete my music".

export type AiDataPartId =
  | 'settings'
  | 'conversations'
  | 'music_schedules'
  | 'mix_workspace'
  | 'memory'
  | 'intro'
  | 'rhythm'
  | 'listener'
  | 'preferences'
  | 'provider_profile'
  | 'credentials';

export const AI_DATA_PART_IDS = Object.freeze([
  'settings',
  'conversations',
  'intro',
  'rhythm',
  'memory',
  'listener',
  'mix_workspace',
  'music_schedules',
  'preferences',
  'provider_profile',
  'credentials',
] as const satisfies readonly AiDataPartId[]);

/** What each part is called when the person is told it could not be removed. */
export const AI_DATA_PART_LABELS: Record<AiDataPartId, { readonly vi: string; readonly en: string }> = Object.freeze({
  music_schedules: { vi: 'Lịch DJ', en: 'DJ schedules' },
  mix_workspace: {vi:'công thức và bản mix nháp',en:'mix recipes and drafts'},
  settings: { vi: 'cài đặt AI', en: 'AI settings' },
  conversations: { vi: 'cuộc trò chuyện', en: 'conversations' },
  intro: {vi:'lần đầu gặp Miu',en:'Miu setup'},
  rhythm: {vi:'các lựa chọn Miu đã học',en:'learned DJ choices'},
  listener: {vi:'mã hồ sơ riêng của Miu',en:'local Miu profile key'},
  memory: { vi: 'ghi chú của DJ', en: "the DJ's notes" },
  preferences: { vi: 'vai trò và hướng dẫn DJ', en: 'DJ roles and instructions' },
  provider_profile: { vi: 'cấu hình endpoint', en: 'endpoint config' },
  credentials: { vi: 'API key đã lưu', en: 'the saved API key' },
});

/**
 * Which storage keys each part owns, for the coverage test.
 *
 * `ai_dj_conversation_v1` is the pre-sessions transcript: `sessionStore.ts` adopts it into a
 * conversation and removes it on the next read, so it is the conversations part's business too —
 * a key that is only deleted *eventually* is not good enough after "delete everything".
 */
export const AI_STORAGE_KEYS_BY_PART: Record<AiDataPartId, readonly string[]> = Object.freeze({
  mix_workspace: Object.freeze(['@holysic/ai/mix_workspace_v1']),
  music_schedules: Object.freeze(['@holysic/ai/music_schedules_v1']),
  settings: Object.freeze(['@holysic/ai/settings_v1']),
  conversations: Object.freeze(['@holysic/ai/ai_dj_sessions_v1', '@holysic/ai/ai_dj_conversation_v1']),
  intro: Object.freeze(['@holysic/ai/miu_intro_v1']),
  rhythm: Object.freeze(['@holysic/ai/miu_rhythm_v1']),
  // The deletion ledger is intentionally *negative* state, like a reset
  // generation. Retain only opaque, one-way references after an erase so an old
  // backup cannot recreate deleted objects. No notes, profile fields or grants.
  listener: Object.freeze(['@holysic/ai/dj_memory_owner_v1','@holysic/ai/portable_fence_v1']),
  memory: Object.freeze(['@holysic/ai/ai_dj_memory_v1']),
  preferences: Object.freeze(['@holysic/ai/ai_dj_preferences_v1', '@holysic/ai/ai_dj_roles_v1']),
  provider_profile: Object.freeze(['@holysic/ai/custom_provider_v1']),
  credentials: Object.freeze([]), // Keychain, not ordinary storage — named so it is not forgotten
});
