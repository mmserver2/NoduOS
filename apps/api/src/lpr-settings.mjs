export const DEFAULT_LPR_SETTINGS=Object.freeze({minConfidence:0.85,votes:2,cooldownSeconds:60});
export function validateLprSettings(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Object.assign(new Error('Configuração LPR inválida'),{status:400,code:'LPR_SETTINGS_INVALID'});
 const keys=['minConfidence','votes','cooldownSeconds'];
 if(Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))throw Object.assign(new Error('Configuração LPR incompleta'),{status:400,code:'LPR_SETTINGS_INVALID'});
 const {minConfidence,votes,cooldownSeconds}=value;
 if(typeof minConfidence!=='number'||!Number.isFinite(minConfidence)||minConfidence<.5||minConfidence>.99||
    !Number.isInteger(votes)||votes<2||votes>5||!Number.isInteger(cooldownSeconds)||cooldownSeconds<10||cooldownSeconds>3600)
  throw Object.assign(new Error('Parâmetros LPR fora dos limites'),{status:400,code:'LPR_SETTINGS_INVALID'});
 return {minConfidence,votes,cooldownSeconds};
}
