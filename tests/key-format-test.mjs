import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { generateKey } from 'openpgp';

import {
    encryptWithPublicKey,
    decryptWithPrivateKey,
} from '../src/crypto.mjs';

const original = randomBytes(65536);
const passphrase = 'Temporary-Key-Format-Test-Only';

for (const format of ['armored', 'binary']) {
    for (const protectedKey of [true, false]) {
        const label =
            format + ' / ' +
            (protectedKey ? 'protected' : 'unprotected');

        console.log('Generating test keys:', label);

        const { publicKey, privateKey } = await generateKey({
            type: 'rsa',
            rsaBits: 3072,
            userIDs: [{
                name: 'OpenPGP Key Format Test',
                email: 'test@example.invalid',
            }],
            ...(protectedKey ? { passphrase } : {}),
            format,
        });

        assert.equal(
            typeof publicKey === 'string',
            format === 'armored'
        );

        assert.equal(
            typeof privateKey === 'string',
            format === 'armored'
        );

        for (const armored of [false, true]) {
            const encrypted = await encryptWithPublicKey(
                original,
                'key-format-test.bin',
                publicKey,
                armored
            );

            const result = await decryptWithPrivateKey(
                encrypted,
                privateKey,
                protectedKey ? passphrase : ''
            );

            assert.deepEqual(
                Buffer.from(result.data),
                original
            );

            assert.equal(
                result.filename,
                'key-format-test.bin'
            );

            console.log(
                'PASS:', label,
                '/',
                armored ? 'armored output' : 'binary output'
            );
        }

        if (privateKey instanceof Uint8Array) {
            privateKey.fill(0);
        }
    }
}

console.log('All key format tests passed');
