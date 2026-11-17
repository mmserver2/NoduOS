const reject=(message)=>{throw Object.assign(new Error(message),{status:400,code:'COWORK_SCHEDULE'});};
const hhmm=/^([01]\d|2[0-3]):[0-5]\d$/;
const minutes=value=>{if(typeof value!=='string'||!hhmm.test(value))reject('Informe horários no formato HH:MM.');const [h,m]=value.split(':').map(Number);return h*60+m;};
const isoDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const localParts=(instant,timezone)=>new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant).reduce((result,part)=>(result[part.type]=part.value,result),{});
export function localInstant(date,time,timezone='America/Sao_Paulo'){
 if(!isoDate(date))reject('Data inválida.');const minute=minutes(time);
 const [year,month,day]=date.split('-').map(Number);const desired=Date.UTC(year,month-1,day,Math.floor(minute/60),minute%60);
 let utc=desired;
 for(let i=0;i<3;i++){const p=localParts(new Date(utc),timezone);const observed=Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day),Number(p.hour),Number(p.minute));utc+=desired-observed;}
 const p=localParts(new Date(utc),timezone);
 if(`${p.year}-${p.month}-${p.day}`!==date||`${p.hour}:${p.minute}`!==time)reject('Horário indisponível nesta data.');
 return new Date(utc);
}
export function validateSchedule(raw){
 if(!raw||typeof raw!=='object')reject('Configure o funcionamento antes de ativar reservas.');
 const timezone=raw.timezone||'America/Sao_Paulo';try{new Intl.DateTimeFormat('en-US',{timeZone:timezone});}catch{reject('Fuso horário inválido.');}
 const days={};for(let day=0;day<7;day++){const window=raw.days?.[day];if(window===null){days[day]=null;continue;}if(!window||minutes(window.open)>=minutes(window.close))reject('Configure os horários de cada dia ou marque-o como fechado.');days[day]={open:window.open,close:window.close};}
 if(!Array.isArray(raw.halfShifts)||raw.halfShifts.length<1||raw.halfShifts.length>4)reject('Configure de um a quatro meios turnos.');
 const ids=new Set();const halfShifts=raw.halfShifts.map(shift=>{if(!shift||typeof shift.id!=='string'||!/^[a-z][a-z0-9-]{1,31}$/.test(shift.id)||ids.has(shift.id)||typeof shift.label!=='string'||!shift.label.trim()||shift.label.length>40||minutes(shift.start)>=minutes(shift.end))reject('Turno inválido ou duplicado.');ids.add(shift.id);return {id:shift.id,label:shift.label.trim(),start:shift.start,end:shift.end};});
 const leadMinutes=Number(raw.leadMinutes),bufferMinutes=Number(raw.bufferMinutes);
 if(!Number.isInteger(leadMinutes)||leadMinutes<0||leadMinutes>43200||!Number.isInteger(bufferMinutes)||bufferMinutes<0||bufferMinutes>240)reject('Antecedência ou intervalo entre reservas inválido.');
 const exceptions={};for(const [date,window] of Object.entries(raw.exceptions||{})){if(!isoDate(date)||Object.keys(exceptions).length>=100)reject('Exceção de calendário inválida.');if(window===null){exceptions[date]=null;continue;}if(!window||minutes(window.open)>=minutes(window.close))reject('Horário excepcional inválido.');exceptions[date]={open:window.open,close:window.close};}
 return {timezone,days,halfShifts,leadMinutes,bufferMinutes,exceptions};
}
export function bookingPeriod(schedule,{date,mode,time,hours,shiftId},now=new Date()){
 if(!isoDate(date)||!['hour','half','full'].includes(mode))reject('Data ou modalidade inválida.');
 const day=new Date(`${date}T12:00:00Z`).getUTCDay();const window=Object.hasOwn(schedule.exceptions,date)?schedule.exceptions[date]:schedule.days[day];if(!window)reject('O espaço está fechado nesta data.');
 let start,end,label;
 if(mode==='hour'){start=minutes(time);if(!Number.isInteger(hours)||hours<1||hours>12)reject('Escolha entre uma e doze horas.');end=start+hours*60;label=`${hours} ${hours===1?'hora':'horas'}`;}
 else if(mode==='half'){const shift=schedule.halfShifts.find(item=>item.id===shiftId);if(!shift)reject('Escolha um meio turno disponível.');start=minutes(shift.start);end=minutes(shift.end);label=shift.label;}
 else {start=minutes(window.open);end=minutes(window.close);label='Turno completo';}
 if(start<minutes(window.open)||end>minutes(window.close)||end>1440||start>=end)reject('O período está fora do horário de funcionamento.');
 const startAt=localInstant(date,`${String(Math.floor(start/60)).padStart(2,'0')}:${String(start%60).padStart(2,'0')}`,schedule.timezone);
 const endAt=localInstant(date,`${String(Math.floor(end/60)).padStart(2,'0')}:${String(end%60).padStart(2,'0')}`,schedule.timezone);
 if(startAt.getTime()<now.getTime()+schedule.leadMinutes*60000)reject('Este horário não atende à antecedência mínima.');
 if(startAt.getTime()>now.getTime()+365*86400000)reject('Escolha uma data nos próximos 365 dias.');
 return {startAt,endAt,startMinute:start,endMinute:end,label};
}
export function validateCancellation(raw){const cutoffHours=Number(raw?.cutoffHours),refundPercent=Number(raw?.refundPercent);if(!Number.isInteger(cutoffHours)||cutoffHours<0||cutoffHours>720||![0,100].includes(refundPercent))reject('Configure antecedência e estorno integral ou sem estorno.');return {cutoffHours,refundPercent};}
