import { generateRemoteUrl } from '@nextcloud/router';
import { getRequestToken, getCurrentUser } from '@nextcloud/auth';
import { Permission } from '@nextcloud/files';

export const MAX_FILE_SIZE = 50 * 1024 * 1024;

function validateDavUrl(source) {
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

export async function readFile(node) {
    if (!(node.permissions & Permission.READ)) {
        throw new Error('You do not have permission to read this file');
    }

    if (node.size > MAX_FILE_SIZE) {
        throw new Error('File exceeds the current 50 MiB limit');
    }

    const url = validateDavUrl(node.encodedSource);

    const response = await fetch(url, {
        method: 'GET',
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        headers: requestHeaders(),
    });

    if (!response.ok) {
        throw new Error('File download failed: HTTP ' + response.status);
    }

    if (!response.body) {
        throw new Error('File response is unavailable');
    }

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            total += value.byteLength;

            if (total > MAX_FILE_SIZE) {
                await reader.cancel();
                throw new Error('File exceeds the current 50 MiB limit');
            }

            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }

    const data = new Uint8Array(total);
    let offset = 0;

    for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return data;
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

    const response = await fetch(url, {
        method: 'PUT',
        credentials: 'same-origin',
        redirect: 'error',
        headers: {
            ...requestHeaders(),
            'Content-Type': 'application/octet-stream',
            'If-None-Match': '*',
        },
        body: data,
    });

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
