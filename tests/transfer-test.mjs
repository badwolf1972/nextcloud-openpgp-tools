import assert from 'node:assert/strict';
import { build } from 'esbuild';

const origin = 'https://nextcloud.example.invalid';
const root = origin + '/remote.php/dav';
const prefix = root + '/files/testuser';

globalThis.window = {
    location: { origin },
};

const mocks = {
    '@nextcloud/router': `
        export const generateRemoteUrl = () =>
            '${root}';
    `,
    '@nextcloud/auth': `
        export const getRequestToken = () => 'test-token';
        export const getCurrentUser = () => ({
            uid: 'testuser'
        });
    `,
    '@nextcloud/files': `
        export const Permission = {
            READ: 1,
            CREATE: 4
        };
        export class File {}
    `,
    '@nextcloud/files/dav': `
        export const getDefaultPropfind = () => '';
        export const parsePermissions = () => 31;
    `,
    '@nextcloud/event-bus': `
        export const emit = () => {};
    `,
};

const result = await build({
    entryPoints: ['src/transfer.mjs'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    plugins: [{
        name: 'mock-nextcloud',
        setup(builder) {
            builder.onResolve(
                { filter: /^@nextcloud\// },
                args => ({
                    path: args.path,
                    namespace: 'mock',
                })
            );

            builder.onLoad(
                { filter: /.*/, namespace: 'mock' },
                args => {
                    assert.ok(
                        Object.hasOwn(mocks, args.path),
                        'Unexpected dependency: ' + args.path
                    );

                    return {
                        contents: mocks[args.path],
                        loader: 'js',
                    };
                }
            );
        },
    }],
});

const originalFetch = globalThis.fetch;

// Prevent all real network access during testing.
globalThis.fetch = async () => {
    throw new Error('Unexpected network request');
};

const {
    readFile,
    saveFile,
} = await import(
    'data:text/javascript;base64,' +
    Buffer.from(result.outputFiles[0].text).toString('base64')
);

const node = {
    permissions: 1,
    size: 4,
    encodedSource: prefix + '/test.bin',
};

const folder = {
    permissions: 4,
    isDavResource: true,
    encodedSource: prefix,
};

const data = new Uint8Array([1, 2, 3, 4]);

try {
    // Successful download.
    globalThis.fetch = async (url, options) => {
        assert.equal(url.href, node.encodedSource);
        assert.equal(options.method, 'GET');
        assert.equal(options.redirect, 'error');
        assert.equal(options.credentials, 'same-origin');
        assert.equal(options.headers.requesttoken, 'test-token');
        assert.ok(options.signal instanceof AbortSignal);

        return new Response(data);
    };

    assert.deepEqual(await readFile(node), data);
    console.log('PASS: Successful download');

    // Failed download.
    globalThis.fetch = async () => {
        throw new TypeError('Simulated network failure');
    };

    await assert.rejects(
        () => readFile(node),
        /File download connection failed/
    );

    console.log('PASS: Download connection failure');

    // Successful upload.
    globalThis.fetch = async (url, options) => {
        assert.equal(url.href, prefix + '/output.pgp');
        assert.equal(options.method, 'PUT');
        assert.equal(options.headers['If-None-Match'], '*');
        assert.equal(options.headers.requesttoken, 'test-token');
        assert.deepEqual(options.body, data);
        assert.ok(options.signal instanceof AbortSignal);

        return new Response(null, { status: 201 });
    };

    assert.equal(
        await saveFile(folder, 'output.pgp', data),
        true
    );

    console.log('PASS: Successful upload');

    // Failed upload.
    globalThis.fetch = async () => {
        throw new TypeError('Simulated network failure');
    };

    await assert.rejects(
        () => saveFile(folder, 'output.pgp', data),
        /save outcome is unknown/
    );

    console.log('PASS: Upload connection failure');

    // Upload timeout.
    globalThis.fetch = async () => {
        throw new DOMException(
            'Simulated timeout',
            'TimeoutError'
        );
    };

    await assert.rejects(
        () => saveFile(folder, 'output.pgp', data),
        /File upload timed out.*save outcome is unknown/
    );

    console.log('PASS: Upload timeout error handling');

    // HTTP error responses.
    for (const [status, expected] of [
        [412, /already exists/],
        [403, /HTTP 403/],
        [507, /HTTP 507/],
    ]) {
        globalThis.fetch = async () =>
            new Response(null, { status });

        await assert.rejects(
            () => saveFile(folder, 'output.pgp', data),
            expected
        );

        console.log('PASS: Upload HTTP', status);
    }

    // Actual timeout signal expiry with a shortened timer.
    const originalTimeout = AbortSignal.timeout;

    try {
        AbortSignal.timeout = () => originalTimeout(20);

        globalThis.fetch = async (url, options) =>
            new Promise((resolve, reject) => {
                const keepAlive = setTimeout(() => {
                    reject(new Error('Timeout signal did not fire'));
                }, 1000);

                options.signal.addEventListener('abort', () => {
                    clearTimeout(keepAlive);
                    reject(options.signal.reason);
                }, { once: true });
            });

        await assert.rejects(
            () => readFile(node),
            /File download timed out/
        );

        console.log('PASS: Actual download timeout');

        await assert.rejects(
            () => saveFile(folder, 'output.pgp', data),
            /File upload timed out.*save outcome is unknown/
        );

        console.log('PASS: Actual upload timeout');

    } finally {
        AbortSignal.timeout = originalTimeout;
    }

    // Interrupted download after receiving partial data.
    const partial = new Uint8Array([11, 22, 33, 44]);
    let reads = 0;

    globalThis.fetch = async () => new Response(
        new ReadableStream({
            pull(controller) {
                if (reads++ === 0) {
                    controller.enqueue(partial);
                } else {
                    controller.error(
                        new TypeError('Simulated interruption')
                    );
                }
            },
        }, { highWaterMark: 0 })
    );

    await assert.rejects(
        () => readFile(node),
        /File download connection failed/
    );

    assert.ok(partial.every(byte => byte === 0));

    console.log('PASS: Interrupted download and buffer cleanup');

    // Stream exceeds limit despite acceptable file metadata.
    const oversized = new Uint8Array([1, 2, 3, 4, 5]);
    let cancelled = false;

    globalThis.fetch = async () => new Response(
        new ReadableStream({
            start(controller) {
                controller.enqueue(oversized);
            },
            cancel() {
                cancelled = true;
            },
        })
    );

    await assert.rejects(
        () => readFile(node, 4),
        /File exceeds the current/
    );

    assert.equal(cancelled, true);
    assert.ok(oversized.every(byte => byte === 0));

    console.log('PASS: Oversized stream rejected and cleared');

    // Successful download clears temporary chunks.
    const chunk = new Uint8Array([10, 20, 30, 40]);

    globalThis.fetch = async () => new Response(
        new ReadableStream({
            start(controller) {
                controller.enqueue(chunk);
                controller.close();
            },
        })
    );

    const downloaded = await readFile(node);

    assert.deepEqual(
        downloaded,
        new Uint8Array([10, 20, 30, 40])
    );

    assert.ok(chunk.every(byte => byte === 0));

    console.log('PASS: Successful download buffer cleanup');

    console.log('All transfer tests passed');

} finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window;
}
