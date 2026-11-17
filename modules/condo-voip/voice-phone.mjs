export function normalizeVoicePhone(number,countryCode='55'){
 const invalid=()=>{throw Object.assign(Error('Confira o país e o número de celular.'),{status:400,code:'VOIP_PHONE_INVALID'});};
 if(typeof countryCode!=='string'||!/^\d{1,3}$/.test(countryCode)||countryCode.startsWith('0')||typeof number!=='string')invalid();
 const value=number.trim();if(!/^\+?[0-9 ()-]+$/.test(value))invalid();
 let national=value.replace(/[^0-9]/g,'');
 if(value.startsWith('+')){if(!national.startsWith(countryCode))invalid();national=national.slice(countryCode.length);}
 else if(countryCode==='55'&&national.startsWith('55')&&national.length===13)national=national.slice(2);
 const international=countryCode+national;
 if(!/^\d{6,14}$/.test(national)||international.length<8||international.length>15||(countryCode==='55'&&!/^\d{10,11}$/.test(national)))invalid();
 return {countryCode,national,international};
}
