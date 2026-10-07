export const defaultBrand = Object.freeze({organization_name:"NodeOS",primary_color:"#00A37A",secondary_color:"#2563EB",tertiary_color:"#172B3A"});
export const isColor = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const rgb = (hex) => hex.slice(1).match(/../g).map(value=>parseInt(value,16));
const luminance = (color) => rgb(color).map(value=>value/255).map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4).reduce((sum,value,index)=>sum+value*[0.2126,0.7152,0.0722][index],0);
export function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
export function mix(a,b,weight){return '#'+rgb(a).map((value,index)=>Math.round(value*(1-weight)+rgb(b)[index]*weight).toString(16).padStart(2,'0')).join('');}
const readableInk=(color)=>{let ink=color;for(let i=0;contrast(ink,'#ffffff')<4.5&&i<20;i++)ink=mix(ink,'#000000',0.12);return ink;};
export function themeTokens(input,secondaryInput,tertiaryInput){
 const primary=isColor(input)?input:defaultBrand.primary_color;
 const secondary=isColor(secondaryInput)?secondaryInput:defaultBrand.secondary_color;
 const tertiary=isColor(tertiaryInput)?tertiaryInput:defaultBrand.tertiary_color;
 const foreground=contrast(primary,'#ffffff')>=contrast(primary,'#000000')?'#ffffff':'#000000';
 const secondaryForeground=contrast(secondary,'#ffffff')>=contrast(secondary,'#000000')?'#ffffff':'#000000';
 return {'--green':primary,'--brand':primary,'--brand-secondary':secondary,'--brand-tertiary':tertiary,'--brand-on':foreground,'--brand-secondary-on':secondaryForeground,'--brand-ink':readableInk(primary),'--brand-secondary-ink':readableInk(secondary),'--brand-soft':mix(primary,'#ffffff',0.92),'--brand-secondary-soft':mix(secondary,'#ffffff',0.91),'--brand-tertiary-soft':mix(tertiary,'#ffffff',0.94),'--brand-gradient':'linear-gradient(135deg, '+primary+', '+secondary+')','--sidebar':mix(tertiary,'#0e1926',0.82),'--sidebar-hover':mix(tertiary,primary,0.76),'--brand-border':mix(primary,'#ffffff',0.64)};
}
export function resolveBrandLineage(layers){
 const result={...defaultBrand};const sources={organization_name:'platform',primary_color:'platform'};
 for(const layer of layers){
  if(typeof layer?.brand?.organization_name==='string'&&layer.brand.organization_name.trim()) {result.organization_name=layer.brand.organization_name.trim();sources.organization_name=layer.id;}
  if(isColor(layer?.brand?.primary_color)){result.primary_color=layer.brand.primary_color;sources.primary_color=layer.id;}
 }
 return {...result,sources};
}