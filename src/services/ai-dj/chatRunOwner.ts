// A chat turn belongs to the selected endpoint/grants and conversation, not its sheet's visibility.
import type {AiSettingsV1} from '../ai/settings/settingsRepository';
export function chatRunAuthority(settings:AiSettingsV1, config:{baseUrl?:string;modelId?:string;apiFormat?:string}|undefined){
 const relevant=(feature:string)=>['ai-dj','ai-dj-agent','ai-dj-search'].includes(feature);
 return JSON.stringify([settings.masterEnabled,settings.providerProfileId,settings.modelId,
   config?.baseUrl,config?.modelId,config?.apiFormat,settings.enabledFeatureIds.filter(relevant).sort(),
   [...settings.remoteDataCategories].sort(),settings.memory.useLocally,settings.memory.shareWithProvider,
   settings.memory.inferredPreferences,settings.consents.filter(r=>relevant(r.featureId)).map(r=>
     [r.featureId,r.providerId,r.policyVersion,r.grantedAt,[...r.categories].sort()]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
}
