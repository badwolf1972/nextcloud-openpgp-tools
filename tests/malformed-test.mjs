import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { generateKey } from 'openpgp';

import {
    encryptWithPassword,
    decryptWithPassword,
    encryptWithPublicKey,
    decryptWithPrivateKey,
} from '../src/crypto.mjs';

const password = 'Temporary-Malformed-Test-Only';
const original = new TextEncoder().encode(
    'OpenPGP malformed input test'
);

const malformedMessages = [
    ['Empty binary input', new Uint8Array(0)],
    ['Empty text input', ''],
    ['Random binary data', randomBytes(1024)],
    ['Ordinary plaintext', original],
    ['Ordinary text string', 'This is not an OpenPGP message'],
    ['Empty ASCII armor',
        '-----BEGIN PGP MESSAGE-----\n\n' +
        '-----END PGP MESSAGE-----'],
    ['Invalid ASCII armor',
        '-----BEGIN PGP MESSAGE-----\n\n' +
        '!!!!INVALID!!!!\n' +
        '-----END PGP MESSAGE-----'],
    ['Incomplete ASCII armor',
        '-----BEGIN PGP MESSAGE-----\n'],
];

for (const [label, message] of malformedMessages) {
    await assert.rejects(
        () => decryptWithPassword(message, password)
    );

    console.log('PASS: Rejected message -', label);
}

console.log('Generating temporary RSA 3072-bit test keys...');

const { publicKey, privateKey } = await generateKey({
    type: 'rsa',
    rsaBits: 3072,
    userIDs: [{
        name: 'Malformed Input Test',
        email: 'test@example.invalid',
    }],
    passphrase: password,
    format: 'armored',
});

const encrypted = await encryptWithPublicKey(
    original,
    'test.txt',
    publicKey
);

const malformedKeys = [
    ['Empty binary key', new Uint8Array(0)],
    ['Empty text key', ''],
    ['Random binary key', randomBytes(1024)],
    ['Ordinary text key', 'This is not an OpenPGP key'],
    ['Malformed armored key',
        '-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n' +
        '!!!!INVALID!!!!\n' +
        '-----END PGP PUBLIC KEY BLOCK-----'],
];

for (const [label, key] of malformedKeys) {
    await assert.rejects(
        () => encryptWithPublicKey(
            original, 'test.txt', key
        )
    );

    console.log('PASS: Encryption rejected -', label);

    await assert.rejects(
        () => decryptWithPrivateKey(
            encrypted, key, password
        )
    );

    console.log('PASS: Decryption rejected -', label);
}

await assert.rejects(
    () => decryptWithPrivateKey(
        encrypted, publicKey, password
    )
);

console.log('PASS: Public key rejected for decryption');

// Confirm valid operations still work after malformed inputs.
const recovered = await decryptWithPrivateKey(
    encrypted, privateKey, password
);

assert.deepEqual(recovered.data, original);

console.log('PASS: Valid key operation after malformed inputs');

const passwordEncrypted = await encryptWithPassword(
    original, 'test.txt', password
);

const passwordRecovered = await decryptWithPassword(
    passwordEncrypted, password
);

assert.deepEqual(passwordRecovered.data, original);

console.log('PASS: Valid password operation after malformed inputs');

console.log('All malformed input tests passed');
