import type { Durable } from '../../storage/durable';
import { AiDurableStore } from './storage';

/** Adapts HolySic's existing durable facade without importing AsyncStorage into AI modules. */
export function createAiDurableStore(durable: Durable): AiDurableStore {
  return {
    read: (key, options) => durable.read(key, options),
    write: (key, value) => durable.write(key, value),
    writeChecked: (key, value) => durable.writeChecked(key, value),
    remove: (key) => durable.remove(key),
    removeChecked: (key) => durable.removeChecked(key),
  };
}
