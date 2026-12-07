# Support report retention and handling

## What the feature stores

The authenticated endpoint `POST /api/v1/support-reports` writes a document to the Firestore `supportReports` collection. Each report contains:

- A server-generated support reference (not derived from a user ID).
- The authenticated Firebase UID.
- A category and user-provided description.
- An optional page path and room code supplied by the client.
- A status and server-generated creation timestamp.
- An `expiresAt` timestamp 90 days after creation.

The endpoint does not accept or store an email address, display name, IP address, browser fingerprint, access token, password, or payment details. The authenticated UID is the ownership key. A user can retrieve only their own receipt by reference.

## Support handling

- Reports are visible only to trusted operators with access to the backend Firestore project.
- References are intended for support follow-up; they are not authentication credentials.
- A report receipt confirms storage, not that a response has been sent or a response-time commitment exists.
- Support staff should request the reference rather than ask users to send passwords, one-time codes, tokens, or payment information.
- Do not copy report descriptions into public issue trackers without removing personal or sensitive information.

## Retention

The application assigns `expiresAt` at creation time using a 90-day retention target. **Firestore TTL must be enabled before claiming automatic deletion is active.**

In the Firebase / Google Cloud Firestore console, enable Time to live (TTL) for the `supportReports` collection group using the `expiresAt` field. Verify the TTL policy is active in the target Firebase project after deployment. Firestore TTL deletion is asynchronous, so records may remain for a period after their expiration timestamp.

Until TTL is enabled and verified, the application only records the expiration timestamp; it does not automatically delete expired reports. Operational owners must arrange manual deletion or enable TTL before production launch.

## Deployment checklist

- Deploy the backend feature branch with the existing Firebase Admin credentials.
- Enable and verify Firestore TTL for `supportReports.expiresAt`.
- Restrict Firestore project access to trusted support operators and service identities.
- Document who monitors reports and how users can follow up using their reference.
- Do not promise response times until a staffed support process exists.
