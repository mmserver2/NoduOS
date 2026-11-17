// Locate the end without assuming the device exposes a count. Each probe reads
// one record only; capped searches fail explicitly instead of hiding events.
export async function findHistoryEnd(fetchPage, hint = 0) {
 let low = 0, high = Math.max(1, hint);
 if (hint > 0 && (await fetchPage(hint - 1)).length === 0) high = 1;
 while ((await fetchPage(high - 1)).length > 0) {
  low = high;
  if (high >= 1048576) throw new Error('HISTORY_LIMIT_EXCEEDED');
  high = Math.min(high * 2, 1048576);
 }
 while (low + 1 < high) {
  const middle = Math.floor((low + high) / 2);
  if ((await fetchPage(middle - 1)).length) low = middle; else high = middle;
 }
 return low;
}

// Read an overlapping tail even when a full device rotates old entries while
// its total count stays unchanged; also advance through any larger backlog.
export async function readHistoryWindow(fetchPage, previousEnd, pageSize = 50) {
 let end=previousEnd;
 let reset=false;
 let start=Math.max(0,end-pageSize);
 let recent=await fetchPage(start,pageSize);
 if(start+recent.length<end){
  reset=true;
  end=await findHistoryEnd(fetchPage);
  start=Math.max(0,end-pageSize);
  recent=await fetchPage(start,pageSize);
 }
 const newer=await fetchPage(end,pageSize);
 return {records:[...recent,...newer],end:end+newer.length,start,reset};
}

export async function readHistoricalBatch(fetchPage, offset, complete, options = {}) {
 const {pageSize=50,maxPages=5}=options;
 if(complete)return {records:[],offset,complete:true};
 const records=[];let next=offset;
 for(let i=0;i<maxPages;i++){
  const page=await fetchPage(next,pageSize);
  records.push(...page);next+=page.length;
  if(page.length<pageSize)return {records,offset:next,complete:true};
 }
 return {records,offset:next,complete:false};
}

export function needsBackfillRestart(offset, end, reset) {
 return reset || offset > end;
}
