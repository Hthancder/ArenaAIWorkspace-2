// JS side of the local HolySicAudioSession native module (iOS builds only; null elsewhere).

import { requireOptionalNativeModule } from 'expo';

export interface NativeOutputPort {
  name: string;
  /** AVAudioSession.Port raw value: Speaker, Headphones, USBAudio, BluetoothA2DPOutput, AirPlay… */
  type: string;
  uid: string;
  channels: number;
}

export interface NativeRouteInfo {
  sampleRate: number;
  preferredSampleRate: number;
  outputs: NativeOutputPort[];
  outputVolume: number;
  ioBufferDuration: number;
  outputLatency: number;
}

// No route names, application identity or content is exposed to scheduling.
export interface ScheduledAudioState {
  generation:number;
  outputEpoch?:number;
  other:boolean;
  secondary:boolean;
  interrupted:boolean;
  hasOutput:boolean;
  volume:number;
}
export interface HolySicAudioSessionNative {
  armSilentPair?(player:unknown,generation:number):string;
  pairEdge?(uri:string,tail:boolean):Promise<import('../../src/services/audio/phraseJoin').Edge&{pilot:number[]}>;
  beginPair?():string;
  releasePair?(ticket:string):void;
  pairTrimVersion?():number;
  jukeboxClockVersion?():number;
  renderJukebox?(ticket:string,paths:string[],stamps:string[],trim:number[][],out:number[][],into:number[][]):Promise<string>;
  renderPair?(ticket:string,uris:string[],stamps:string[],out:number[],into:number[],trim:number[],full:boolean):Promise<string>;
  scheduledAudioState?():ScheduledAudioState;
  claimScheduledAudio?(player:unknown,generation:number):string;
  releaseScheduledAudio?(player:unknown,unmute:boolean):void;
  addListener(event:'onScheduledAudioLoss',cb:(event:{ticket:string; reason?:'output'|'foreground'|'interrupted'})=>void):{remove():void};
  setTrackCommands?(enabled:boolean):Promise<void>;
  addListener(event:'onClockChange',cb:()=>void):{remove():void};
  addListener(event:'onTrackCommand', cb:(e:{action:'prev'|'next'})=>void):{remove():void};
  prepareCue?(encoded:string):Promise<boolean>;
  playCue?(encoded:string, volume:number):Promise<boolean>;
  stopCue?():Promise<void>;
  getRoute(): NativeRouteInfo;
  setPreferredSampleRate(rate: number): Promise<NativeRouteInfo>;
  resetPreferredSampleRate(): Promise<NativeRouteInfo>;
  /** iPhone (hardware) volume 0…1 */
  getSystemVolume(): number;
  /** move the real system volume; false when no window / slider is available */
  setSystemVolume(value: number): Promise<boolean>;
  /** open the native AirPlay / Bluetooth output picker */
  showRoutePicker(): Promise<boolean>;
  addListener(event: 'onRouteChange', cb: (r: NativeRouteInfo) => void): { remove(): void };
  addListener(event: 'onSystemVolume', cb: (e: { volume: number }) => void): { remove(): void };
}

export const HolySicAudioSessionModule =
  requireOptionalNativeModule<HolySicAudioSessionNative>('HolySicAudioSession');
