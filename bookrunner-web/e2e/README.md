# End-to-end tests

They run against a real deployment (the live site for the pre-showcase checklist), using real
models, so each AI test uses one note from the account's usage cap.

```bash
npx playwright install chromium          # once
E2E_BASE_URL=https://<live-url> npx playwright test
```

## Signing in
Google sign-in can't be scripted, so save a signed-in session once and reuse it:

```bash
npx playwright codegen --save-storage=e2e/.auth/state.json https://<live-url>
# sign in with Google in the window that opens, then close it
E2E_STORAGE_STATE=e2e/.auth/state.json E2E_BASE_URL=https://<live-url> npx playwright test
```

`e2e/.auth/` is git-ignored: the file holds a session cookie, so never commit or share it.
Use the demo account (or a throwaway Google account), not anyone's real tracker.
Without `E2E_STORAGE_STATE`, only the signed-out checks run.

Tests marked `fixme` wait on UI that isn't built yet; turn each on as it lands.
