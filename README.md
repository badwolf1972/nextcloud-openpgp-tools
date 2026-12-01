# OpenPGP Tools for Nextcloud

<p align="center">
  <img src="img/banner.png" alt="OpenPGP Tools" width="800">
</p>

Client-side OpenPGP file encryption and decryption
integrated directly into the Nextcloud Files interface.

**Available from the [Nextcloud App Store](https://apps.nextcloud.com/apps/openpgp_tools).**

## Features

- Password-based file encryption and decryption.
- Public-key encryption and private-key decryption.
- Binary and ASCII-armored OpenPGP output.
- Support for armored and binary OpenPGP keys.
- Support for passphrase-protected private keys.
- Save processed files directly into Nextcloud.
- Download processed files to your computer.
- Automatic file-list updates after saving.
- Protection against accidental file overwriting.
- Original files remain unchanged.
- No external cryptographic services required.

## Screenshots

### Encryption and decryption

<p align="center">
  <img src="img/encrypt.png" alt="OpenPGP encryption dialogue" width="45%">
  <img src="img/decrypt.png" alt="OpenPGP decryption dialogue" width="45%">
</p>

### Nextcloud Files integration

OpenPGP Tools integrates directly into the existing
Nextcloud Files action menu.

<p align="center">
  <img src="img/file-menu.png" alt="OpenPGP file action menu" width="212">
</p>

## Requirements

- Nextcloud 35.
- HTTPS connection.
- A modern web browser.

OpenPGP Tools uses a locally bundled copy of
OpenPGP.js 6.3.3.

## Installation

Extract the application into your Nextcloud apps
directory, ensuring the application directory is
named openpgp_tools.

Enable OpenPGP Tools through the Nextcloud
administration interface or using OCC:

    php occ app:enable openpgp_tools

Run OCC as your web server user.

## Usage

### Encrypting files

1. Open the Nextcloud Files application.
2. Open the action menu beside a file.
3. Select Encrypt with OpenPGP.
4. Choose password or public-key encryption.
5. Enter the password or select the recipient's key.
6. Verify the recipient fingerprint when using a key.
7. Choose binary or ASCII-armored output.
8. Choose the output filename and destination.
9. Select Encrypt.

### Decrypting files

1. Open the action menu beside a .pgp, .gpg or .asc file.
2. Select Decrypt with OpenPGP.
3. Choose password or private-key decryption.
4. Enter the password or select your private key.
5. Enter the private-key passphrase if required.
6. Choose the output filename and destination.
7. Select Decrypt.

Decrypted files are downloaded by default.

## Security and privacy

Cryptographic operations are performed within the
browser using OpenPGP.js.

Passwords, private keys and key passphrases are not
intentionally transmitted to the Nextcloud server.

Users must trust their Nextcloud server, browser
and installed browser extensions.

Sensitive byte buffers are cleared where practical.
JavaScript does not guarantee complete memory erasure.

Saving decrypted files to Nextcloud stores plaintext
on the server. Existing sharing permissions and
server access policies may apply.

Forgotten encryption passwords and lost private
keys cannot be recovered by OpenPGP Tools.

Always retain secure backups of your private keys.

## Current limitations

- Maximum plaintext file size: 50 MiB.
- Maximum encrypted input size: 75 MiB.
- Maximum private or public key file size: 1 MiB.
- Maximum decompressed message size: 50 MiB.
- Single-file processing.
- Nextcloud 35 compatibility.
- No built-in key generation or key management.
- No digital signing or signature verification.

Compressed OpenPGP messages near the plaintext
size limit may be rejected because packet overhead
counts towards the decompression limit.

## Testing

Version 0.1.0 has passed:

- 221 automated test cases.
- Live Nextcloud browser regression tests.
- GnuPG interoperability tests.
- Large-file encryption and decryption tests.
- Message integrity and malformed input tests.
- WebDAV URL and metadata validation tests.
- Keyboard accessibility tests.

The application has undergone internal security
review but has not been independently security audited.

## Known compatibility issues

Some password-manager browser extensions may
interfere with the encryption dialogue.

See docs/password-manager-compatibility.md
for the confirmed Bitwarden workaround.

## Development

Install dependencies:

    npm ci

Build the browser bundle:

    ./node_modules/.bin/esbuild src/main.js \
        --bundle \
        --platform=browser \
        --format=iife \
        --minify \
        --outfile=js/main.js \
        --metafile=build-meta.json

Run automated tests:

    npm test

Run large-file tests:

    npm run test:large

Development and testing were performed using Node.js 24.

## Licence

GNU Affero General Public License, version 3 or later.

Third-party components retain their respective licences.

## Author

Martin Cooper
