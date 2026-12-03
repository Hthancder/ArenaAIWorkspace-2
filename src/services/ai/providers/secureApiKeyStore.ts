import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { createAiApiKeyStore } from './apiKeyStoreCore';

export type { AiApiKeyStore } from './apiKeyStoreCore';
export { createAiApiKeyStore } from './apiKeyStoreCore';

/** Native keys use iOS Keychain / Android Keystore; the web adapter intentionally remains memory-only. */
export const aiApiKeyStore = createAiApiKeyStore(
  Platform.OS,
  SecureStore,
  SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY
);
