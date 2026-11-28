import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

import {
    encryptWithPublicKey,
    decryptWithPrivateKey,
} from '../src/crypto.mjs';

const original = await readFile(
    'tests/interop/original.txt'
);

const publicKey = await readFile(
    'tests/interop/public-key.asc', 'utf8'
);

const privateKey = await readFile(
    'tests/interop/private-key.asc', 'utf8'
);

for (const armored of [false, true]) {
    const encrypted = await encryptWithPublicKey(
        original,
        'original.txt',
        publicKey,
        armored
    );

    const result = await decryptWithPrivateKey(
        encrypted,
        privateKey,
        'Temporary-Key-Test-Only'
    );

    assert.deepEqual(Buffer.from(result.data), original);
    assert.equal(result.filename, 'original.txt');

    const output = 'tests/interop/key-encrypted.' +
        (armored ? 'asc' : 'pgp');

    await writeFile(output, encrypted);

    console.log('PASS: Public/private key encryption',
        armored ? '(ASCII armor)' : '(binary)');

    await assert.rejects(
        () => decryptWithPrivateKey(
            encrypted,
            privateKey,
            'IncorrectPassphrase'
        )
    );

    console.log('PASS: Incorrect private key passphrase rejected');
}

console.log('All public/private key tests passed');
