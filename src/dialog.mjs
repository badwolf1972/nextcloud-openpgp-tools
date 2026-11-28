import { canSaveToFolder } from './transfer.mjs';

export function showOpenPGPDialog(node, folder, decrypt = false) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'openpgp-dialog';

        dialog.innerHTML = `
            <form autocomplete="off">
                <h2></h2>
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
                    <input id="pgp-password" type="password"
                        autocomplete="new-password">
                </div>

                <div class="pgp-field" id="pgp-confirm-field">
                    <label for="pgp-confirm">Confirm password</label>
                    <input id="pgp-confirm" type="password"
                        autocomplete="new-password">
                </div>

                <div class="pgp-field" id="pgp-key-field" hidden>
                    <label for="pgp-key">OpenPGP key file</label>
                    <input id="pgp-key" type="file"
                        accept=".asc,.pgp,.gpg,.key">
                </div>

                <div class="pgp-field" id="pgp-passphrase-field" hidden>
                    <label for="pgp-passphrase">Private key passphrase</label>
                    <input id="pgp-passphrase" type="password"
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

        if (!canSaveToFolder(folder)) {
            $('pgp-destination').options[0].disabled = true;
            $('pgp-destination').value = 'download';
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
        }

        function updateFilename() {
            $('pgp-output').value = decrypt
                ? node.basename.replace(/\.(pgp|gpg|asc)$/i, '') + '.decrypted'
                : node.basename + ($('pgp-armor').checked ? '.asc' : '.pgp');
        }

        $('pgp-armor-field').hidden = decrypt;

        $('pgp-method').addEventListener('change', updateMethod);
        $('pgp-armor').addEventListener('change', updateFilename);

        $('pgp-cancel').addEventListener('click', () => dialog.close());

        dialog.querySelector('form').addEventListener('submit', event => {
            event.preventDefault();

            dialog.querySelector('.pgp-status').textContent =
                'Interface test only. No files have been modified.';
        });

        dialog.addEventListener('close', () => {
            for (const input of dialog.querySelectorAll('input')) {
                input.value = '';
            }

            dialog.remove();
            resolve(null);
        }, { once: true });

        updateMethod();
        updateFilename();

        document.body.appendChild(dialog);
        dialog.showModal();
    });
}
