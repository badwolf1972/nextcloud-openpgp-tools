import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { generateKey } from 'openpgp';

import {
    encryptWithPublicKey,
    decryptWithPrivateKey,
} from '../src/crypto.mjs';

const original = randomBytes(65536);
const passphrase = 'Temporary-Key-Test-Only';

console.log('Generating temporary RSA 3072-bit test keys...');

const { publicKey, privateKey } = await generateKey({
    type: 'rsa',
    rsaBits: 3072,
    userIDs: [{
        name: 'OpenPGP Tools Test',
        email: 'test@example.invalid',
    }],
    passphrase,
    format: 'armored',
});

const unrelated = await generateKey({
    type: 'rsa',
    rsaBits: 3072,
    userIDs: [{
        name: 'Unrelated Test Key',
        email: 'unrelated@example.invalid',
    }],
    passphrase,
    format: 'armored',
});

for (const armored of [false, true]) {
    const encrypted = await encryptWithPublicKey(
        original,
        'test.bin',
        publicKey,
        armored
    );

    const result = await decryptWithPrivateKey(
        encrypted,
        privateKey,
        passphrase
    );

    assert.deepEqual(Buffer.from(result.data), original);
    assert.equal(result.filename, 'test.bin');

    console.log(
        'PASS: Public/private key encryption',
        armored ? '(ASCII armor)' : '(binary)'
    );

    await assert.rejects(
        () => decryptWithPrivateKey(
            encrypted,
            privateKey,
            'IncorrectPassphrase'
        )
    );

    console.log(
        'PASS: Incorrect private key passphrase rejected'
    );

    await assert.rejects(
        () => decryptWithPrivateKey(
            encrypted,
            unrelated.privateKey,
            passphrase
        )
    );

    console.log('PASS: Unrelated private key rejected');
}

console.log('All public/private key tests passed');
