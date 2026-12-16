// A chat turn belongs to the selected endpoint/grants and conversation, not its sheet's visibility.
import {generationFor} from '../ai/providers/generationProfiles';
import type {AiSettingsV1} from '../ai/settings/settingsRepository';
export function chatRunAuthority(settings:AiSettingsV1, config:{baseUrl?:string;modelId?:string;apiFormat?:string;requestPublicSummary?:boolean;compatibilityMode?:boolean;streamingEnabled?:boolean;compactTools?:boolean;customHeaderNames?:readonly string[];allowInsecureHttp?:boolean}|undefined){
 const relevant=(feature:string)=>['ai-dj','ai-dj-agent','ai-dj-search'].includes(feature);
 return JSON.stringify([settings.masterEnabled,settings.providerProfileId,settings.modelId,
   config?.baseUrl,config?.modelId,config?.apiFormat,config?.requestPublicSummary===true,config?.compatibilityMode===true,config?.streamingEnabled??!config?.compatibilityMode,config?.compactTools===true,[...(config?.customHeaderNames??[])].sort(),config?.allowInsecureHttp===true,settings.enabledFeatureIds.filter(relevant).sort(),
   [...settings.remoteDataCategories].sort(),settings.memory.useLocally,settings.memory.shareWithProvider,
   settings.memory.inferredPreferences,settings.memory.explicitRequests,settings.memory.reviewRevision??0,settings.memory.requestedSince??0,settings.consents.filter(r=>relevant(r.featureId)).map(r=>
     [r.featureId,r.providerId,r.policyVersion,r.grantedAt,[...r.categories].sort()]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
}

/** Compare the adapter's actual post-credential route to the one the person authorized. No keys or secret values. */
export function chatRouteMatches(route:import('../ai/contracts/types').AiTransferBinding,expected:import('../ai/providers/customOpenAiCompatible').CustomProviderConfig|undefined){
 return !!expected&&route.baseUrl===expected.baseUrl&&route.modelId===expected.modelId&&route.apiFormat===expected.apiFormat&&
   (route.streamingEnabled??!route.compatibilityMode)===(expected.streamingEnabled??!expected.compatibilityMode)&&
   !!route.compactTools===!!expected.compactTools&&!!route.compatibilityMode===!!expected.compatibilityMode&&
   !!route.requestPublicSummary===!!expected.requestPublicSummary&&
   JSON.stringify(generationFor(route))===JSON.stringify(generationFor(expected))&&
   route.allowInsecureHttp===expected.allowInsecureHttp&&JSON.stringify([...route.customHeaderNames].sort())===JSON.stringify([...expected.customHeaderNames].sort());
}
