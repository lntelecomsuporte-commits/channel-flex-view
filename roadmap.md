# Playback search by tune time

- [x] Accept day-only searches and optional time/tolerance, with editable history shortcuts.
- [x] Prepare the self-hosted session trigger to record each new channel tune without package updates; label legacy session data honestly.
- [x] Test search boundaries, pagination, history editing and isolated PostgreSQL recording (63 focused regression tests); verify the running interface with simulated data at desktop and phone widths.
- [ ] Verify real history on the user's server (blocked: requires SQL installation and frontend deployment).

# Presence recovery after closing the app

- [x] Recover ended Web/remote-shell sessions on HTTP 404 and refresh on app/page resume without changing installed packages or monitoring refresh rules.
- [x] Run client recovery and server presence regression tests (26 passed; preview build OK).
- [ ] Verify presence after remote close/reopen on the user's installed app (blocked: requires self-hosted deployment and the user's device).

# Runtime TV EPG

- [x] Add the server collector (public catalog + schedules for registered channels only, stopping on source refusal).
- [x] Add Runtime TV (API) to the admin EPG types with channel search and schedule test.
- [x] Test parsing, registered-only collection, cache and refusal handling (10 tests); live source check returned real schedules.
- [ ] Verify the Brazilian channel list and saved-channel sync on the self-hosted server (blocked: requires the user's deployment and sync).

# Revista Eletrônica EPG

- [x] Limit schedule collection to registered active channels, retaining the full search catalog and stopping on source refusal.
- [x] Run regression tests for registered-only collection, cache preservation and rate-limit interruption (16 tests passed including InnovaTV regressions).
- [x] Add server catalog and BroadcastEvent collector, preserving cached schedules on source failures.
- [x] Add channel search, selection and schedule testing in the admin panel.
- [x] Test parsing and local-feed selection; verify source access (451 channels, 32 TVCI programs) and provide deployment commands.
- [ ] Verify saved-channel consolidation and administration on the self-hosted server (blocked: requires the user's deployment and sync).

# InnovaTV EPG (account login)

- [x] Sync the InnovaTV grade with the operator account on the server and publish the channel list and grade without tokens.
- [x] Add the InnovaTV channel search and a test button that reads the synced grade; keep older name-based channel IDs working.
- [x] Test conversion, channel matching and server credential loading (4 tests).
- [ ] Confirm the real sync on the server (blocked: needs the user to create .env.innovatv and run sync-epg).

# Mobile admin home-screen app

- [x] Add separate manifest and icons for /admin without offline caching or changes to the TV manifest.
- [x] Serve static admin home-screen metadata on /admin and /admin/login; add backed-up nginx configuration, regression tests, JavaScript-disabled entry checks and isolated mobile navigation checks.
- [x] Adapt admin navigation, forms, lists and dialogs to phone widths.
- [x] Verify manifest selection, mobile navigation and existing permission/monitoring regressions (25 tests; isolated browser login/navigation at 360–1280px); provide server commands.
- [ ] Verify home-screen installation and real administration on the user's phone (blocked: needs deployment to the self-hosted server and installation on the phone).

# LG webOS

- [x] Build the LG webOS app (login by remote/pointer, pairing, channels, adult/PIN lock, menu, EPG, heartbeat) reusing the Samsung flows.
- [x] Accept LG TVs in device endpoints, session presence, the devices table and the admin Dispositivos dialog.
- [x] Test LG login, PIN lock, device code, pairing and revocation (105 tests; simulated remote/pointer flow passed).
- [x] Install and verify the initial app on the user's physical LG TV (login, channels and navigation reported working).
- [x] Add white opaque launcher icons and restore direct icon relaunch in v1.0.1; keep the lightweight JSON EPG.
- [ ] Verify v1.0.1 icon relaunch and playback resume on the physical LG TV (blocked: needs the updated IPK installation on the user's PC).
- [x] Fill the official LG UX Scenario template (v4.4) with test account, screens, flow chart and contact.
- [ ] Submit to LG Seller Lounge (blocked: needs the user's seller account, real TV screenshots and the deploy of the server changes).

# Samsung Tizen

- [x] Allow Samsung pairing in the device endpoints, database and admin panel.
- [x] Enforce restricted-channel PIN with free zapping and cancellation staying on the locked channel.
- [x] Test Samsung PIN and heartbeat handling (30 focused tests; browser remote-key flow passed); provide self-hosted deployment commands.
- [x] Fix collapsed screen bounds on older Samsung browsers, remove opaque AVPlay backgrounds and retain visible startup failures.
- [x] Sweep Samsung startup, channel reload, empty-list navigation and AVPlay/HTML5 failures for silent black-screen paths.
- [x] Restore Samsung channel loading without direct category assignments under server authorization, scope assignments to the signed-in user and keep notices inside the TV viewport (23 tests and simulated remote-key flow passed; physical AVPlay still needs reinstall).
- [x] Restore Samsung remote-control login navigation, native keyboard handling and visible focus in v1.0.2 (29 focused tests and simulated remote-key login passed).
- [ ] Verify remote login, activation and AVPlay on the physical Samsung (blocked: requires updated WGT installation and server deployment).
- [ ] Publish the Samsung app on the user's own server: signed .wgt in /opt/lntv-downloads, version-tizen.json and the nginx location (blocked: the signed package must come from the user's Tizen Studio).
- [ ] Submit to Samsung Apps Seller Office: App ID into config.xml, signed package, demo login, four 1920x1080 JPG screenshots captured in the Tizen Studio emulator and highlight banner (blocked: needs the Seller Office App ID, emulator captures and content-rights proof from the user).

# Roku

- [x] Confirm presence and device activation in production Monitoramento.
- [x] Make remote signout recognize Roku response keys and immediately leave playback.
- [x] Add remote-signout regression tests.
- [x] Replace deprecated `InitClientCertificates()` in this Roku package update.
- [ ] Verify remote signout on the user's Roku after ZIP installation (blocked: requires the physical device).

# Admin app commands

- [x] Use the panel's self-hosted session for remote commands and reject unauthenticated sends.
- [x] Run regression tests for individual/global commands and missing sessions (15 tests passed including monitoring regressions).

# Device/session revocation without APK update

- [x] Return `force_close` together with remote signout and revoke removed/blocked devices in session-heartbeat.
- [x] Prevent Native/Roku heartbeat self-registration from recreating removed device bindings.
- [x] Add regression tests and verify the panel build (20 focused tests passed; panel build OK).
- [ ] Next Native APK release: handle `forceSignout` during start/heartbeat, clear saved tokens and return to login instead of only closing the process (deferred to avoid an APK release now).

# Bulk channel source switching

- [x] Add an atomic, permission-checked database operation for backup inversion and origin replacement.
- [x] Add the channel-source dialog with live preview, missing-backup warnings and optional app reload.
- [x] Run focused regression tests and check the deployed-panel build (46 tests passed; simulated panel flow verified).
- [ ] Verify the real switch on the self-hosted server (blocked until the user runs the migration and deploy commands).
