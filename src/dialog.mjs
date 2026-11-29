import {
    readFile,
    downloadFile,
    saveFile,
    notifyFileCreated,
    canSaveToFolder,
    validateFilename,
    MAX_FILE_SIZE,
    MAX_ENCRYPTED_FILE_SIZE,
} from './transfer.mjs';

import {
    encryptWithPassword,
    encryptWithPublicKey,
    decryptWithPassword,
    decryptWithPrivateKey,
} from './crypto.mjs';

import { readKey } from 'openpgp';
import {
    showSuccess,
    showWarning,
} from '@nextcloud/dialogs/toast';

export function showOpenPGPDialog(node, folder, decrypt = false) {
    return new Promise(resolve => {
        const previousFocus = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'openpgp-overlay';

        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'pgp-dialog-title');
        dialog.tabIndex = -1;

        const background = new Map();
        let closed = false;
        dialog.className = 'openpgp-dialog';

        dialog.innerHTML = `
            <form autocomplete="off" data-bwignore="true">
                <h2 id="pgp-dialog-title"></h2>
                <div class="pgp-file"></div>

                <div class="pgp-field">
                    <label for="pgp-method">Method</label>
                    <select id="pgp-method">
                        <option value="password">Password</option>
                        <option value="key">OpenPGP key</option>
                    </select>
                </div>

                <div class="pgp-field" id="pgp-password-field">
                    <label for="pgp-password">Password</label>
                    <input id="pgp-password" type="password" data-bwignore="true"
                        autocomplete="new-password">
                    <div id="pgp-password-guidance" hidden>
                        <small>
                            Use a unique password of at least 16 characters
                            or a long, randomly generated passphrase.
                            Forgotten passwords cannot be recovered
                            by OpenPGP Tools.
                        </small>
                        <div id="pgp-password-warning" aria-live="polite"></div>
                    </div>
                </div>

                <div class="pgp-field" id="pgp-confirm-field">
                    <label for="pgp-confirm">Confirm password</label>
                    <input id="pgp-confirm" type="password" data-bwignore="true"
                        autocomplete="new-password">
                </div>

                <div class="pgp-field" id="pgp-key-field" hidden>
                    <label for="pgp-key">OpenPGP key file</label>
                    <input id="pgp-key" type="file"
                        accept=".asc,.pgp,.gpg,.key">
                </div>

                <div class="pgp-field" id="pgp-passphrase-field" hidden>
                    <label for="pgp-passphrase">Private key passphrase</label>
                    <input id="pgp-passphrase" type="password" data-bwignore="true"
                        autocomplete="new-password">
                </div>

                <div class="pgp-field">
                    <label for="pgp-destination">Output destination</label>
                    <select id="pgp-destination">
                        <option value="save">Save alongside original</option>
                        <option value="download">Download to this device</option>
                    </select>
                </div>

                <label class="pgp-checkbox" id="pgp-armor-field">
                    <input id="pgp-armor" type="checkbox">
                    ASCII-armoured output
                </label>

                <div class="pgp-field">
                    <label for="pgp-output">Output filename</label>
                    <input id="pgp-output" type="text">
                </div>

                <div class="pgp-notice">
                    Cryptographic processing takes place in your browser.
                    Your original file will be preserved.
                </div>

                <div class="pgp-status" role="status"
                    aria-live="polite"></div>

                <div class="pgp-buttons">
                    <button type="button" id="pgp-cancel">Cancel</button>
                    <button type="submit" class="primary"
                        id="pgp-submit"></button>
                </div>
            </form>
        `;

        const $ = id => dialog.querySelector('#' + id);

        dialog.querySelector('h2').textContent =
            decrypt ? 'Decrypt with OpenPGP' : 'Encrypt with OpenPGP';

        dialog.querySelector('.pgp-file').textContent = node.basename;

        $('pgp-submit').textContent =
            decrypt ? 'Decrypt file' : 'Encrypt file';

        dialog.querySelector('label[for="pgp-key"]').textContent =
            decrypt ? 'Private PGP key' : 'Recipient public PGP key';

        const allowSave = canSaveToFolder(folder);

        $('pgp-destination').options[0].disabled = !allowSave;
        $('pgp-destination').value =
            decrypt || !allowSave ? 'download' : 'save';

        function updateNotice() {
            const notice = dialog.querySelector('.pgp-notice');

            notice.textContent =
                'Cryptographic processing takes place in your browser. ' +
                'Your original file will be preserved.';

            if (decrypt && $('pgp-destination').value === 'save') {
                notice.textContent +=
                    ' Warning: decrypted plaintext will be stored in ' +
                    'Nextcloud and may be accessible to other users ' +
                    'with access to this folder.';
            }
        }

        $('pgp-destination').addEventListener('change', updateNotice);
        updateNotice();

        let busy = false;

        function handleKeyboard(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                if (!busy) closeDialog();
                return;
            }

            if (event.key !== 'Tab') return;

            const focusable = [...dialog.querySelectorAll(
                'input, select, button, [tabindex="0"]'
            )].filter(element =>
                !element.disabled &&
                element.getClientRects().length > 0
            );

            if (!focusable.length) {
                event.preventDefault();
                dialog.focus();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement;

            if (!focusable.includes(active) ||
                (event.shiftKey && active === first) ||
                (!event.shiftKey && active === last)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            }
        }

        function updatePasswordGuidance() {
            const enabled =
                !decrypt && $('pgp-method').value === 'password';

            const input = $('pgp-password');
            const guidance = $('pgp-password-guidance');
            const warning = $('pgp-password-warning');

            guidance.hidden = !enabled;

            if (enabled) {
                input.setAttribute(
                    'aria-describedby', 'pgp-password-guidance'
                );
            } else {
                input.removeAttribute('aria-describedby');
            }

            const length = enabled ? [...input.value].length : 0;

            const message = length > 0 && length < 16
                ? 'Warning: short passwords are easier to guess.'
                : '';

            if (warning.textContent !== message) {
                warning.textContent = message;
            }
        }

        function updateMethod() {
            const keyMode = $('pgp-method').value === 'key';

            $('pgp-password-field').hidden = keyMode;
            $('pgp-confirm-field').hidden = keyMode || decrypt;
            $('pgp-key-field').hidden = !keyMode;
            $('pgp-passphrase-field').hidden = !keyMode || !decrypt;

            $('pgp-password').value = '';
            $('pgp-confirm').value = '';
            $('pgp-passphrase').value = '';
            $('pgp-key').value = '';
            updatePasswordGuidance();
        }

        function updateFilename() {
            $('pgp-output').value = decrypt
                ? node.basename.replace(/\.(pgp|gpg|asc)$/i, '') + '.decrypted'
                : node.basename + ($('pgp-armor').checked ? '.asc' : '.pgp');
        }

        $('pgp-armor-field').hidden = decrypt;

        $('pgp-password').addEventListener(
            'input', updatePasswordGuidance
        );

        $('pgp-method').addEventListener('change', updateMethod);
        $('pgp-armor').addEventListener('change', updateFilename);

        $('pgp-cancel').addEventListener('click', () => closeDialog());

        dialog.querySelector('form').addEventListener(
            'submit', async event => {
                event.preventDefault();

                if (busy) return;

                const status = dialog.querySelector('.pgp-status');
                const controls = [...dialog.querySelectorAll(
                    'input, select, button'
                )];

                const previousStates = controls.map(c => c.disabled);

                status.classList.remove('error');

                busy = true;

                if (dialog.contains(document.activeElement)) {
                    document.activeElement.blur();
                }
                controls.forEach(c => c.disabled = true);

                let keyData;
                let data;
                let output;
                let password;
                let passphrase;
                let completed = false;
                let notification = '';
                let refreshWarning = false;

                try {
                    const keyMode = $('pgp-method').value === 'key';
                    const armored = $('pgp-armor').checked;
                    const filename = validateFilename(
                        $('pgp-output').value
                    );

                    if (filename === node.basename) {
                        throw new Error(
                            'Choose a filename different from the original'
                        );
                    }

                    password = $('pgp-password').value;
                    passphrase = $('pgp-passphrase').value;

                    if (!keyMode) {
                        if (!password) {
                            throw new Error('Please enter a password');
                        }

                        if (!decrypt &&
                            password !== $('pgp-confirm').value) {
                            throw new Error('Passwords do not match');
                        }
                    } else {
                        const keyFile = $('pgp-key').files[0];

                        if (!keyFile) {
                            throw new Error('Please select a PGP key file');
                        }

                        if (keyFile.size > 1024 * 1024) {
                            throw new Error('Key file exceeds 1 MiB');
                        }

                        keyData = new Uint8Array(
                            await keyFile.arrayBuffer()
                        );

                        const keyHeader = new TextDecoder().decode(
                            keyData.subarray(0, 100)
                        );

                        if (keyHeader.trimStart().startsWith(
                            '-----BEGIN PGP'
                        )) {
                            const keyBytes = keyData;

                            try {
                                keyData = new TextDecoder().decode(keyBytes);
                            } finally {
                                keyBytes.fill(0);
                            }
                        }

                        if (!decrypt) {
                            const key = await readKey(
                                typeof keyData === 'string'
                                    ? { armoredKey: keyData }
                                    : { binaryKey: keyData }
                            );

                            const fingerprint = key.getFingerprint()
                                .toUpperCase()
                                .match(/.{1,4}/g)
                                .join(' ');

                            if (!window.confirm(
                                'Verify the recipient fingerprint against ' +
                                'a trusted copy before continuing: ' +
                                fingerprint
                            )) {
                                status.textContent = 'Encryption cancelled.';
                                return;
                            }
                        }
                    }

                    status.textContent = 'Reading file from Nextcloud...';

                    data = await readFile(
                        node,
                        decrypt
                            ? MAX_ENCRYPTED_FILE_SIZE
                            : MAX_FILE_SIZE
                    );

                    status.textContent = decrypt
                        ? 'Decrypting file in your browser...'
                        : 'Encrypting file in your browser...';

                    if (decrypt) {
                        const header = new TextDecoder().decode(
                            data.subarray(0, 100)
                        );

                        const message = header.trimStart().startsWith(
                            '-----BEGIN PGP MESSAGE-----'
                        )
                            ? new TextDecoder().decode(data)
                            : data;

                        const result = keyMode
                            ? await decryptWithPrivateKey(
                                message, keyData, passphrase
                            )
                            : await decryptWithPassword(
                                message, password
                            );

                        output = result.data;
                    } else {
                        output = keyMode
                            ? await encryptWithPublicKey(
                                data, node.basename, keyData, armored
                            )
                            : await encryptWithPassword(
                                data, node.basename, password, armored
                            );
                    }

                    if (decrypt && output.byteLength > MAX_FILE_SIZE) {
                        throw new Error(
                            'Decrypted file exceeds the 50 MiB limit'
                        );
                    }

                    if ($('pgp-destination').value === 'save') {
                        status.textContent = 'Saving file to Nextcloud...';

                        await saveFile(folder, filename, output);

                        completed = true;
                        notification = 'File saved successfully: ' + filename;

                        status.textContent = 'Updating file list...';

                        try {
                            await notifyFileCreated(folder, filename);
                        } catch (error) {
                            refreshWarning = true;
                            console.warn(
                                'OpenPGP Tools: File-list update failed',
                                error
                            );
                        }
                    } else {
                        downloadFile(filename, output);

                        completed = true;
                        notification = decrypt
                            ? 'Decryption successful. Download requested.'
                            : 'Encryption successful. Download requested.';
                    }

                } catch (error) {
                    status.classList.add('error');
                    status.textContent =
                        error instanceof Error
                            ? error.message
                            : 'OpenPGP operation failed';
                } finally {
                    password = '';
                    passphrase = '';

                    $('pgp-password').value = '';
                    $('pgp-confirm').value = '';
                    $('pgp-passphrase').value = '';
                    $('pgp-key').value = '';
                    updatePasswordGuidance();

                    if (keyData instanceof Uint8Array) keyData.fill(0);
                    if (data instanceof Uint8Array) data.fill(0);
                    if (output instanceof Uint8Array) output.fill(0);

                    keyData = null;
                    data = null;
                    output = null;

                    busy = false;

                    controls.forEach((c, i) => {
                        c.disabled = previousStates[i];
                    });

                    if (completed) {
                        closeDialog();

                        try {
                            if (refreshWarning) {
                                showWarning(
                                    notification +
                                    '. Refresh the file list to see it.',
                                    { timeout: 10000, isHTML: false }
                                );
                            } else {
                                showSuccess(notification, {
                                    timeout: 7000,
                                    isHTML: false,
                                });
                            }
                        } catch (error) {
                            console.warn(
                                'OpenPGP Tools: Notification failed',
                                error
                            );
                            window.alert(
                                notification +
                                (refreshWarning
                                    ? '. Refresh the file list to see it.'
                                    : '')
                            );
                        }
                    }
                }
            }
        );

        function closeDialog() {
            if (closed || busy) return;
            closed = true;

            document.removeEventListener(
                'keydown', handleKeyboard, true
            );

            for (const input of dialog.querySelectorAll('input')) {
                input.value = '';
            }

            overlay.remove();

            for (const [element, state] of background) {
                element.inert = state;
            }

            if (previousFocus?.isConnected) {
                previousFocus.focus();
            }

            resolve(null);
        }

        updateMethod();
        updateFilename();

        overlay.appendChild(dialog);

        for (const element of document.body.children) {
            if (element instanceof HTMLElement) {
                background.set(element, element.inert);
                element.inert = true;
            }
        }

        document.body.appendChild(overlay);
        document.addEventListener(
            'keydown', handleKeyboard, true
        );

        $('pgp-method').focus();
    });
}
