import test from 'node:test';
import assert from 'node:assert/strict';
import {deviceProfileById,canRegisterDeviceProfile} from './device-profiles.mjs';

test('AMT 2018 E Smart may be inventoried while remaining in homologation',()=>{
 const profile=deviceProfileById('intelbras.amt-2018-e-smart');
 assert.equal(profile.status,'catalog');
 assert.equal(profile.scheme,'tcp');
 assert.equal(canRegisterDeviceProfile(profile),true);
 assert.deepEqual(profile.features,[]);
});

test('unhomologated camera and facial profiles remain blocked',()=>{
 assert.equal(canRegisterDeviceProfile(deviceProfileById('hikvision.ds-2cd2043g2-i')),false);
 assert.equal(canRegisterDeviceProfile(deviceProfileById('hikvision.ds-k1t341cmf')),false);
});

test('ready profiles remain registerable',()=>{
 assert.equal(canRegisterDeviceProfile(deviceProfileById('hikvision.ds-k1t671m-l')),true);
 assert.equal(canRegisterDeviceProfile(null),false);
});
