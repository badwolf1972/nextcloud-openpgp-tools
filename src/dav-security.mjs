export function validateDavPath(pathname) {
    if (
        typeof pathname !== 'string' ||
        !pathname.startsWith('/')
    ) {
        throw new Error('Invalid WebDAV path');
    }

    const segments = pathname.split('/').slice(1);

    // Permit a trailing slash for directory URLs.
    if (segments[segments.length - 1] === '') {
        segments.pop();
    }

    for (const segment of segments) {
        if (!segment) {
            throw new Error('Invalid empty WebDAV path component');
        }

        let decoded;

        try {
            decoded = decodeURIComponent(segment);
        } catch {
            throw new Error('Invalid WebDAV path encoding');
        }

        if (
            decoded === '.' ||
            decoded === '..' ||
            /[\/\\\x00-\x1f\x7f]/.test(decoded)
        ) {
            throw new Error('Unsafe WebDAV path component');
        }
    }

    return pathname;
}
