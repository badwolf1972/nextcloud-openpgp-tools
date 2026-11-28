import assert from 'node:assert/strict';
import * as openpgp from 'openpgp';

import {
    decryptWithPassword,
    decryptWithPrivateKey,
} from '../src/crypto.mjs';

const MiB = 1024 * 1024;
const password = 'Temporary-Plaintext-Limit-Test';
const original = new Uint8Array(51 * MiB);

const config = {
    preferredCompressionAlgorithm:
        openpgp.enums.compression.uncompressed,
    aeadProtect: false,
};

const createMessage = () => openpgp.createMessage({
    binary: original,
    filename: 'oversized-plaintext.bin',
});

const checkRejection = async (operation, label) => {
    await assert.rejects(
        operation,
        error => {
            console.log('Rejection message:', error.message);
            return error.message ===
                'Decrypted file exceeds the 50 MiB limit';
        }
    );

    console.log('PASS:', label);
};

console.log('Original size:', original.length, 'bytes');

const passwordEncrypted = await openpgp.encrypt({
    message: await createMessage(),
    passwords: [password],
    format: 'binary',
    config,
});

console.log(
    'Password encrypted size:',
    passwordEncrypted.length,
    'bytes'
);

assert.ok(passwordEncrypted.length > 50 * MiB);
assert.ok(passwordEncrypted.length < 75 * MiB);

await checkRejection(
    () => decryptWithPassword(passwordEncrypted, password),
    'Oversized password-encrypted plaintext rejected'
);

passwordEncrypted.fill(0);

console.log('Generating temporary RSA 3072-bit test keys...');

const { privateKey, publicKey } = await openpgp.generateKey({
    type: 'rsa',
    rsaBits: 3072,
    userIDs: [{
        name: 'Plaintext Limit Test',
        email: 'test@example.invalid',
    }],
    passphrase: password,
    format: 'armored',
});

const encryptionKey = await openpgp.readKey({
    armoredKey: publicKey,
});

const keyEncrypted = await openpgp.encrypt({
    message: await createMessage(),
    encryptionKeys: encryptionKey,
    format: 'binary',
    config,
});

console.log(
    'Public key encrypted size:',
    keyEncrypted.length,
    'bytes'
);

assert.ok(keyEncrypted.length > 50 * MiB);
assert.ok(keyEncrypted.length < 75 * MiB);

await checkRejection(
    () => decryptWithPrivateKey(
        keyEncrypted, privateKey, password
    ),
    'Oversized public-key-encrypted plaintext rejected'
);

keyEncrypted.fill(0);
original.fill(0);

console.log('All plaintext size protection tests passed');
