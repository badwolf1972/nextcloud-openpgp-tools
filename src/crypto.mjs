import * as openpgp from 'openpgp';

const config = {
    aeadProtect: false,
    preferredSymmetricAlgorithm: openpgp.enums.symmetric.aes256,
};

export async function encryptWithPassword(
    data, filename, password, armored = false
) {
    if (!password) {
        throw new Error('An encryption password is required');
    }

    const message = await openpgp.createMessage({
        binary: data,
        filename,
    });

    return openpgp.encrypt({
        message,
        passwords: [password],
        format: armored ? 'armored' : 'binary',
        config,
    });
}

export async function encryptWithPublicKey(
    data, filename, publicKey, armored = false
) {
    const encryptionKey = await openpgp.readKey(
        typeof publicKey === 'string'
            ? { armoredKey: publicKey }
            : { binaryKey: publicKey }
    );

    const message = await openpgp.createMessage({
        binary: data,
        filename,
    });

    return openpgp.encrypt({
        message,
        encryptionKeys: encryptionKey,
        format: armored ? 'armored' : 'binary',
        config,
    });
}

async function readMessage(data) {
    return openpgp.readMessage(
        typeof data === 'string'
            ? { armoredMessage: data }
            : { binaryMessage: data }
    );
}

export async function decryptWithPassword(data, password) {
    const message = await readMessage(data);

    const result = await openpgp.decrypt({
        message,
        passwords: [password],
        format: 'binary',
    });

    return {
        data: result.data,
        filename: result.filename,
    };
}

export async function decryptWithPrivateKey(
    data, privateKey, passphrase = ''
) {
    let key = await openpgp.readPrivateKey(
        typeof privateKey === 'string'
            ? { armoredKey: privateKey }
            : { binaryKey: privateKey }
    );

    if (!key.isDecrypted()) {
        key = await openpgp.decryptKey({
            privateKey: key,
            passphrase,
        });
    }

    const message = await readMessage(data);

    const result = await openpgp.decrypt({
        message,
        decryptionKeys: key,
        format: 'binary',
    });

    return {
        data: result.data,
        filename: result.filename,
    };
}
