import { showOpenPGPDialog } from './dialog.mjs';
import { registerFileAction } from '@nextcloud/files';

const lockIcon = `<svg xmlns="http://www.w3.org/2000/svg"
    width="24" height="24" viewBox="0 0 24 24">
    <path fill="currentColor"
    d="M17 8h-1V6a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v10
    a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2z
    M10 6a2 2 0 0 1 4 0v2h-4V6zm2 11a2 2 0 1 1
    0-4 2 2 0 0 1 0 4z"/>
</svg>`;

const unlockIcon = `<svg xmlns="http://www.w3.org/2000/svg"
    width="24" height="24" viewBox="0 0 24 24">
    <path fill="currentColor"
    d="M17 8h-7V6a2 2 0 0 1 4 0h2a4 4 0 0 0-8 0v2H7
    a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2
    V10a2 2 0 0 0-2-2zm-5 9a2 2 0 1 1 0-4
    2 2 0 0 1 0 4z"/>
</svg>`;

const isSingleFile = ({ nodes }) =>
    nodes.length === 1 &&
    nodes[0].type === 'file' &&
    nodes[0].isDavResource &&
    (nodes[0].permissions & 1) !== 0;

registerFileAction({
    id: 'openpgp-tools-encrypt',
    displayName: () => 'Encrypt with OpenPGP',
    iconSvgInline: () => lockIcon,
    enabled: isSingleFile,
    order: 60,
    exec: async ({ nodes, folder }) => {
        return showOpenPGPDialog(nodes[0], folder, false);
    },
});

registerFileAction({
    id: 'openpgp-tools-decrypt',
    displayName: () => 'Decrypt with OpenPGP',
    iconSvgInline: () => unlockIcon,
    enabled: ({ nodes }) =>
        isSingleFile({ nodes }) &&
        /\.(pgp|gpg|asc)$/i.test(nodes[0].basename),
    order: 61,
    exec: async ({ nodes, folder }) => {
        return showOpenPGPDialog(nodes[0], folder, true);
    },
});

console.info('OpenPGP Tools v0.1.0 loaded');
