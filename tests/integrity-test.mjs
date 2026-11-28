import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import {
    encryptWithPassword,
    decryptWithPassword,
} from '../src/crypto.mjs';

const password = 'Temporary-Integrity-Test-Only';
const original = randomBytes(65536);

const encrypted = await encryptWithPassword(
    original,
    'integrity-test.bin',
    password
);

const corrupted = Uint8Array.from(encrypted);
corrupted[corrupted.length - 10] ^= 0xff;

await assert.rejects(
    () => decryptWithPassword(corrupted, password)
);

console.log('PASS: Modified encrypted data rejected');

const truncated = encrypted.slice(0, -32);

await assert.rejects(
    () => decryptWithPassword(truncated, password)
);

console.log('PASS: Truncated encrypted data rejected');

const empty = new Uint8Array(0);

const encryptedEmpty = await encryptWithPassword(
    empty,
    'empty.txt',
    password
);

const decryptedEmpty = await decryptWithPassword(
    encryptedEmpty,
    password
);

assert.equal(decryptedEmpty.data.length, 0);

console.log('PASS: Empty file encryption and decryption');
console.log('All integrity tests passed');
