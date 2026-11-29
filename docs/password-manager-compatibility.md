# Password Manager Compatibility

## Bitwarden / Vaultwarden

The Bitwarden browser extension may leave a floating autofill
overlay visible after the OpenPGP Tools dialogue closes.

This has been observed in Google Chrome when using the
Bitwarden extension with a Vaultwarden server.

### Confirmed workaround

1. Open the Bitwarden browser extension.
2. Navigate to Settings > Autofill > Blocked domains.
3. Add the hostname of your Nextcloud installation.
4. Save the settings and refresh Nextcloud.

This prevents the observed autofill overlay interference.

Note that blocking a domain also affects normal Bitwarden
autofill functionality on that domain.

Official documentation:
https://bitwarden.com/help/blocking-uris/

This workaround has been successfully tested by the developer.
The underlying extension behaviour has not been resolved.
