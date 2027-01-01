# PrepList

Generate & save creates a snapshot of the same list used by Copy prep list.
Saved prep lists can be opened from the inventory screen and copied again.
History is stored on the current device and is not synced between devices.

## Shared inventory (web)

Open **Shared inventory**, then **Connect Google**. If prompted, select
**PrepList Shared Data** in the Google file picker. Once the account has
authorized that spreadsheet, later connections can skip the picker. Google
requests access to files you select or create with PrepList, rather than all of
your spreadsheets. PrepList uses only its configured shared spreadsheet. Grant
each person viewer or editor access to that spreadsheet in Google Drive. Google
OAuth is currently in testing mode, so each person must also be added as a test
user in the Google Cloud project.
Disconnecting clears the current session; revoke the app's access in your
Google Account settings if you want to remove its Google permissions.

If the Google file picker keeps asking you to sign in or does not respond,
third-party cookie blocking may be the cause. Try allowing third-party cookies
or embedded content for this site in your browser's settings, then reload and
reconnect. The app cannot change this browser setting.

An editor can publish the current local list as the initial shared list if the
sheet is empty. Otherwise, choose **Load shared list** before editing. Loading
backs up the current list on the device; **Restore local backup** swaps it back.
Edits remain local until **Publish changes** is selected. Reconnect after
reloading the app to publish an existing draft. A viewer can load the list but
Google will reject attempts to publish.

Concurrent edits to the same value are reported rather than silently
overwritten. If this happens, load the shared list and review your backed-up
local version before reapplying your changes. The sheet stores an append-only
change history for synchronization; do not edit or delete its rows manually.
Anyone with access to the sheet can read earlier versions, including removed
items and photos. Removing an item in the app does not erase its history.
Photos are split across sheet rows when needed. A change still has a 12 MB
serialized size limit, including its previous and new versions; reduce or
remove very large photos if publishing reports that limit. Saved prep-list
history remains local.

Sharing is currently supported in the web app, including mobile browsers;
native Android and iOS builds still use local storage only.

### Restricted backend (not yet connected)

The local Cloudflare Worker in [worker/index.ts](./worker/index.ts) is not connected to the app
or deployed. It verifies Google ID tokens and checks an approved-user sheet
before accessing the inventory sheet. Approval is limited to verified Gmail or
Google Workspace addresses; the approved-user sheet contains one email address
per row in its first column. Give the service account read access to that sheet
and edit access only to the intended inventory sheet.

The Worker requires `ALLOWED_ORIGIN`, `APPROVED_USERS_SHEET_ID`,
`GOOGLE_CLIENT_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, and
`GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` in its server environment. The private key
must never be included in the app, source control, or chat. An OAuth client must
be configured for the web app's origin. The approved-user sheet must be
separate from the inventory sheet.

Both `GET /v1/inventory` and `POST /v1/events` require a Google ID token as a
Bearer token. The GET response is the Google Sheets values response for the
event log. POST accepts an event with `id`, `base`, and `changes` and returns
`202` when appended, not necessarily applied. Clients must replay the log and
check the event ID for conflicts; retry an unconfirmed write with the same ID.
Google Sheets quotas and Cloudflare's free-plan CPU and request limits still
apply. Real service integration and free-plan performance have not been tested.

Start checklist walks through inventory one item at a time, showing its photo
and allowing today's on-hand and line counts to be recorded. Line counts are
for reference only; prep calculations use the on-hand count.

## Publishing

Google sharing requires the Google Picker API to be enabled and a browser API
key restricted to that API and the permitted websites, including
`https://docs.google.com/*` for the picker. Set
`EXPO_PUBLIC_GOOGLE_PICKER_API_KEY` locally in `.env.local` and set the
repository secret `GOOGLE_PICKER_API_KEY` for the Pages build. This browser key
is visible in the built website and must not be used as a private credential.
The OAuth consent configuration must include the `drive.file` scope.

Set the repository's **Settings > Pages > Build and deployment > Source** to
**GitHub Actions**. The `github-pages` environment must permit deployments from
`master` without requiring approval for automatic publishing.

Pull requests targeting `master` run the tests and website build without
deploying. Merging a pull request into `master` automatically deploys the
resulting build to GitHub Pages. Check the Actions tab for progress or failures.
The workflow can also be run manually from `master`.

The build uses a Windows runner because the existing npm scripts use Windows
paths. It includes the OCR assets generated by `prepare:ocr`.
The export also includes a GitHub Pages fallback for direct links to saved lists.
