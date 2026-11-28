import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import {
    encryptWithPassword,
    decryptWithPassword,
} from '../src/crypto.mjs';

const password = 'Temporary-Large-File-Test-Only';
const MiB = 1024 * 1024;

const sha256 = data =>
    createHash('sha256').update(data).digest('hex');

const cases = [
    { size: 1, armored: false },
    { size: 10, armored: false },
    { size: 25, armored: false },
    { size: 50, armored: false },
    { size: 50, armored: true },
];

for (const { size, armored } of cases) {
    console.log('\nTesting:', size, 'MiB',
        armored ? 'ASCII armor' : 'binary');

    const original = randomBytes(size * MiB);
    const originalHash = sha256(original);

    const startEncrypt = performance.now();

    const encrypted = await encryptWithPassword(
        original,
        'large-test.bin',
        password,
        armored
    );

    const encryptTime = performance.now() - startEncrypt;

    const startDecrypt = performance.now();

    const decrypted = await decryptWithPassword(
        encrypted,
        password
    );

    const decryptTime = performance.now() - startDecrypt;
    const decryptedHash = sha256(decrypted.data);

    assert.equal(decrypted.data.length, original.length);
    assert.equal(decryptedHash, originalHash);
    assert.equal(decrypted.filename, 'large-test.bin');

    console.log('Original SHA256: ', originalHash);
    console.log('Decrypted SHA256:', decryptedHash);
    console.log('Encrypted size:',
        (encrypted.length / MiB).toFixed(3), 'MiB');
    console.log('Encryption time:',
        (encryptTime / 1000).toFixed(3), 'seconds');
    console.log('Decryption time:',
        (decryptTime / 1000).toFixed(3), 'seconds');
    console.log('PASS: SHA256 integrity verified');
}

console.log('\nAll large file tests passed');
