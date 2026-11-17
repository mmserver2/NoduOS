/** Convert sampled states to intervals; never infer a state over a reporting gap. */
export function summarizeParking(samples, fromMs, toMs, staleMs=45000){
 if(!Number.isFinite(fromMs)||!Number.isFinite(toMs)||toMs<=fromMs)throw new Error('Período inválido');
 const sorted=samples.map(x=>({at:Date.parse(x.observed_at),state:x.state,revision:String(x.revision||'')})).filter(x=>Number.isFinite(x.at)&&x.at<=toMs&&['free','occupied','unknown'].includes(x.state)).sort((a,b)=>a.at-b.at);
 const segments=[];
 const push=(start,end,state)=>{if(end<=start)return;const previous=segments[segments.length-1];if(previous&&previous.state===state&&previous.end===start)previous.end=end;else segments.push({start,end,state});};
 let cursor=fromMs, previous=null;
 for(const item of sorted){
  if(item.at<=fromMs){previous=item;continue;}
  const boundary=Math.min(item.at,toMs);
  if(previous){const expiry=Math.max(cursor,Math.min(boundary,previous.at+staleMs));push(cursor,expiry,previous.state);push(expiry,boundary,'unknown');}
  else push(cursor,boundary,'unknown');
  cursor=boundary;previous=item;if(cursor>=toMs)break;
 }
 if(cursor<toMs){if(previous){const expiry=Math.max(cursor,Math.min(toMs,previous.at+staleMs));push(cursor,expiry,previous.state);push(expiry,toMs,'unknown');}else push(cursor,toMs,'unknown');}
 const totals={free:0,occupied:0,unknown:0};for(const segment of segments)totals[segment.state]+=segment.end-segment.start;
 return {segments:segments.map(segment=>({...segment,start:new Date(segment.start).toISOString(),end:new Date(segment.end).toISOString(),durationMs:segment.end-segment.start})),totals,entries:segments.filter((segment,index)=>segment.state==='occupied'&&index>0&&segments[index-1].state==='free').length};
}
