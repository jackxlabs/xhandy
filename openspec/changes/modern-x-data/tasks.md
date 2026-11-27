# Tasks

Branch `feat/contrib-ffcclabs` (worktree `../x-helper-contrib`). Every commit carries `Co-authored-by: ffcclabs <340524168+ffcclabs@users.noreply.github.com>`.

## 1. Fields
- [ ] 1.1 Port the shared readers (`postTime`, `postReply`, `postText`, `count`) and use them in `collectPosts`, the own-post reader, inbound (likes, replies, quotes, mentions) and the viewer. Check: his `test/modern-data.test.js` and fixture pass; every existing unit test passes unchanged.

## 2. First-page data
- [ ] 2.1 `preloadedPayloads(source)` and the inline-script observer (each script once, JSON.parse only, disconnect on `load`). Check: unit test on `modern-timeline.html` finds the payloads; a script with `requestId` but non-JSON values yields nothing and throws nothing; the openspec rule is updated.

## 3. e2e
- [ ] 3.1 A "modern" e2e page built from his fixture: badges show views and age, reply review records an own reply, inbound shows a reply to me, the viewer is detected without the profile link. Check: `CHROMIUM=/usr/bin/chromium npm run e2e` passes on old, a, b, c and modern.

## 4. Docs
- [ ] 4.1 README credits (both languages), release notes line for 0.9.0. Check: `npm test`.
