# PrepList to-do

## Shared inventory

- [x] Build a local serverless backend that checks approved Google users and reads or writes the shared Google Sheet.
- [ ] Integrate Google sign-in and the new backend into the web app; the current app still uses the older picker flow.
- [ ] Load the shared inventory automatically and save checklist changes without a manual publish step.
- [ ] Preserve unsynced changes and show connection, save, and conflict errors.
- [ ] Handle simultaneous edits, retries, and Google Sheets request limits.
- [ ] Test the backend's resource use against the Cloudflare free-plan limits.
- [ ] Add abuse protection and ensure Google credentials remain private.
- [ ] Deploy and verify the complete flow on Android and iPhone browsers. Deployment is blocked in the current environment.

## Information and decisions needed

- [ ] Confirm the GitHub Pages website address and the Google sign-in client to use.
- [ ] Provide the ID of a separate Google Sheet for the approved-user list. Its first column holds approved Google account email addresses; do not put those addresses in this file or send them in chat.
- [ ] Ensure the intended users have Gmail or Google Workspace accounts. Other email addresses are not currently supported for approval.
- [ ] Provide a Google service account with access to the inventory sheet and read access to the approved-user sheet. Keep its private key out of chat and source control.
- [ ] Confirm how the initial shared inventory should be populated without overwriting existing lists.
- [ ] Confirm the Cloudflare Worker address once available and the Google OAuth testing or publication status for coworkers.

The backend and the new sign-in flow are not deployed or connected to the app.
