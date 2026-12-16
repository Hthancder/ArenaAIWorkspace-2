import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

interface CoverDepth {
  begin(): number;
  cancel(job: number): void;
  accent(job: number, uri: string): Promise<string>;
}

export const coverDepth = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 17
  ? requireOptionalNativeModule<CoverDepth>('HolySicCoverDepth') : null;
