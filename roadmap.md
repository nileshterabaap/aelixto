- [x] Implement fresh one-block navigation only for X and Threads.
- [x] Check navigation rules, platform protections, and signed-in grid behavior.
- [x] Remove unused packaged artwork without changing active logos, splash, or app features.
- [x] Verify removed assets are unreferenced and remaining startup assets load.
- [x] Add followed-first liked-by summaries with hidden-count support and live updates.
- [x] Test summary rules and verify the likes-list flow signed in.
- [x] Make source-deletion checks conservative across platforms and remove only deletion alerts when a source is confirmed restored.
- [x] Test detection/recovery rules and verify existing-alert rechecks in Lovable Cloud.
- [x] Limit Home refreshes to app entry/resume, intentional pull-to-refresh, and Home tap at the top; verify scrolling keeps the feed stable.
- [x] Keep the first two Home slots as whole-card placeholders, load concurrently, and reveal in order, including native ads.
- [x] Verify controlled delayed-content transitions and unchanged platform protections; signed-in Home currently has no unseen posts.
- [x] Verify real opening posts and native ad fades on phone — user confirmed working in the app.
- [x] Move spinning loader animation to composited HTML layers while preserving its artwork and timing.
- [ ] Confirm loader smoothness on phone — requires rebuilt APK and device testing.
## iOS release
- [x] iPhone project, SPM add-on packaging, settings, Share Extension, push hook, ad card, launch screen, Codemagic workflow
- [ ] Google iOS OAuth client ID (waits on user, Google Cloud)
- [ ] Confirm iPhone ad app ID + ad unit with GameAdZone (waits on user)
- [ ] APNs + Sign in with Apple keys, then backend providers (waits on user)
- [ ] Codemagic signing for both IDs + first TestFlight build (user)
- [x] iPhone TestFlight fixes: sign-in page notch spacing, in-app Google sheet (browser fallback), YouTube relay, Reddit preview card, "Not authenticated" on resume
- [ ] Publish website so the YouTube relay page is live on aelixto.com (user)
- [ ] Rebuild iPhone (Codemagic) + Android and confirm on phones (user)
- [x] "Unknown" author on posts opened from grid, chats and notifications (both apps)
- [x] iPhone slowness on profiles/platform switching: lockless auth library + no network round trip for signed-in checks
- [ ] Confirm iPhone profile speed on device after rebuild (user)
## Nov 1 requests
- [x] Let drafts be added to collections (button on draft card, shown inside collection)
- [x] Tapping "Your post was removed" notifications opens that post
- [x] Inbox pull-to-refresh visibly spins and actually reloads

## Standalone Aelixto App Store landing page
- [x] Build an independently served landing page outside app navigation.
- [x] Add a secure Apple App Store waitlist email capture with Lovable Cloud storage.
- [ ] Confirm page and submission flow; review this roadmap before completion.

## Invitations across installation
- [x] Carry Android invitations through Play Store installs and either launch method.
- [x] Add an explicit iPhone clipboard handoff and native invitation-link handling.
- [x] Verify referral rules and web handoff on desktop/mobile.
- [ ] Verify actual Android/iPhone install-to-follow flows — requires published page and rebuilt phones; iPhone requires copying/allowing paste.

## Selected security findings — December 1
- [x] Restrict direct chat creation and thumbnail writes, validate waitlist submissions, and restrict photo listings to their owner while retaining public image links; verified live rules and signed-in chat access.
- [ ] Four shared-content warnings remain active, not ignored: restricting short links, flags, classifications or shared previews requires owner confirmation because these reads support existing app features.

## Keyboard stickers
- [x] Add phone keyboard sticker reception and website image paste without extra controls or a paid generation service.
- [x] Test image reception, normal text, and existing chat delivery; verify phone integrations statically. Browser checks intercepted all writes; native compilation and real keyboard tests require phone builds.
- [ ] Confirm Genmoji and Emoji Kitchen on rebuilt iPhone and Android apps (requires user’s phones).

## Likes display
- [x] Remove View likes; suppress single-like summaries and show You for own likes.
- [x] Like counts open the likers list; checked Home and post details with intercepted requests, 12 rule tests pass.

## Preloading and playback handoff
- [x] Start mounted embed downloads ahead of Home and ordinary grid scrolling; preserve X/Threads block navigation. Browser checked off-screen downloads on Home and inside the grid scroller with intercepted players.
- [x] Keep visible neighbouring posts intact when another player starts; native pause, visible X preservation and off-screen suspension passed browser checks; 20 regression tests and platform guard pass.
- [ ] Confirm real iPhone/Android playback and loading speed (requires rebuilt phone apps).

## Agreed chat deletion and security decisions
- [x] Make chat deletion private to the deleting person, including shared-chat preservation during account deletion.
- [x] Verify username/password sign-in remains available, preserve helpful email errors, and update only the selected findings: 42 fixed, 4 accepted, 4 locked warnings remain active.
- [x] Verify chat isolation and new-message return with rollback-only database tests; signed-in browser deletion and reload pass with intercepted writes; platform guard unchanged; independent review clean. Full password sign-in and account deletion not exercised on real accounts.
