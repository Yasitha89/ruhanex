# Operator usernames assigned to one line

Use the existing operator roles with the following exact usernames:

| Username | Role | Dashboard |
|---|---|---|
| `kiln1` | Kiln Operator | Kiln 1 |
| `kiln2` | Kiln Operator | Kiln 2 |
| `kiln3` | Kiln Operator | Kiln 3 |
| `glaze1` | Glaze Operator | Glaze Line 1 |
| `glaze2` | Glaze Operator | Glaze Line 2 |
| `glaze3` | Glaze Operator | Glaze Line 3 |
| `keda1` | Keda Operator | Keda 1 |
| `keda2` | Keda Operator | Keda 2 |
| `keda3` | Keda Operator | Keda 3 |

Create the accounts through existing Admin user management with the matching role. No accounts or passwords are created by this change. Initial-password changes still take priority over dashboard redirects.

These usernames open their assigned existing operator dashboard automatically. The desktop sidebar, mobile navigation button and navigation drawer are hidden; the header, profile/password menu and logout remain. The header profile menu includes a Production dashboard action so users can return after visiting My Profile. Other production URLs redirect to the assigned dashboard. An account with a line-specific username but the wrong operator role cannot access production; correct its role in user administration.

Operator dashboard features remain the same: assigned-line size/design/downtime edits, no overview, no monthly size-production panel and no data export. Group accounts such as `kiln`, `glaze` and `keda` keep their existing group access and sidebar. Non-operator roles are not restricted by these username mappings.

## Backend deployment

**If MFA has not been implemented:** use `operator-username-line-access.password-only.patch.flow.json` instead. It updates only the existing password/session auth functions and operator write guard, retaining their IDs, VAPID and Telegram functionality. It does not add MFA, challenge nodes or authentication endpoints. Generate it from the current password-only export with `node node-red/build-operator-username-password-only-flow.mjs path-to-current-auth-flow.json`. Do not import the MFA-based patch described below for a password-only deployment.

Import `operator-username-line-access.patch.flow.json` replacing existing IDs. It contains updated authentication functions from the current `user-auth-mfa.complete.flow.json` (including the actual deployed IDs) and `rx_op_guard_fn` for the existing operator write-guard subflow. It adds no HTTP endpoints. Existing MFA, VAPID, Telegram and authentication behavior is retained. The current complete MFA file has also been updated with the same scope checks.

The gateway derives username scope from the authenticated MongoDB account `_id`, not a client-supplied username. The production write guard uses the trusted username header populated by the gateway and rechecks body, device and stored downtime ownership against the single assigned line. Keep the direct Node-RED API private and retain the existing Nginx trusted-header handling.

If the operator write-guard subflow is not already deployed, import `operator-line-write-guard.flow.json` and place it directly after the production mutation HTTP In nodes, as described in `operator-access.README.md`. Updating a disconnected guard function does not enforce writes. Back up your current deployed flow before replacing nodes.

If deployed authentication IDs/code differ, generate the patch against your sanitized current authentication export:

```sh
node node-red/build-operator-username-flow.mjs path-to-current-auth-flow.json
```

The generator retains the supplied IDs, wiring and MFA code. Review exports for secrets before sharing; no MongoDB config nodes are included in the supplied patch. The write-guard ID assumes the existing repository subflow; copy the updated guard function into the deployed guard if its ID differs.

Frontend deployment alone hides navigation but does not restrict direct API calls. Deploy both frontend changes and the backend patch. Existing sessions receive the username restriction immediately through the authenticated account lookup. Dashboard data remains subject to the existing API/device configuration for each line; these changes do not create telemetry sources for missing lines.

Validation: `node node-red/test-operator-username-access.mjs` and the existing operator/auth tests. No live user accounts or server configuration were changed.
