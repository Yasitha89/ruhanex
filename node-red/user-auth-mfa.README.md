# Optional authenticator MFA — merged with the current authentication export

For the latest attached flow that already contains MFA, use `user-auth-mfa.attached.complete.flow.json`. It preserves all 75 non-configuration nodes and the existing 19 API endpoints with their actual IDs and connections, and updates the embedded MFA runtime so invalid setup codes can be retried without clearing the session cookie. `user-auth-mfa.complete.flow.json` contains the same updated selection. Keep your existing MongoDB client and global environment key; no connection credentials or global environment configuration are exported. `user-auth-mfa.patch.flow.json` now contains only changed existing nodes from that attachment.

The supplied flow was rebuilt from your latest password-only authentication export, retaining its deployed IDs, routes, MongoDB references, username-specific operator restrictions, VAPID and Telegram administration logic. No accounts or live database documents were changed while building it.

## 1. Import

Back up the currently deployed auth flow. Import **`user-auth-mfa.patch.flow.json`** and choose to replace matching existing IDs. It updates the existing authentication functions, database router and error scope, and adds four MFA endpoints, challenge database nodes and index setup nodes. It must not be imported as a second set of the existing authentication nodes.

**`user-auth-mfa.complete.flow.json`** is the alternative complete selection. Use one import method, not both. It intentionally excludes the MongoDB client config/credentials; all MongoDB nodes refer to your existing client. The source export belongs to tab `5881476400b66af4`; the new MFA nodes use that same tab. Existing auth routes and function wiring are retained.

The generator can rebuild against a compatible newer pre-MFA export:

```sh
node node-red/build-user-auth-mfa-flow.mjs path-to-current-auth-export.json
```

It refuses input that already contains the MFA routes or lacks the required auth code markers. Review any export for secrets before sharing it.

## 2. Configure the encryption key

Your existing `global.get('crypto')` setup remains in use. No additional Node-RED npm package is required.

Generate a key in a secure server terminal:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Set **`AUTH_MFA_ENCRYPTION_KEY`** in the Node-RED server environment to the resulting 64 hexadecimal characters, then restart Node-RED if required by your environment-variable mechanism. Keep existing `AUTH_APP_ORIGIN`/`AUTH_APP_ORIGINS` (including `https://app.ruhanex.com`), `AUTH_COOKIE_SECURE`, VAPID and Telegram configuration.

Back up this key securely and use the same key on all authentication instances. Do not publish it, put it in frontend code, paste it into exported flows or regenerate it on restart. Losing it prevents verification of enrolled authenticator secrets. Rotation needs a separate re-encryption migration.

## 3. MongoDB setup happens in Node-RED

After deployment, **Create MFA expiry index on startup** runs `createIndex` on `ruhanex_auth_challenges`. MongoDB creates the collection if missing. Check **MFA index setup result** for success. The database account needs permission to create the index.

The index is `{expiresAt:1}`, named `expire_auth_challenges`, with `expireAfterSeconds:0`. Challenge timestamps are MongoDB Dates. Verification checks expiry directly rather than waiting for TTL deletion.

Storage:

| Collection | Use |
|---|---|
| `ruhanex_users` | Enabled MFA settings, AES-256-GCM encrypted secret, hashed recovery codes, last accepted code step, verification attempt limit |
| `ruhanex_sessions` | Fully authenticated sessions only |
| `ruhanex_auth_challenges` | Short-lived enrollment/login challenges; only hashed random token IDs and encrypted pending secrets |

## 4. Existing users keep their login

If `mfa.enabled` is absent or false, username/password login still returns the existing user/session response. Existing non-MFA sessions remain valid. There is no mandatory-by-role policy in this release and no migration that enrolls users automatically. Non-enrolled login still works if the MFA encryption key has not yet been configured; setup and enrolled-account verification require the key.

When a user confirms enrollment, only that user's `authVersion` is incremented. All of their prior sessions, including the setup session, become invalid; their cookie is cleared and they must log in with MFA. Other users are unaffected.

Once enrolled, MFA cannot be disabled by an endpoint in this flow. An authenticator can be replaced only after password verification and proof from the existing authenticator or an unused recovery code. Replacement keeps MFA enabled and invalidates the old secret, recovery-code set and sessions after confirmation.

## 5. Frontend API contract

Paths below are internal Node-RED paths. With the current frontend API base `/api`, public URLs use `/api/api/auth/...`. Keep the existing Nginx authentication proxy and cookie/Origin forwarding. Node-RED auth routes perform their own session validation. Do not expose the Node-RED port directly as an alternative to the protected gateway.

All POST requests use JSON with `X-Ruhanex-Request: 1` and the allowed application Origin. Authenticated operations include the existing session cookie. No browser-supplied username/role header grants access.

### Status

`GET /api/auth/mfa/status`, authenticated:

```json
{"success":true,"mfa":{"enabled":false,"canDisable":false,"enabledAt":null,"recoveryCodesRemaining":0}}
```

The public user returned by login and `/me` also includes `mfaEnabled`. Secrets and recovery hashes are never returned by profile/user-list responses. Initial-password users must change their password before enrolling.

### Begin setup

`POST /api/auth/mfa/setup`, authenticated:

```json
{"currentPassword":"the-current-password"}
```

Returns `success`, `challengeToken`, `expiresAt`, `manualKey` and `otpauthUri`. Render the URI as a QR code locally in the frontend, and provide the manual key as an alternative. Do not use an external QR image service or log these values. Setup alone does not enable MFA.

Enrollment lasts ten minutes and is bound to the user's account version and exact initiating session. A new login/session cannot confirm an enrollment started in an older session.

### Confirm setup

`POST /api/auth/mfa/confirm`, same authenticated session:

```json
{"challengeToken":"token-returned-by-setup","code":"123456"}
```

On success, the response includes:

```json
{
  "success": true,
  "mfaEnabled": true,
  "recoveryCodes": ["ten-single-use-codes-are-returned-here"],
  "reauthenticationRequired": true,
  "message": "Authenticator enabled. Save these recovery codes; they are shown once. Sign in again. MFA cannot be disabled."
}
```

Show the recovery codes and let the user save them before redirecting to login. They are shown once. Confirmation revokes the existing sessions for that user. The same TOTP code cannot immediately be reused during login; wait for the next code.

### Password login

`POST /api/auth/login` retains the existing username/password body.

- Not enrolled: existing response and session cookie.
- Enrolled: password is checked, but no session is created and no normal session cookie is issued. Instead:

```json
{"success":true,"mfaRequired":true,"challengeToken":"temporary-token","expiresAt":"..."}
```

Keep the temporary token in memory and show a second code-entry screen. Do not set the application user or navigate to the dashboard at this stage.

### Complete login

`POST /api/auth/mfa/login`:

```json
{"challengeToken":"token-returned-by-password-login","code":"123456"}
```

Or use an unused recovery code:

```json
{"challengeToken":"token-returned-by-password-login","recoveryCode":"saved-recovery-code"}
```

Success returns the normal `{success:true,user:...}` and existing secure session cookie. A login challenge lasts five minutes and allows five verification attempts. It is single use. A recovery code is atomically removed from the user's stored hash list when accepted.

### Replace an authenticator

While authenticated, call `/api/auth/mfa/setup` with the current password and existing factor proof:

```json
{"currentPassword":"current-password","recoveryCode":"unused-recovery-code"}
```

Use `code` instead of `recoveryCode` for an existing authenticator. Then scan and confirm the new secret using `/api/auth/mfa/confirm`. The old authenticator remains enabled until successful confirmation. A recovery code used to begin replacement is consumed even if setup is abandoned. If the user loses both the authenticator and every recovery code, an audited administrator recovery process needs to be designed separately; this flow has no password-only bypass.

## 6. Deploy backend first, then frontend

The frontend now includes **My Profile → Authenticator**, QR/manual-key setup, confirmation, recovery-code saving and authenticator replacement. Login shows a second code screen only when the backend returns `mfaRequired:true`; non-enrolled users keep the existing login. Challenge tokens, setup keys and codes stay in component memory, not local storage. The QR code is rendered locally. On a single phone, users can copy the setup key into their authenticator app instead of scanning their own screen.

Deploy the updated frontend before enrolling real accounts. Also redeploy the refreshed backend patch: invalid factor input during authenticated setup now returns 400 instead of clearing the session cookie, so mistyped setup codes can be retried. Invalid login verification still returns 401. Authentication/session failures continue to require sign-in again.

Recommended validation before rollout:

1. Deploy the backend and verify index creation.
2. Verify existing Admin, Manager and operator accounts still log in normally.
3. Confirm `kiln1` remains restricted to Kiln 1.
4. Deploy the frontend, then enroll a test account through My Profile → Authenticator.
5. Test normal TOTP login, recovery-code login, replacement and rejection of reused/expired codes.

Secrets use authenticated encryption bound to the username. TOTP uses six digits, SHA-1, 30-second steps and a one-step clock tolerance; synchronize the server clock. Compare-and-update guards prevent challenge/code/recovery reuse. A MongoDB-backed account limit allows ten factor attempts per five-minute window across challenges and instances, in addition to the existing password limits. MFA-enabled session validation requires both the completed-MFA marker and current MFA version.

Keep authentication request bodies and full Node-RED messages out of Debug/log output. Passwords, QR/manual secrets, challenge tokens and recovery codes are sensitive. Existing generic error responses remain in use.

## Validation

```sh
node node-red/test-user-auth-mfa.mjs path-to-original-current-auth-export.json
node tests/mfa-frontend.test.mjs
```

The backend tests use mocked database operations and RFC 6238 vectors. They check non-enrolled login/session compatibility, enrollment, encrypted secrets, code replay, recovery/challenge single use, account/session invalidation, expiry/rate/Origin checks, retained operator scope and original node IDs/routes/wiring. Frontend tests exercise the login/challenge protocol, code validation and actual Axios API configuration with a mocked adapter. No live account, MongoDB or production server was modified.
