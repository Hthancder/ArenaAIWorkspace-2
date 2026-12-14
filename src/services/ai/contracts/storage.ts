/** Adapter over the app's durable key/value facade; AI repositories never write platform storage directly. */
export type AiDurableReadSource = 'stored' | 'empty' | 'backup' | 'fallback' | 'unreadable';

export interface AiDurableStore {
  read<T>(key: string, options: { fallback: T; validate: (value: unknown) => boolean; backup?: boolean; primaryOnly?: boolean }): Promise<{ value: T; source?: AiDurableReadSource }>;
  write(key: string, value: unknown): Promise<void>;
  /** Durable implementations can report retries that exhausted; legacy/test stores may omit these. */
  writeChecked?(key: string, value: unknown): Promise<boolean>;
  remove(key: string): Promise<void>;
  removeChecked?(key: string): Promise<boolean>;
}
