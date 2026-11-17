import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSchedule,bookingPeriod,validateCancellation,localInstant} from './cowork-schedule.mjs';

const schedule=validateSchedule({timezone:'America/Sao_Paulo',days:{0:null,1:{open:'08:00',close:'19:00'},2:{open:'08:00',close:'19:00'},3:{open:'08:00',close:'19:00'},4:{open:'08:00',close:'19:00'},5:{open:'08:00',close:'19:00'},6:null},halfShifts:[{id:'morning',label:'Manhã',start:'08:00',end:'12:00'},{id:'afternoon',label:'Tarde',start:'13:00',end:'18:00'}],leadMinutes:60,bufferMinutes:15,exceptions:{'2026-10-26':null}});

test('turnos e fuso geram o intervalo real, sem ocupar o dia inteiro',()=>{
 const period=bookingPeriod(schedule,{date:'2026-10-27',mode:'half',shiftId:'morning'},new Date('2026-10-21T12:00:00Z'));
 assert.equal(period.startAt.toISOString(),'2026-10-27T11:00:00.000Z');
 assert.equal(period.endAt.toISOString(),'2026-10-27T15:00:00.000Z');
 assert.equal(period.label,'Manhã');
});
test('bloqueia dia fechado, horário fora da operação e reserva sem antecedência',()=>{
 assert.throws(()=>bookingPeriod(schedule,{date:'2026-10-26',mode:'full'},new Date('2026-10-21T12:00:00Z')));
 assert.throws(()=>bookingPeriod(schedule,{date:'2026-10-27',mode:'hour',time:'18:00',hours:2},new Date('2026-10-21T12:00:00Z')));
 assert.throws(()=>bookingPeriod(schedule,{date:'2026-10-27',mode:'hour',time:'08:00',hours:1},new Date('2026-10-27T10:30:00Z')));
});
test('rejeita configuração incompleta, horário inexistente e cancelamento ambíguo',()=>{
 assert.throws(()=>validateSchedule({...schedule,halfShifts:[]}));
 assert.throws(()=>localInstant('2026-03-08','02:30','America/New_York'));
 assert.deepEqual(validateCancellation({cutoffHours:24,refundPercent:100}),{cutoffHours:24,refundPercent:100});
 assert.throws(()=>validateCancellation({cutoffHours:24,refundPercent:50}));
});
