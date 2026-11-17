import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCep} from './cep.mjs';

test('accepts 8-digit CEP without hyphen', () => {
 assert.equal(normalizeCep('12345678'), '12345678');
});

test('accepts 5-3 CEP with hyphen and returns 8 digits', () => {
 assert.equal(normalizeCep('12345-678'), '12345678');
});

test('accepts CEP with spaces only at the edges (trim)', () => {
 assert.equal(normalizeCep(' 12345-678 '), '12345678');
});

test('rejects CEP with space in the middle', () => {
 assert.equal(normalizeCep('12345 678'), null);
});

test('rejects CEP with hyphen in wrong position', () => {
 assert.equal(normalizeCep('123-45678'), null);
});

test('rejects CEP with double hyphen', () => {
 assert.equal(normalizeCep('12345--678'), null);
});

test('rejects 7-digit CEP', () => {
 assert.equal(normalizeCep('1234567'), null);
});

test('rejects 9-digit CEP', () => {
 assert.equal(normalizeCep('123456789'), null);
});

test('rejects empty string', () => {
 assert.equal(normalizeCep(''), null);
});

test('rejects string with only spaces', () => {
 assert.equal(normalizeCep('   '), null);
});

test('rejects CEP with letters', () => {
 assert.equal(normalizeCep('abcde-123'), null);
});

test('rejects number type', () => {
 assert.equal(normalizeCep(12345678), null);
});

test('rejects undefined', () => {
 assert.equal(normalizeCep(undefined), null);
});

test('rejects null', () => {
 assert.equal(normalizeCep(null), null);
});

test('rejects object type', () => {
 assert.equal(normalizeCep({}), null);
});

test('rejects array type', () => {
 assert.equal(normalizeCep([]), null);
});

test('rejects boolean type', () => {
 assert.equal(normalizeCep(true), null);
});

// --- Casos de borda ---

test('rejects control character \\u0000 inside CEP', () => {
 assert.equal(normalizeCep('1234\u00005678'), null);
});

test('rejects tab character inside CEP', () => {
 assert.equal(normalizeCep('1234\t5678'), null);
});

test('rejects newline character inside CEP', () => {
 assert.equal(normalizeCep('1234\n5678'), null);
});

test('rejects CEP starting with hyphen', () => {
 assert.equal(normalizeCep('-12345678'), null);
});

test('rejects CEP ending with hyphen', () => {
 assert.equal(normalizeCep('12345678-'), null);
});

test('rejects 6-digit CEP (below valid range)', () => {
 assert.equal(normalizeCep('123456'), null);
});

test('rejects 10-digit CEP (above valid range)', () => {
 assert.equal(normalizeCep('1234567890'), null);
});

test('rejects CEP with dots', () => {
 assert.equal(normalizeCep('12.34.567.8'), null);
});

test('rejects CEP with injection characters < > " \' ; ,', () => {
 assert.equal(normalizeCep('<script>12345</script>'), null);
 assert.equal(normalizeCep("12345'678"), null);
 assert.equal(normalizeCep('12345;678'), null);
});

test('accepts valid CEP 01001000 (real São Paulo CEP)', () => {
 assert.equal(normalizeCep('01001000'), '01001000');
});

test('accepts valid CEP 01001-000 (with hyphen)', () => {
 assert.equal(normalizeCep('01001-000'), '01001000');
});

test('rejects CEP with only hyphen separators and no digits', () => {
 assert.equal(normalizeCep('-'), null);
});

test('rejects single digit', () => {
 assert.equal(normalizeCep('1'), null);
});

test('rejects string with mixed letters and digits', () => {
 assert.equal(normalizeCep('ABC12-345'), null);
});
