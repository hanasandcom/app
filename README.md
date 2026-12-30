# Hanasand App

Hanasand App is a mobile companion for people with Hanasand accounts. It brings account and workspace tasks to iOS and Android: sign in and manage your profile, work with mail and notes, scan documents, review images, use AI and automation features, and reach Hanasand control panels. The native macOS client lives in its own [`desktop` repository](https://github.com/hanasandcom/desktop), mirrored on [Forgejo](https://git.hanasand.com/hanasandcom/desktop).

## Mobile development

The mobile client uses Expo and React Native. From the repository root:

```sh
bun install
bun run start
```

With Xcode 27 and newer, use Device Hub to install, launch, and inspect the app on the connected development device; the Simulator app workflow is unavailable. With older Xcode versions, use the Simulator app as usual. The repository also provides `bun run ios`, `bun run android`, and `bun run prebuild` for native development; build locally before installing through Device Hub or Simulator. Rebuild the native app after adding a native dependency; a JavaScript update alone cannot add modules such as the Files picker. `bun run lint` and `bun run typecheck` check the JavaScript and TypeScript source; `bun run test:mobile` checks session storage and refresh, authenticated transport, AI history, mail attachments, profile sessions, CDN sessions and uploads, and native navigation.

Synthetic simulator entries live under `test/` and are excluded from `index.ts`. After exporting a fixture with `EXPO_PUBLIC_` overrides, export the normal entry with `--reset-cache` and verify its service URLs; Metro can retain an inlined fixture endpoint in its transform cache.

The workspace API defaults to `https://api.hanasand.com/api`. Mobile authentication, session verification/refresh, password reset, and provider sign-in use Identity directly at `https://identity.hanasand.com/api`, so login does not depend on the Hanasand application API. Organization membership discovery also uses `https://identity.hanasand.com/api`, mail uses `https://mail.hanasand.com/api` (the same API origin as the web mail client), and image libraries use `https://cdn.hanasand.com/api`. To point a development build at another API, set `EXPO_PUBLIC_API_BASE_URL` before starting Expo and `EXPO_PUBLIC_IDENTITY_API_BASE_URL` to override Identity separately. Password, passkey, Google, and configured SSO sign-in are available on the login screen; see [mobile authentication](docs/mobile-authentication.md) for the service routes and provider setup. Native app metadata, identifiers, permissions, and the current app version are in [`app.json`](app.json).

New Hanasand sessions are bound to a P-256 device key. The app stores the private key in device-only SecureStore and signs authenticated requests with DPoP proofs.

The optional [native route check](docs/native-route-checks.md) exercises account reads from a compiled native app, using its existing session. Mocked transport tests cannot establish that deployed services accept a fresh device-bound session.

## Workspaces and navigation

Use the workspace name in any screen header to select Personal or an organization. Notes and other organization content use that selection; account caches are separated by user and workspace. The Menu groups the website’s tasks, with native mail, notes, images, profile, organizations, cron jobs, and service views. Pages without a native workflow open the website.

The Organizations screen creates workspaces, switches between them, and manages members, invitations, and settings. Owners and admins can archive or mark a workspace as deleted; marking it deleted disables the workspace while retained records remain subject to its retention policy. Organization sections and lifecycle actions use labeled menus. Monitoring cases keep Overview and Events visible and group the other sections under More.

Mail supports mailbox and folder switching, message actions, opening and sending attachments, and composing replies. Choose outgoing attachments with the native Files picker; the app checks the mail service's request-size limit before sending. The latest 50 inbox messages are cached on-device and refreshed in the background. Images reads the signed-in CDN library and favorites, uploads explicitly selected device photos, and manages albums, their photos and invited/public sharing. Album changes keep the original files; device cleanup is separate. The newest 50 image records and their loaded thumbnails are cached in account-scoped app storage. Private image previews use the signed-in CDN transport, with 5 MB thumbnail and 50 MB full-size preview limits. Rules supports organization rule lists, versioned edits, enable/disable actions, and explicit samples of stored matches. Profile sessions include device search, network details, and session revocation. Notes keeps pending edits locally, reports sync failures, and lets you preserve both versions when a remote edit conflicts. Concurrent server writes still need server-side conditional updates for atomic conflict protection.

Traffic Overview and Recent Traffic use the website’s existing Core endpoints, with domain filters, hourly totals, request breakdowns, numbered pages, and focused request details. Search and method/status filters apply to the loaded page. Live Map streams the existing SSE feed, with domain filters, country focus, request details, zoom and pan. Country shares describe the located requests in the latest 200-request snapshot; they do not represent every retained request. Traffic Blocklist uses the CDN’s existing overview and CRUD endpoints, shows up to 100 rules, supports local search and filtering, and requires system-admin authorization for writes. Deletion is confirmed; uncertain writes require a refresh before another change. It is read-only during impersonation. Rate Limits manages the global policy and client API keys; Database provides inventory, row previews, active queries and an explicitly reviewed SQL editor; Backups provides archive history and reviewed operations. These administration screens apply to Hanasand infrastructure globally, independently of the selected workspace. Changes require verified editing access and are read-only during impersonation. Interrupted writes require a refresh and review before resubmission.

TI Collection shows global scraper run history through the authenticated TI internal API. TI Sources lists global feeds and health, supports search and paging, and can pause or activate a feed after confirmation. Feed details and the full inventory controls open the TI website. Sandbox displays the website's live WebRTC browser viewport and provider tools in a private in-app WebView. Security Scanner uses the existing organization-scoped scanner API to manage verified assets, queue individual or multi-asset scans on the Hanasand server, monitor and cancel jobs, manage daily Nmap schedules, and triage findings. It never runs scanner workers on the phone. If the scanner API or workers are stopped, the screen reports the server error and retries when reopened; the mobile Scan tab remains a separate QR/image scanner.

Support in the Menu opens the server-authorized staff queue or your own conversations. Staff can filter and open conversations, reply, resolve/reopen them, and review customer account changes. Authenticated live updates refresh the queue. Profile keeps your personal tickets, replies and resolved-ticket feedback. Interrupted changes require an explicit refresh before another attempt. Discord account linking remains on the website.

Integrations opens a native destination manager for the selected Personal or organization workspace: search, add/edit, archive and explicitly test Discord/webhook destinations. Testing sends an example message to the configured destination after confirmation; dry-run, skipped and failed receipts are shown separately from delivered messages. URLs entered in the editor stay in memory and clear when the screen loses focus or the app backgrounds. Editing with a blank URL keeps the current server URL. Server permissions, action blockers and workspace lifecycle control changes; impersonated views are read-only. The destination manager uses `/findings/delivery`, matching the website’s Integrations item. Delivery history at `/findings/actions` has alert selection, retained attempt details, reviewed Test/Send/Retry actions and durable receipts; linked monitoring cases open their exact native detail in the current workspace; other case links preserve their website context.

The organization directory supports search, sorting and switching only to freshly verified active memberships. AI Metrics shows the existing HTTP and authenticated socket telemetry, queue, clients and containers, with explicitly reviewed tests targeting one available client. Container logs open the filtered website view. Missing telemetry remains unavailable rather than becoming zero. Other menu destinations without native workflows remain website links.

Users opens the native account directory, scoped profile details, active memberships, and reviewed activation, deactivation and deletion scheduling. Deactivation revokes the account’s tokens; deletion is scheduled for 30 days and may require an ownership transfer. Impersonation is unavailable until Core and Identity agree on delegated-session tokens. No legacy impersonation marker is generated by the app.

Load Testing supports reviewed traffic presets and custom stages, account allowance, personal and shared history, result lookup, metrics, logs, sharing and reruns. Creating or rerunning a test requires confirmation of permission to generate traffic. Joining public live output requires a separate confirmation because it starts the server’s queued runner. The app never joins or reconnects automatically; closing it does not stop a server run.

Findings uses the scoped website feed, opaque cursor pages, loaded-result search and evidence investigation. The website forwards native device proofs to the scraper for the customer alert and intelligence-case reads. Actor links prefill native threat search. Monitoring case links open native detail in the current workspace. Intelligence cases use their website feed; monitored-actor links retain their website handoff. Threat search cancels reads and polling while hidden and keeps account-saved searches separate by session and workspace.

Rule Tuning uses the fixed Hanasand workspace: review log patterns, edit and preview rules against stored logs, create a rule, and inspect or cancel reprocessing jobs. Starting reprocessing requires confirmation because it can permanently remove eligible matching Low logs and originals. Interrupted changes require refresh and review. API reference and OpenAPI JSON use the website’s public contract; application examples are a pinned copy of the website’s fictional examples. Neither reference screen submits the described API operations.


Thesis opens the shared Hanasand document in a native editor with sheet switching, Markdown and tables, Plan, Timetable and PDF sharing. It uses revision checks, explicit conflict review, version history, source inventory and review, and a dependency graph. Unsaved drafts are encrypted on the device. Editing requires fresh Thesis permissions on your own account; an interrupted save requires reconciliation before another write. These workflows have local contract and model checks; device behavior and production authorization still need verification.

TI administration website links open the owning `ti.hanasand.com/dashboard/ti/` pages. The old Core `/ti/` aliases can resolve as public search queries after redirecting. Custom website origins remain configurable; `EXPO_PUBLIC_TI_SITE_URL` selects the TI website when needed. Native TI operator parity still needs compatible service authentication and full snapshot endpoints.

Privacy & Retention uses the selected organization’s existing Core privacy API directly. It shows protection, recent runs and requests, paged records, and reviewed export, purge and deletion actions. Export files are checksum-checked and temporary. Deletion requires the current organization name and password. A missing request in the limited history or loss of organization access does not establish that a change failed or completed. Device sharing, production authorization and backend latency remain unverified.

Articles and Thoughts use the registered Core content APIs for workspace lists, native Markdown editing and preview, creation, saving and deletion. Saves persist immediately; there is no separate draft or publication state. Personal reads the shared editorial pool, with Hanasand permissions required for editing; organization content uses its own membership. Interrupted writes retain a scoped fingerprint for explicit reconciliation within the app process. Article reads expose the body without original YAML frontmatter, so saving can remove that metadata; the editor discloses this before saving. There is no server revision check or version-history contract. Device behavior and production authorization remain unverified.

Monitoring Cases uses the registered Core APIs for scoped lists, filters, detail, snapshot-based event pages, comments, workflow changes, resolution review and merging cases for the same health check. Development history includes repository connections, commit search and linking; repository webhook secrets appear once and stay in memory. Health-check links select the exact authorized check, without falling back to an unrelated one. Interrupted writes require explicit inspection and acknowledgement before another change. Intelligence cases and the organization activity feed use the existing website and TI APIs with organization-scoped authorization. Some deeper case actions still need separate production and device checks.

System and Containers use Core runtime snapshots, authenticated live telemetry, storage progress and recent Docker/native logs. Restart and storage cleanup require fresh editing access, your own account and confirmation. Logs, processor and host collector containers are excluded from restart controls, and the API rejects direct restart requests for them. An interrupted action remains unresolved across screen changes and token refresh within the app process; manual inspection and acknowledgement are required before another action. Runtime logs identify their source and availability; the full Logs website can use a separate ingested dataset. Users without internal visibility can open the current VM inventory. Both VM menu paths and the System fallback open the native VM workspace. The backend restart route still needs its own role enforcement; native controls do not repair that server authorization gap. Device behavior and production authorization remain unverified.

The VM workspace uses Core's owned and accessible inventory, resource filters, stored details, metrics, setup and management APIs. Host detail collection and SSH certificate synchronization are explicit actions. Creation, power, failover and stop-all receipts distinguish accepted or queued work from completion. Setup supports resource plans, service and package selection, Minecraft EULA acceptance, website content, and review of generated project files. Sudo password access uses server reauthentication and clears private display state on context changes. Retained deletion and restoration require current platform editing access; restoring a record may leave a missing guest. Checkout opens only a verified Stripe receipt. Console opening is explicit and may start a stopped VM; the signed socket uses the native terminal surface without automatic reconnect. Native font geometry, complex scripts, keyboard/IME, socket behavior and end-to-end host operations still need device and production verification.

## Mobile releases

Build every platform locally with [EAS Build](https://docs.expo.dev/build/introduction/) by including `--local`. Do not start an EAS hosted build. Local builds use the Mac's Xcode and Android SDK; build iOS and Android separately. The manual GitHub Actions workflow at **Actions → Mobile EAS build → Run workflow** follows the same rule on a macOS runner and uploads its artifacts. Builds create app binaries only; they do not submit to an app store or publish an update.

### One-time setup

1. Install dependencies with `bun install`, authenticate to the intended Expo account with `bunx eas-cli login`, and link this app to an EAS project by running `bunx eas-cli init`. Commit the resulting `expo.extra.eas.projectId` entry in `app.json`. The project ID is public configuration, not a credential.
2. Add an Expo access token as the GitHub Actions repository secret `EXPO_TOKEN`. Keep this token in GitHub Secrets; do not put it in source, workflow variables, or app configuration. EAS also needs signing credentials for the selected platforms. Configure these for the EAS project before requesting builds; iOS device distribution requires Apple provisioning, and production store builds require the corresponding store signing setup.
3. Run the workflow manually. Use `preview` to create installable internal builds (Android APK; iOS ad hoc distribution) or select `production` for App Store / Google Play artifacts. All workflow builds run locally on the macOS runner.

Local EAS builds require Expo authentication and the platform's local build tools. The `preview` iOS profile targets registered physical devices. With Xcode 27 and newer, use Device Hub for installing and testing; with older Xcode versions, use the Simulator app and the iOS-only `simulator` profile when appropriate.

Local EAS builds support one platform per command. After linking the project and signing in, run:

```sh
PATH=/usr/bin:/bin:/usr/sbin:/sbin:$PATH eas build --platform ios --profile preview --local
eas build --platform android --profile preview --local
PATH=/usr/bin:/bin:/usr/sbin:/sbin:$PATH eas build --platform ios --profile production --local
eas build --platform android --profile production --local
```

For older Xcode versions only, an iOS Simulator build can be created with:

```sh
PATH=/usr/bin:/bin:/usr/sbin:/sbin:$PATH eas build --platform ios --profile simulator --local
```

On Xcode 27, put `/usr/bin` before Homebrew in `PATH` for local iOS builds. Xcode's IPA export calls Apple's `rsync`, which fails if its child process resolves Homebrew's `rsync` instead. Keep the system paths first for every local iOS profile.

### TestFlight submission and encryption compliance

Build the production IPA locally, then upload that IPA with EAS Submit or Apple's Transporter. EAS Submit needs the App Store Connect app ID (`ascAppId`) and valid App Store Connect credentials in its submit profile. Do not submit a superseded build when a newer local build is intended for testers.

After upload, wait for App Store Connect processing, open the build under **TestFlight → iOS Builds**, and complete any **Export Compliance** questions shown for that build. This app declares `ITSAppUsesNonExemptEncryption` as `false`; confirm the answers accurately reflect the app's encryption. Verify App Store Connect reports compliance complete (or no compliance response required) and that the processed build is available to the intended TestFlight testers before calling the release done.

See Expo's [build profiles](https://docs.expo.dev/build/eas-json/) and [programmatic access](https://docs.expo.dev/accounts/programmatic-access/) documentation for profile behavior and token setup.

## macOS client

The native macOS app has its own Swift package, setup, screenshots, and update packaging instructions in the [`desktop` repository](https://github.com/hanasandcom/desktop), also available on [Forgejo](https://git.hanasand.com/hanasandcom/desktop).

### Service alert builds

The Applications screen refreshes service alerts while open. Background alerts require an explicit build flag and device consent. Leave both flags unset for local builds without push credentials.

- For iOS, configure the app identifier, App Store provisioning profile and Expo APNs key for Push Notifications. Set `HANASAND_IOS_PUSH=1` only for the provisioned iOS build.
- For Android, configure Expo FCM credentials and set `GOOGLE_SERVICES_JSON` to the matching Firebase configuration file available during prebuild. Set `HANASAND_ANDROID_PUSH=1` only for the Android build.
- On a supported build, open Applications → Alerts to enable a 30-day registration. The lock screen contains a generic reminder. Tapping opens the signed-in service inbox. Turn alerts off in that same screen before switching accounts.

### Native service controls

Open Applications in your personal workspace and select Manage service. Launch history shows up to 50 recent deployments. Sample container displays CPU, memory, restarts and log counts for supported private deployments. Investigate requests a six-hour evidence summary and optional AI assessment. VM domains lists the machine’s HTTP routes. Managers can check HTTPS, inspect custom domain records and confirm a DNS check that can activate or suspend routing. Use the web dashboard to add or remove routes.

Current guarded releases can offer a rollback to a retained image or production approval of a pending Git revision. Review the machine, service and exact revision, then enter the displayed confirmation. The app rechecks the release before submitting once. After an interruption, refresh deployment history and health before taking another action. A rollback leaves volumes, databases and the Git checkout unchanged.
