import assert from 'node:assert/strict';

import {
    validateDavPath,
} from '../src/dav-security.mjs';

const prefix = '/nextcloud/remote.php/dav/files/testuser';

const validPaths = [
    prefix,
    prefix + '/',
    prefix + '/document.txt',
    prefix + '/My%20Documents/file.pgp',
    prefix + '/100%25.txt',
    prefix + '/caf%C3%A9.txt',
    prefix + '/file%23one.txt',
    prefix + '/file%3Fone.txt',
    prefix + '/file%5B1%5D.txt',
    prefix + '/folder/subfolder/file.asc',
    prefix + '/literal%2520.txt',
];

const invalidPaths = [
    prefix + '/%2e%2e/file.txt',
    prefix + '/../file.txt',
    prefix + '/%2e/file.txt',
    prefix + '/folder%2Ffile.txt',
    prefix + '/folder%2ffile.txt',
    prefix + '/folder%5Cfile.txt',
    prefix + '/file%00.txt',
    prefix + '/file%0A.txt',
    prefix + '/file%0D.txt',
    prefix + '/file%7F.txt',
    prefix + '/file%ZZ.txt',
    prefix + '/file%.txt',
    prefix + '//file.txt',
    prefix + '/%C0%AFfile.txt',
    'relative/path.txt',
];

for (const path of validPaths) {
    assert.equal(validateDavPath(path), path);
    console.log('PASS: Accepted', path);
}

for (const path of invalidPaths) {
    assert.throws(() => validateDavPath(path));
    console.log('PASS: Rejected', path);
}

console.log(
    'All WebDAV path tests passed:',
    validPaths.length + invalidPaths.length
);
