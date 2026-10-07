export const defaultBrand = Object.freeze({organization_name:"NodeOS", primary_color:"#00A37A"});
export const isColor = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const rgb = (hex) => hex.slice(1).match(/../g).map(value=>parseInt(value,16));
const luminance = (color) => rgb(color).map(value=>value/255).map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4).reduce((sum,value,index)=>sum+value*[0.2126,0.7152,0.0722][index],0);
export function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
export function mix(a,b,weight){return '#'+rgb(a).map((value,index)=>Math.round(value*(1-weight)+rgb(b)[index]*weight).toString(16).padStart(2,'0')).join('');}
export function themeTokens(input,secondaryInput){
 const primary=isColor(input)?input:defaultBrand.primary_color;
 const secondary=isColor(secondaryInput)?secondaryInput:'#2563EB';
 const foreground=contrast(primary,'#ffffff')>=contrast(primary,'#000000')?'#ffffff':'#000000';
 let ink=primary;for(let i=0;contrast(ink,'#ffffff')<4.5&&i<20;i++)ink=mix(ink,'#000000',0.12);
 const secondaryForeground=contrast(secondary,'#ffffff')>=contrast(secondary,'#000000')?'#ffffff':'#000000';
 let secondaryInk=secondary;for(let i=0;contrast(secondaryInk,'#ffffff')<4.5&&i<20;i++)secondaryInk=mix(secondaryInk,'#000000',0.12);
 return {'--green':primary,'--brand':primary,'--brand-secondary':secondary,'--brand-on':foreground,'--brand-ink':ink,'--brand-soft':mix(primary,'#ffffff',0.92),'--brand-secondary-on':secondaryForeground,'--brand-secondary-ink':secondaryInk,'--brand-secondary-soft':mix(secondary,'#ffffff',0.91),'--brand-gradient':'linear-gradient(135deg, '+primary+', '+secondary+')','--sidebar':mix(primary,'#101923',0.90),'--sidebar-hover':mix(primary,'#101923',0.78),'--brand-border':mix(primary,'#ffffff',0.64)};
}

// Pure contract for future server-verified lineage. This does not authorize access.
export function resolveBrandLineage(layers){
 const result={...defaultBrand};const sources={organization_name:'platform',primary_color:'platform'};
 for(const layer of layers){
  if(typeof layer?.brand?.organization_name==='string'&&layer.brand.organization_name.trim()) {result.organization_name=layer.brand.organization_name.trim();sources.organization_name=layer.id;}
  if(isColor(layer?.brand?.primary_color)){result.primary_color=layer.brand.primary_color;sources.primary_color=layer.id;}
 }
 return {...result,sources};
}
