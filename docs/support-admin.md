# Support report administration

Support administrators are granted through Firebase Authentication custom claims. Never expose a public role-assignment endpoint.

## Provision the initial administrators

1. Configure the backend runtime with the existing Firebase Admin service-account variables.
2. Set `ADMIN_UIDS` to the comma-separated Firebase Authentication UIDs approved by the project owner.
3. Run `npm run admin:grant` from the backend repository in a trusted environment with access to the Firebase Admin service account.
4. Remove `ADMIN_UIDS` from the runtime environment after provisioning. The script preserves existing custom claims and adds `admin: true`.
5. Have each administrator sign out and sign back in (or force-refresh their Firebase ID token) so the new claim is included.

The script is intended for trusted operator execution only. Do not expose it as an HTTP route or run it from a browser.

## Report workflow

- Users submit reports while signed in and see only their own status at `GET /api/v1/support-reports/mine`.
- Administrators use the protected `/admin` endpoints to list reports, view full descriptions, update statuses, and add private notes.
- Supported statuses: `received`, `in_review`, `resolved`, and `closed`.
- User-facing responses do not include internal admin notes.
- User ownership is derived from the verified Firebase token, never from a client-supplied UID.

## Retention

Reports carry an `expiresAt` timestamp. Firestore TTL must be enabled on the `supportReports.expiresAt` field separately if automatic deletion is required.