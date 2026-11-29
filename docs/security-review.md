# OpenPGP Tools - Internal Security Review

Version: 0.1.0
Review date: 2026-11-29

## Dependency assessment

npm audit reports six moderate findings originating
from a single minimatch denial-of-service advisory:

GHSA-g3hv-75wg-m249

Installed dependencies:
- minimatch 9.0.9
- webdav 5.11.0
- OpenPGP.js 6.3.3

esbuild output analysis:
- JavaScript bundle: 903868 bytes
- Generated CSS: 9246 bytes
- minimatch contribution: 0 bytes
- webdav contribution: 0 bytes
- OpenPGP.js contribution: 373466 bytes

The affected minimatch code is not included in the
distributed browser bundle.

Forced dependency downgrades have been rejected.
Dependencies must be reviewed before each release.

The release package must exclude node_modules.

## Security limitations

Cryptographic processing takes place in the browser.
Users must trust their Nextcloud server and browser.

JavaScript cannot guarantee secure erasure of memory.

Saving decrypted files to Nextcloud exposes plaintext
to the server.

This is a preliminary internal security review,
not an independent security audit.

## Final security hardening

Completed on 2026-11-29.

- Strict WebDAV URL validation before URL normalisation.
- Rejection of unsafe and ambiguous path components.
- Same-origin HTTPS enforcement.
- Strict decimal validation of file metadata.
- File size and decompression limits.
- Protection against accidental file overwriting.
- Best-effort clearing of sensitive byte buffers.
- Recipient fingerprint confirmation.
- Password strength guidance.
- Keyboard navigation and modal focus isolation.

## Final validation

All 221 automated test cases passed.

All 10 final live browser regression checks passed.

GnuPG interoperability and large-file processing
were successfully tested.

Security-tested Git commit: b73c3a0
Security-tested Git tag: v0.1.0-security-tested

No independent external security audit has been performed.
