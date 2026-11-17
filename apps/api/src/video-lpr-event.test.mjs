import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLprEvent} from './video-lpr-event.mjs';
const now=Date.parse('2026-11-03T12:00:00Z');
const event={id:'fc53d973-85bd-4b17-a1d4-cbd68002a306',deviceId:'5e367d9e-0eda-4231-bc15-7a1138900595',plate:'ABC1D23',confidence:.96,observedAt:'2026-11-03T11:59:00Z'};
test('accepts Brazilian plate and normalizes timestamp',()=>assert.equal(validateLprEvent(event,now).observedAt,'2026-11-03T11:59:00.000Z'));
test('rejects invalid plates, confidence and unscoped identifiers',()=>{for(const patch of [{plate:'ABC12345'},{plate:'abc1d23'},{confidence:NaN},{confidence:1.1},{deviceId:'invalid'}])assert.throws(()=>validateLprEvent({...event,...patch},now))});
test('rejects stale, future and ambiguous timestamps',()=>{for(const time of ['2026-10-20T00:00:00Z','2026-11-03T13:00:00Z','2026-11-03T11:59:00'])assert.throws(()=>validateLprEvent({...event,observedAt:time},now))});
