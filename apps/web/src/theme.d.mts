export interface BrandShape {organization_name:string;primary_color:string;secondary_color:string;tertiary_color:string}
export const defaultBrand:Readonly<BrandShape>;
export function isColor(value:unknown):boolean;
export function contrast(a:string,b:string):number;
export function mix(a:string,b:string,weight:number):string;
export function themeTokens(input:string,secondaryInput?:string,tertiaryInput?:string):Record<string,string>;
export function resolveBrandLineage(layers:Array<{id:string;brand:Partial<BrandShape>}>):BrandShape & {sources:Record<string,string>};