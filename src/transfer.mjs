import { generateRemoteUrl } from '@nextcloud/router';
import { getRequestToken, getCurrentUser } from '@nextcloud/auth';
import { Permission, File } from '@nextcloud/files';
import {
    getDefaultPropfind,
    parsePermissions,
} from '@nextcloud/files/dav';
import { emit } from '@nextcloud/event-bus';
import { validateDavPath } from './dav-security.mjs';

export const MAX_FILE_SIZE = 50 * 1024 * 1024;
export const MAX_ENCRYPTED_FILE_SIZE = 75 * 1024 * 1024;

const TRANSFER_TIMEOUT = 300000;
const METADATA_TIMEOUT = 10000;

function validateDavUrl(source) {
    // Reject unsafe input before the URL parser can normalise it.
    if (
        typeof source !== 'string' ||
        !source ||
        source !== source.trim() ||
        /[\\\x00-\x1f\x7f]/.test(source)
    ) {
        throw new Error('Invalid or insecure file URL');
    }

    // Accept absolute HTTPS URLs and root-relative WebDAV paths.
    // Validate the original path before URL normalisation.
    const absolute = source.match(/^https:\/\/[^/?#]+(\/[^?#]*)?$/i);

    let rawPath;

    if (absolute) {
        rawPath = absolute[1] || '/';
    } else if (
        source.startsWith('/') &&
        !source.startsWith('//') &&
        !/[?#]/.test(source)
    ) {
        rawPath = source;
    } else {
        throw new Error('Invalid or insecure file URL');
    }

    validateDavPath(rawPath);

    const user = getCurrentUser();

    if (!user) {
        throw new Error('You must be logged into Nextcloud');
    }

    const url = new URL(source, window.location.origin);

    if (
        url.origin !== window.location.origin ||
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
    ) {
        throw new Error('Invalid or insecure file URL');
    }

    const root = new URL(
        generateRemoteUrl('dav'),
        window.location.origin
    );

    const prefix = root.pathname.replace(/\/$/, '') +
        '/files/' + encodeURIComponent(user.uid);

    if (
        root.origin !== window.location.origin ||
        (
            url.pathname !== prefix &&
            !url.pathname.startsWith(prefix + '/')
        )
    ) {
        throw new Error('Unsupported WebDAV location');
    }

    validateDavPath(url.pathname);

    return url;
}

function requestHeaders() {
    const token = getRequestToken();

    if (!token) {
        throw new Error('Nextcloud session token unavailable');
    }

    return {
        requesttoken: token,
    };
}

export function validateFilename(filename) {
    if (
        typeof filename !== 'string' ||
        !filename.trim() ||
        filename === '.' ||
        filename === '..' ||
        /[\/\\\x00-\x1f\x7f]/.test(filename) ||
        new TextEncoder().encode(filename).length > 255
    ) {
        throw new Error('Invalid output filename');
    }

    return filename;
}

export function canSaveToFolder(folder) {
    return Boolean(
        folder &&
        folder.isDavResource &&
        (folder.permissions & Permission.CREATE)
    );
}

export async function readFile(node, maxSize = MAX_FILE_SIZE) {
    if (!(node.permissions & Permission.READ)) {
        throw new Error('You do not have permission to read this file');
    }

    if (node.size > maxSize) {
        throw new Error(`File exceeds the current ${maxSize / (1024 * 1024)} MiB limit`);
    }

    const url = validateDavUrl(node.encodedSource);

    const signal = AbortSignal.timeout(TRANSFER_TIMEOUT);
    const headers = requestHeaders();
    const chunks = [];
    let reader;
    let total = 0;

    try {
        const response = await fetch(url, {
            method: 'GET',
            signal,
            credentials: 'same-origin',
            redirect: 'error',
            cache: 'no-store',
            headers,
        });

        if (!response.ok) {
            throw new Error(
                'File download failed: HTTP ' + response.status
            );
        }

        if (!response.body) {
            throw new Error('File response is unavailable');
        }

        reader = response.body.getReader();

        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            chunks.push(value);
            total += value.byteLength;

            if (total > maxSize) {
                throw new Error(
                    `File exceeds the current ${maxSize / (1024 * 1024)} MiB limit`
                );
            }
        }

        const data = new Uint8Array(total);
        let offset = 0;

        for (const chunk of chunks) {
            data.set(chunk, offset);
            offset += chunk.byteLength;
        }

        return data;

    } catch (error) {
        if (reader) {
            try {
                await reader.cancel();
            } catch {
                // The connection may already be closed.
            }
        }

        if (signal.aborted) {
            throw new Error('File download timed out. Please try again.');
        }

        if (error instanceof TypeError) {
            throw new Error('File download connection failed.');
        }

        throw error;

    } finally {
        for (const chunk of chunks) {
            chunk.fill(0);
        }

        chunks.length = 0;

        if (reader) {
            reader.releaseLock();
        }
    }
}

export async function saveFile(folder, filename, data) {
    validateFilename(filename);

    if (!canSaveToFolder(folder)) {
        throw new Error('You cannot create files in this folder');
    }

    const parent = validateDavUrl(folder.encodedSource);

    const url = validateDavUrl(
        parent.href.replace(/\/$/, '') +
        '/' + encodeURIComponent(filename)
    );

    const headers = {
        ...requestHeaders(),
        'Content-Type': 'application/octet-stream',
        'If-None-Match': '*',
    };

    let response;

    try {
        response = await fetch(url, {
            method: 'PUT',
            signal: AbortSignal.timeout(TRANSFER_TIMEOUT),
            credentials: 'same-origin',
            redirect: 'error',
            headers,
            body: data,
        });
    } catch (error) {
        const reason = error.name === 'TimeoutError'
            ? 'File upload timed out.'
            : 'File upload connection failed.';

        throw new Error(
            reason +
            ' The save outcome is unknown. ' +
            'Refresh the file list before retrying.'
        );
    }

    if (response.status === 412) {
        throw new Error(
            'A file with this name already exists. Choose another filename.'
        );
    }

    if (!response.ok) {
        throw new Error('File upload failed: HTTP ' + response.status);
    }

    return true;
}

export function downloadFile(filename, data) {
    validateFilename(filename);

    const blob = new Blob([data], {
        type: 'application/octet-stream',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 30000);
}


export async function notifyFileCreated(folder, filename) {
    validateFilename(filename);

    const parent = validateDavUrl(folder.encodedSource);
    const url = validateDavUrl(
        parent.href.replace(/\/$/, '') +
        '/' + encodeURIComponent(filename)
    );

    const response = await fetch(url, {
        method: 'PROPFIND',
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        headers: {
            ...requestHeaders(),
            'Content-Type': 'application/xml; charset=utf-8',
            'Depth': '0',
        },
        body: getDefaultPropfind(),
        signal: AbortSignal.timeout(METADATA_TIMEOUT),
    });

    if (response.status !== 207) {
        throw new Error(
            'File metadata request failed: HTTP ' + response.status
        );
    }

    const xml = new DOMParser().parseFromString(
        await response.text(),
        'application/xml'
    );

    if (xml.getElementsByTagName('parsererror').length) {
        throw new Error('Invalid WebDAV metadata response');
    }

    const dav = 'DAV:';
    const oc = 'http://owncloud.org/ns';

    const responses = xml.getElementsByTagNameNS(dav, 'response');

    if (responses.length !== 1) {
        throw new Error('Unexpected WebDAV metadata response');
    }

    const hrefs = responses[0].getElementsByTagNameNS(
        dav, 'href'
    );

    if (hrefs.length !== 1 || !hrefs[0].textContent) {
        throw new Error('Missing WebDAV resource identity');
    }

    const returnedUrl = validateDavUrl(
        hrefs[0].textContent
    );

    const decodePath = pathname =>
        pathname.split('/').map(
            segment => decodeURIComponent(segment)
        ).join('/');

    if (
        decodePath(returnedUrl.pathname) !==
        decodePath(url.pathname)
    ) {
        throw new Error('WebDAV metadata resource mismatch');
    }

    const properties = new Map();
    const attributes = Object.create(null);

    for (const propstat of responses[0].getElementsByTagNameNS(
        dav, 'propstat'
    )) {
        const status = propstat.getElementsByTagNameNS(
            dav, 'status'
        )[0]?.textContent || '';

        if (status.trim().split(' ')[1] !== '200') continue;

        const prop = propstat.getElementsByTagNameNS(
            dav, 'prop'
        )[0];

        if (!prop) continue;

        for (const element of prop.children) {
            properties.set(
                element.namespaceURI + '|' + element.localName,
                element.textContent
            );

            if (![
                '__proto__',
                'constructor',
                'prototype',
            ].includes(element.localName)) {
                attributes[element.localName] = element.textContent;
            }
        }
    }

    const get = (ns, name) => properties.get(ns + '|' + name);

    // Require decimal integer metadata before numeric conversion.
    const parseDecimalInteger = value => {
        if (
            typeof value !== 'string' ||
            !value ||
            /[^0-9]/.test(value)
        ) {
            return NaN;
        }

        const number = Number(value);

        return Number.isSafeInteger(number) ? number : NaN;
    };

    const id = parseDecimalInteger(get(oc, 'fileid'));
    const permissionString = get(oc, 'permissions');
    const size = parseDecimalInteger(
        get(dav, 'getcontentlength') ?? get(oc, 'size')
    );

    if (!Number.isSafeInteger(id) || id <= 0 ||
        !permissionString ||
        !Number.isSafeInteger(size) || size < 0) {
        throw new Error('Incomplete file metadata');
    }

    const validDate = value => {
        const date = new Date(value);
        return Number.isFinite(date.getTime()) ? date : undefined;
    };

    attributes.hasPreview = attributes['has-preview'] === 'true';

    const file = new File({
        id: id,
        source: folder.source.replace(/\/$/, '') + '/' + filename,
        root: folder.root,
        owner: get(oc, 'owner-id') || getCurrentUser()?.uid,
        permissions: parsePermissions(permissionString),
        mime: get(dav, 'getcontenttype') || 'application/octet-stream',
        size,
        mtime: validDate(get(dav, 'getlastmodified')),
        crtime: validDate(get(dav, 'creationdate')),
        displayname: get(dav, 'displayname') || filename,
        attributes,
    });

    emit('files:node:created', file);
}
