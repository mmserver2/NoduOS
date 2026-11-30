import type {SVGProps} from 'react';

type IconProps={name:string;size?:number;className?:string;title?:string};
type Paths=readonly string[];

// A compact, local icon set keeps the product consistent without adding a
// third-party visual dependency to every route. Icons are deliberately
// monochrome: status and priority continue to be communicated by text too.
const paths:Record<string,Paths>={
  voip:['M6 3h4l2 5-3 2a13 13 0 0 0 5 5l2-3 5 2v4c0 2-2 3-4 3C9 21 3 15 3 7c0-2 1-4 3-4Z'],
  close:['m6 6 12 12M6 18 18 6'],
  plus:['M12 5v14M5 12h14'],
  refresh:['M20 7v5h-5M4 17v-5h5M6.1 6.1A8 8 0 0 1 20 12M4 12a8 8 0 0 0 13.9 5.9'],
  grid:['M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
  list:['M9 6h12M9 12h12M9 18h12M3 6h.01M3 12h.01M3 18h.01'],
  play:['m9 5 11 7-11 7V5Z'],
  edit:['m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15v5Z'],
  trash:['M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7'],
  chevron:['m9 5 7 7-7 7'],
  menu:['M4 6h16M4 12h16M4 18h16'],
  logout:['M9 4H4v16h5m6-13 5 5-5 5m-5-5h10'],
  check:['m5 12 4 4L19 6'],
  eye:['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'],
  clock:['M12 8v5l3 2m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  overview:['M4 13h6V4H4v9Zm10 7h6V4h-6v16ZM4 20h6v-3H4v3Z'],
  hierarchy:['M12 3v6m0 0H6m6 0h6M6 9v12m12-12v12M3 21h6v-4H3v4Zm12 0h6v-4h-6v4Z'],
  flat:['M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16M9 21v-5h6v5M8 8h.01M12 8h.01M16 8h.01'],
  cowork:['M4 20V5a2 2 0 0 1 2-2h8v17M14 9h4a2 2 0 0 1 2 2v9M8 8h2m-2 4h2m6 2h2m-2 3h2M2 20h20'],
  spaces:['M3 21h18M5 21V9l7-5 7 5v12M9 21v-5h6v5M9 11h.01M15 11h.01'],
  people:['M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m11-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm5 7a3 3 0 0 1 3 3v2m-2-12a3 3 0 0 1 0 5.8'],
  network:['M4 17h16M7 17V9m10 8V9M9 6a3 3 0 0 1 6 0v3H9V6Zm-1 15h8'],
  access:['M7 11V7a5 5 0 0 1 10 0v4m-12 0h14v10H5V11Zm7 4v2'],
  camera:['M4 8h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Zm13 4 5-3v10l-5-3'],
  alarm:['M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Zm-8 13h4'],
  devices:['M7 3h10v18H7zM10 18h4M9 6h6'],
  residents:['M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-7 18a7 7 0 0 1 14 0'],
  visitors:['M4 12h12m-4-4 4 4-4 4m8-9v10a2 2 0 0 1-2 2H8'],
  reservations:['M7 3v4m10-4v4M4 9h16M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 8h3v3H9z'],
  deliveries:['M4 7h11v10H4zM15 10h3l2 3v4h-5v-7Zm-7 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm9 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z'],
  maintenance:['M14 6 18 2l2 2-4 4m-4 0L4 16l4 4 8-8m-9.5-6.5 2 2'],
  notices:['M4 5h16v12H7l-3 3V5Zm4 4h8m-8 4h5'],
  documents:['M7 3h7l4 4v14H7V3Zm7 0v5h5M10 12h5m-5 4h5'],
  finance:['M12 3v18m4-14.5c-.7-.9-2-1.5-4-1.5-2.2 0-4 1.2-4 3s1.8 3 4 3 4 1.2 4 3-1.1 2.4-6.9 2.7-8 0'],
  settings:['M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.1 2.1-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.2h-3v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1-2.1-2.1.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H5.3v-3h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 2.1-2.1.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5v-.2h3v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 2.1 2.1-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.2v3h-.2a1.7 1.7 0 0 0-1.5 1Z'],
  search:['m21 21-4.4-4.4m2.4-5.1a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z'],
  arrow:['M5 12h14m-6-6 6 6-6 6'],
  sparkle:['m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Zm7 13 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z'],
  expand:['M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m11-5v3a2 2 0 0 1-2 2h-3'],
  collapse:['M9 3v4a2 2 0 0 1-2 2H3M21 9h-4a2 2 0 0 1-2-2V3M15 21v-4a2 2 0 0 1 2-2h4M3 15h4a2 2 0 0 1 2 2v4'],
  car:['M3 13l1.6-4.8A2 2 0 0 1 6.5 7h11a2 2 0 0 1 1.9 1.2L21 13v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H6v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5Z','M6 16a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm12 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z'],
  volume:['M4 9v6h4l5 4V5L8 9H4Z','M15.5 10.3a3 3 0 0 1 0 3.4'],
  mute:['M4 9v6h4l5 4V5L8 9H4Z','m16 10 4 4m0-4-4 4'],
};

const fallback:Paths=['m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z'];
const aliases:Record<string,string>={
  '◉':'overview','▦':'hierarchy','▥':'flat','▧':'cowork','⌂':'spaces','◎':'people','⌁':'network','♙':'residents','↪':'visitors','▣':'reservations','□':'deliveries','!':'alarm','⚒':'maintenance','◫':'notices','▤':'documents','♧':'documents','$':'finance','◇':'devices','✦':'notifications','?':'support','⚙':'settings',
  'access-control':'access','cowork-page':'cowork',condominiums:'spaces',financial:'finance','platform-finance':'finance',assemblies:'people',community:'spaces',support:'notices',notifications:'sparkle',partners:'people',occurrences:'alarm',maintenance:'maintenance',alarms:'alarm',cameras:'camera',devices:'devices',access:'access'
};

export function AppIcon({name,size=18,className,title}:IconProps){
 const key=paths[name]?name:(aliases[name]||'sparkle');
 const strokes:Paths=paths[key]??fallback;
 return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden={title?undefined:true} role={title?'img':undefined}>{title&&<title>{title}</title>}{strokes.map((d,index)=><path d={d} key={index}/>)}</svg>;
}

export type {IconProps};
