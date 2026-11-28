import assert from 'node:assert/strict';
import * as openpgp from 'openpgp';

import {
    decryptWithPassword,
} from '../src/crypto.mjs';

const MiB = 1024 * 1024;
const password = 'Temporary-Decompression-Test-Only';

const original = new Uint8Array(51 * MiB);

const message = await openpgp.createMessage({
    binary: original,
    filename: 'oversized-test.bin',
});

const encrypted = await openpgp.encrypt({
    message,
    passwords: [password],
    format: 'binary',
    config: {
        preferredCompressionAlgorithm:
            openpgp.enums.compression.zlib,
        aeadProtect: false,
    },
});

console.log('Original size:', original.length, 'bytes');
console.log('Encrypted size:', encrypted.length, 'bytes');

assert.ok(encrypted.length < MiB);

await assert.rejects(
    () => decryptWithPassword(encrypted, password),
    error => {
        console.log('Rejection message:', error.message);
        return /decompress|size|limit/i.test(error.message);
    }
);

console.log('PASS: Oversized compressed message rejected');
