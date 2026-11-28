import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import {
    encryptWithPassword,
    decryptWithPassword,
} from '../src/crypto.mjs';

const original = randomBytes(65536);
const password = 'Temporary-OpenPGP-Test-Only';

for (const armored of [false, true]) {
    const encrypted = await encryptWithPassword(
        original,
        'test.bin',
        password,
        armored
    );

    const decrypted = await decryptWithPassword(
        encrypted,
        password
    );

    assert.deepEqual(
        Buffer.from(decrypted.data),
        original
    );

    assert.equal(decrypted.filename, 'test.bin');

    console.log(
        'PASS:', armored ? 'ASCII armor' : 'Binary encryption'
    );

    await assert.rejects(
        () => decryptWithPassword(encrypted, 'WrongPassword')
    );

    console.log('PASS: Incorrect password rejected');
}

console.log('All password encryption tests passed');
