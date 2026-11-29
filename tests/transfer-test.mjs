import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('');
globalThis.DOMParser = dom.window.DOMParser;
globalThis.testFileEvents = [];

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
        export class File {
            constructor(properties) {
                Object.assign(this, properties);
            }
        }
    `,
    '@nextcloud/files/dav': `
        export const getDefaultPropfind = () => '';
        export const parsePermissions = () => 31;
    `,
    '@nextcloud/event-bus': `
        export const emit = (name, file) => {
            globalThis.testFileEvents.push({ name, file });
        };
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
    notifyFileCreated,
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

    // Reject unsafe URLs before making network requests.
    let networkCalls = 0;

    globalThis.fetch = async () => {
        networkCalls++;
        throw new Error('Unexpected network request');
    };

    const unsafeUrls = [
        ['Empty URL', ''],
        ['Null URL', null],
        ['Undefined URL', undefined],
        ['Numeric URL', 123],
        ['Leading whitespace', ' ' + prefix + '/file.bin'],
        ['Trailing whitespace', prefix + '/file.bin '],
        ['Raw backslash', prefix + '/folder\\file.bin'],
        ['Raw tab', prefix + '/fi\tle.bin'],
        ['Raw newline', prefix + '/fi\nle.bin'],
        ['Raw carriage return', prefix + '/fi\rle.bin'],
        ['Raw null byte', prefix + '/file\x00.bin'],
        ['Raw DEL character', prefix + '/file\x7f.bin'],
        ['Internal parent traversal',
            prefix + '/folder/../file.bin'],
        ['Internal current directory',
            prefix + '/./file.bin'],
        ['Encoded internal parent traversal',
            prefix + '/folder/%2e%2e/file.bin'],
        ['Encoded current directory',
            prefix + '/%2e/file.bin'],
        ['Mixed encoded traversal',
            prefix + '/folder/.%2e/file.bin'],

        ['External domain',
            'https://external.example.invalid/file.bin'],

        ['Insecure HTTP',
            prefix.replace('https:', 'http:') + '/file.bin'],

        ['Another user',
            root + '/files/anotheruser/file.bin'],

        ['Misleading username prefix',
            root + '/files/testuser2/file.bin'],

        ['Embedded credentials',
            prefix.replace('https://', 'https://user:pass@') +
            '/file.bin'],

        ['Query string',
            prefix + '/file.bin?test=1'],

        ['URL fragment',
            prefix + '/file.bin#test'],

        ['Directory traversal',
            prefix + '/%2e%2e/anotheruser/file.bin'],

        ['Encoded slash',
            prefix + '/folder%2Ffile.bin'],

        ['Encoded backslash',
            prefix + '/folder%5Cfile.bin'],

        ['Outside WebDAV namespace',
            origin + '/index.php'],

        ['Malformed percent encoding',
            prefix + '/file%ZZ.bin'],

        ['Encoded null byte',
            prefix + '/file%00.bin'],
    ];

    for (const [label, encodedSource] of unsafeUrls) {
        await assert.rejects(
            () => readFile({
                ...node,
                encodedSource,
            }),
            /Invalid|Unsupported|Unsafe/
        );

        assert.equal(networkCalls, 0);

        console.log('PASS: Rejected URL -', label);
    }

    // Reject unsafe upload destinations.
    for (const [label, encodedSource] of unsafeUrls) {
        await assert.rejects(
            () => saveFile({
                ...folder,
                encodedSource,
            }, 'output.pgp', data),
            /Invalid|Unsupported|Unsafe/
        );

        assert.equal(networkCalls, 0);

        console.log('PASS: Rejected upload URL -', label);
    }

    // Reject unsafe output filenames.
    const unsafeFilenames = [
        '',
        '   ',
        '.',
        '..',
        '../output.pgp',
        'folder/output.pgp',
        'folder\\output.pgp',
        'file\x00.pgp',
        'file\n.pgp',
        'file\r.pgp',
        'a'.repeat(256),
    ];

    for (const filename of unsafeFilenames) {
        await assert.rejects(
            () => saveFile(folder, filename, data),
            /Invalid output filename/
        );

        assert.equal(networkCalls, 0);

        console.log(
            'PASS: Rejected filename -',
            JSON.stringify(filename)
        );
    }

    // Reject downloads without read permission.
    await assert.rejects(
        () => readFile({
            ...node,
            permissions: 0,
        }),
        /permission to read/
    );

    assert.equal(networkCalls, 0);

    console.log('PASS: Download permission enforcement');

    // Reject uploads without create permission.
    await assert.rejects(
        () => saveFile({
            ...folder,
            permissions: 0,
        }, 'output.pgp', data),
        /cannot create files/
    );

    assert.equal(networkCalls, 0);

    console.log('PASS: Upload permission enforcement');

    // Reject uploads to non-WebDAV locations.
    await assert.rejects(
        () => saveFile({
            ...folder,
            isDavResource: false,
        }, 'output.pgp', data),
        /cannot create files/
    );

    assert.equal(networkCalls, 0);

    console.log('PASS: Non-WebDAV destination rejected');

    // Valid URL compatibility tests.
    const validPaths = [
        'ordinary',
        'My%20Documents',
        'caf%C3%A9',
        '100%25%20complete',
        'literal%2520',
        '%E6%97%A5%E6%9C%AC%E8%AA%9E',
        'Test%20%5B2026%5D',
        'Test%20%231',
    ];

    for (const component of validPaths) {
        const absolutePath = prefix + '/' + component;

        for (const relative of [false, true]) {
            const source = relative
                ? new URL(absolutePath).pathname
                : absolutePath;

            const label = relative ? 'relative' : 'absolute';

            globalThis.fetch = async (url, options) => {
                assert.equal(url.href, absolutePath + '/test.bin');
                assert.equal(options.method, 'GET');
                return new Response(data);
            };

            assert.deepEqual(
                await readFile({
                    ...node,
                    encodedSource: source + '/test.bin',
                }),
                data
            );

            console.log(
                'PASS: Valid download URL -', label, component
            );

            globalThis.fetch = async (url, options) => {
                assert.equal(url.href, absolutePath + '/output.pgp');
                assert.equal(options.method, 'PUT');
                assert.deepEqual(options.body, data);
                return new Response(null, { status: 201 });
            };

            assert.equal(
                await saveFile({
                    ...folder,
                    encodedSource: source,
                }, 'output.pgp', data),
                true
            );

            console.log(
                'PASS: Valid upload URL -', label, component
            );
        }
    }

    // WebDAV metadata validation.
    const metadataFolder = {
        ...folder,
        source: prefix,
        root: '/files/testuser',
    };

    const metadataPath = new URL(
        prefix + '/output.pgp'
    ).pathname;

    const metadataProperties = `
        <oc:fileid>12345</oc:fileid>
        <oc:permissions>RGDNVW</oc:permissions>
        <d:getcontentlength>4</d:getcontentlength>
        <d:getcontenttype>application/octet-stream</d:getcontenttype>
        <d:displayname>output.pgp</d:displayname>
        <oc:owner-id>testuser</oc:owner-id>
        <oc:has-preview>false</oc:has-preview>
    `;

    const resourceResponse = (
        href = metadataPath,
        properties = metadataProperties,
        status = '200 OK'
    ) => `
        <d:response>
            <d:href>${href}</d:href>
            <d:propstat>
                <d:prop>${properties}</d:prop>
                <d:status>HTTP/1.1 ${status}</d:status>
            </d:propstat>
        </d:response>
    `;

    const wrapMetadata = responses => `
        <d:multistatus
            xmlns:d="DAV:"
            xmlns:oc="http://owncloud.org/ns">
            ${responses}
        </d:multistatus>
    `;

    const validMetadata = wrapMetadata(resourceResponse());

    // Successful metadata lookup.
    globalThis.testFileEvents.length = 0;

    globalThis.fetch = async (url, options) => {
        assert.equal(url.href, prefix + '/output.pgp');
        assert.equal(options.method, 'PROPFIND');
        assert.equal(options.headers.Depth, '0');
        assert.equal(options.headers.requesttoken, 'test-token');
        assert.equal(options.credentials, 'same-origin');
        assert.equal(options.redirect, 'error');
        assert.equal(options.cache, 'no-store');
        assert.ok(options.signal instanceof AbortSignal);

        return new Response(validMetadata, { status: 207 });
    };

    await notifyFileCreated(metadataFolder, 'output.pgp');

    assert.equal(globalThis.testFileEvents.length, 1);

    const event = globalThis.testFileEvents[0];

    assert.equal(event.name, 'files:node:created');
    assert.equal(event.file.id, 12345);
    assert.equal(event.file.size, 4);
    assert.equal(event.file.owner, 'testuser');
    assert.equal(event.file.source, prefix + '/output.pgp');
    assert.equal(event.file.displayname, 'output.pgp');

    console.log('PASS: Valid metadata and file-created event');

    // A genuine zero-byte file must remain valid.
    globalThis.testFileEvents.length = 0;

    globalThis.fetch = async () => new Response(
        validMetadata.replace(
            '<d:getcontentlength>4</d:getcontentlength>',
            '<d:getcontentlength>0</d:getcontentlength>'
        ),
        { status: 207 }
    );

    await notifyFileCreated(metadataFolder, 'output.pgp');

    assert.equal(globalThis.testFileEvents.length, 1);
    assert.equal(globalThis.testFileEvents[0].file.size, 0);

    console.log('PASS: Zero-byte file metadata');

    // Reject malformed numeric metadata.
    const invalidNumbers = [
        ['Empty', ''],
        ['Whitespace', '   '],
        ['Fractional', '1.5'],
        ['Hexadecimal', '0x10'],
        ['Scientific notation', '1e3'],
        ['Unsafe integer', '9007199254740992'],
        ['Explicit positive sign', '+4'],
        ['Infinity', 'Infinity'],
    ];

    for (const [label, value] of invalidNumbers) {
        for (const [field, original] of [
            ['d:getcontentlength', '4'],
            ['oc:fileid', '12345'],
        ]) {
            globalThis.testFileEvents.length = 0;

            const xml = validMetadata.replace(
                `<${field}>${original}</${field}>`,
                `<${field}>${value}</${field}>`
            );

            globalThis.fetch = async () =>
                new Response(xml, { status: 207 });

            await assert.rejects(
                () => notifyFileCreated(
                    metadataFolder, 'output.pgp'
                ),
                /Incomplete file metadata/
            );

            assert.equal(globalThis.testFileEvents.length, 0);

            console.log(
                'PASS: Rejected numeric metadata -',
                field, label
            );
        }
    }

    // Invalid metadata must never emit a file-created event.
    const invalidMetadata = [
        [
            'Malformed XML',
            '<root><broken></root>',
            /Invalid WebDAV metadata response/
        ],
        [
            'Missing resource response',
            wrapMetadata(''),
            /Unexpected WebDAV metadata response/
        ],
        [
            'Multiple resource responses',
            wrapMetadata(resourceResponse() + resourceResponse()),
            /Unexpected WebDAV metadata response/
        ],
        [
            'Missing resource identity',
            validMetadata.replace(
                '<d:href>' + metadataPath + '</d:href>', ''
            ),
            /Missing WebDAV resource identity/
        ],
        [
            'Mismatched filename',
            wrapMetadata(resourceResponse(
                metadataPath.replace('output.pgp', 'wrong.pgp')
            )),
            /WebDAV metadata resource mismatch/
        ],
        [
            'External resource identity',
            wrapMetadata(resourceResponse(
                'https://external.example.invalid/output.pgp'
            )),
            /Invalid or insecure file URL/
        ],
        [
            'Missing file ID',
            validMetadata.replace(
                '<oc:fileid>12345</oc:fileid>', ''
            ),
            /Incomplete file metadata/
        ],
        [
            'Invalid file ID',
            validMetadata.replace(
                '<oc:fileid>12345</oc:fileid>',
                '<oc:fileid>invalid</oc:fileid>'
            ),
            /Incomplete file metadata/
        ],
        [
            'Negative file size',
            validMetadata.replace(
                '<d:getcontentlength>4</d:getcontentlength>',
                '<d:getcontentlength>-1</d:getcontentlength>'
            ),
            /Incomplete file metadata/
        ],
        [
            'Missing permissions',
            validMetadata.replace(
                '<oc:permissions>RGDNVW</oc:permissions>', ''
            ),
            /Incomplete file metadata/
        ],
        [
            'Unsuccessful property status',
            wrapMetadata(resourceResponse(
                metadataPath, metadataProperties, '404 Not Found'
            )),
            /Incomplete file metadata/
        ],
    ];

    for (const [label, xml, expected] of invalidMetadata) {
        globalThis.testFileEvents.length = 0;

        globalThis.fetch = async () =>
            new Response(xml, { status: 207 });

        await assert.rejects(
            () => notifyFileCreated(metadataFolder, 'output.pgp'),
            expected
        );

        assert.equal(globalThis.testFileEvents.length, 0);

        console.log('PASS: Rejected metadata -', label);
    }

    // Unexpected HTTP status.
    globalThis.testFileEvents.length = 0;

    globalThis.fetch = async () =>
        new Response(null, { status: 403 });

    await assert.rejects(
        () => notifyFileCreated(metadataFolder, 'output.pgp'),
        /File metadata request failed: HTTP 403/
    );

    assert.equal(globalThis.testFileEvents.length, 0);

    console.log('PASS: Metadata HTTP failure');

    // Potentially dangerous property names.
    const suspiciousProperties = metadataProperties + `
        <oc:__proto__>unexpected</oc:__proto__>
        <oc:constructor>unexpected</oc:constructor>
        <oc:prototype>unexpected</oc:prototype>
    `;

    globalThis.fetch = async () => new Response(
        wrapMetadata(resourceResponse(
            metadataPath, suspiciousProperties
        )),
        { status: 207 }
    );

    await notifyFileCreated(metadataFolder, 'output.pgp');

    assert.equal(globalThis.testFileEvents.length, 1);

    const attributes =
        globalThis.testFileEvents[0].file.attributes;

    assert.equal(Object.getPrototypeOf(attributes), null);

    for (const name of [
        '__proto__', 'constructor', 'prototype'
    ]) {
        assert.equal(Object.hasOwn(attributes, name), false);
    }

    console.log('PASS: Dangerous metadata properties excluded');

    console.log('All transfer tests passed');

} finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window;
}
