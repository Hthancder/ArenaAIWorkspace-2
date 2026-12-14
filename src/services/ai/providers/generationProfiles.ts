// Optional, local generation profiles. Never accept an arbitrary provider body, endpoint,
// headers, prompt, tools, or credential here. Missing profile = pre-R26 behavior;
// a profile with no sampling fields = use the provider's sampling defaults.
import { isAiModelId, isPlainRecord } from '../contracts/validation';
import type { CustomProviderApiFormat as Format } from './customOpenAiCompatible';

export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export const VERBOSITIES = ['low', 'medium', 'high'] as const;
export const FIELD_LIMITS = {
  temperature: [0, 2], topP: [0, 1], outputTokens: [16, 8192],
  frequencyPenalty: [-2, 2], presencePenalty: [-2, 2], seed: [-2147483648, 2147483647],
} as const;
export type NumericSetting = keyof typeof FIELD_LIMITS;
const NUMERIC = Object.keys(FIELD_LIMITS) as NumericSetting[];
const CHAT_ONLY = ['frequencyPenalty', 'presencePenalty', 'seed', 'completionTokens'];
type Choices = {
  readonly effort?: (typeof EFFORTS)[number];
  readonly verbosity?: (typeof VERBOSITIES)[number];
  /** Legacy relays require max_tokens. Never send both token fields. */
  readonly completionTokens?: true;
};
export type GenerationOptions = Choices & Readonly<Partial<Record<NumericSetting, number>>>;
export type GenerationDraft = Choices & Readonly<Partial<Record<NumericSetting, string>>>;
export type GenerationKey = {readonly baseUrl:string; readonly modelId:string; readonly apiFormat:Format};
type Profile = Omit<GenerationKey,'baseUrl'> & {readonly options:GenerationOptions};
export type GenerationProfiles = {readonly baseUrl:string; readonly profiles:readonly Profile[]};
const isInteger = (k:NumericSetting) => k==='outputTokens' || k==='seed';
const inRange = (key:NumericSetting, n:unknown):n is number => {
  const [min,max]=FIELD_LIMITS[key];
  return typeof n==='number' && Number.isFinite(n) && n>=min && n<=max &&
    (isInteger(key) ? Number.isInteger(n) : Number(n.toFixed(6))===n);
};
const choice = <T extends string>(value:unknown, options:readonly T[]):value is T =>
  typeof value==='string' && options.some(x=>x===value);
const supported = (k:string,format:Format)=> format==='chat_completions'||!CHAT_ONLY.includes(k);

function normalizeOptions(raw:unknown, format:Format):GenerationOptions|undefined {
  if (!isPlainRecord(raw) || !Object.keys(raw).every(k=>supported(k,format) &&
    (choice(k,NUMERIC)||['completionTokens','effort','verbosity'].includes(k)))) return;
  const numbers: Partial<Record<NumericSetting,number>>={};
  for (const key of NUMERIC) {
    const value=raw[key];
    if (value===undefined) continue;
    if (!inRange(key,value)) return;
    numbers[key]=value;
  }
  if (raw.effort!==undefined && !choice(raw.effort,EFFORTS)) return;
  if (raw.verbosity!==undefined && !choice(raw.verbosity,VERBOSITIES)) return;
  if (raw.completionTokens!==undefined && raw.completionTokens!==true) return;
  return Object.freeze({...numbers,
    ...(raw.effort ? {effort:raw.effort}:{}),
    ...(raw.verbosity ? {verbosity:raw.verbosity}:{}),
    ...(raw.completionTokens ? {completionTokens:true as const}:{}),
  });
}

// The app owns one endpoint at a time. A replacement retires every prior override.
// A different model or API format at that endpoint keeps an independent profile.
export function normalizeGenerationProfiles(raw:unknown,baseUrl:string):GenerationProfiles|undefined {
  if (!isPlainRecord(raw) || raw.baseUrl!==baseUrl || !Array.isArray(raw.profiles) ||
      raw.profiles.length>400 || Object.keys(raw).some(k=>k!=='baseUrl'&&k!=='profiles')) return;
  const profiles:Profile[]=[];
  const seen=new Set<string>();
  for (const p of raw.profiles) {
    if (!isPlainRecord(p) || !isAiModelId(p.modelId) ||
        (p.apiFormat!=='chat_completions' && p.apiFormat!=='responses') ||
        Object.keys(p).some(k=>k!=='modelId' && k!=='apiFormat' && k!=='options')) return;
    const id=p.apiFormat+'|'+p.modelId;
    const options=normalizeOptions(p.options,p.apiFormat);
    if (!options || seen.has(id)) return;
    seen.add(id);
    profiles.push(Object.freeze({apiFormat:p.apiFormat,modelId:p.modelId,options}));
  }
  return Object.freeze({baseUrl,profiles:Object.freeze(profiles)});
}

export function generationFor(config:{baseUrl?:string;apiFormat?:string;modelId?:string;generation?:GenerationProfiles}):GenerationOptions|undefined {
  if (!config.generation || config.generation.baseUrl!==config.baseUrl) return;
  return config.generation.profiles.find(p=>p.modelId===config.modelId && p.apiFormat===config.apiFormat)?.options;
}

export function updateGeneration(current:GenerationProfiles|undefined, key:GenerationKey,
  options:GenerationOptions|undefined):GenerationProfiles|undefined {
  const {baseUrl,apiFormat,modelId}=key;
  const profiles=current?.baseUrl===baseUrl ?
    current.profiles.filter(p=>p.modelId!==modelId || p.apiFormat!==apiFormat) : [];
  if (options) profiles.push({apiFormat,modelId,options});
  if (!profiles.length) return;
  const result=normalizeGenerationProfiles({baseUrl,profiles},baseUrl);
  if (!result) throw new TypeError('Invalid generation profile');
  return result;
}

export function generationDraft(options:GenerationOptions|undefined):GenerationDraft|undefined {
  if (!options) return;
  const {effort,verbosity,completionTokens}=options;
  const text:Partial<Record<NumericSetting,string>>={};
  for(const key of NUMERIC) if(options[key]!==undefined) text[key]=String(options[key]);
  return {...text,effort,verbosity,...(completionTokens?{completionTokens}:{})};
}

export function parseGenerationDraft(draft:GenerationDraft|undefined, format:Format):
  {options?:GenerationOptions;error?:NumericSetting|'invalid'} {
  if (!draft) return {};
  const raw:Record<string,unknown>={...draft};
  for (const key of NUMERIC) {
    if (raw[key]===undefined) continue;
    const v=draft[key];
    if (typeof v!=='string' || !supported(key,format)) return {error:key};
    const text=v.trim().replace(',','.');
    if (!text) {delete raw[key];continue;}
    const valid=isInteger(key)?/^-?\d+$/:/^-?(?:\d+(?:\.\d{1,6})?|\.\d{1,6})$/;
    if (text.length>20 || !valid.test(text) || !inRange(key,Number(text))) return {error:key};
    raw[key]=Number(text);
  }
  const options=normalizeOptions(raw,format);
  return options ? {options} : {error:'invalid'};
}

/** Shared by the on-device limit preview and the network boundary. */
export function effectiveOutputTokens(bytes:number, reserve?:number, cap?:number) {
  return Math.min(cap??8192, reserve??8192, Math.max(64,Math.min(8192,Math.ceil(bytes/2))));
}
