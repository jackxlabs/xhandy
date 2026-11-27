const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

function hasKey(obj, target) {
  if (!obj || typeof obj !== "object") return false;
  if (Array.isArray(obj)) return obj.some((v) => hasKey(v, target));
  if (Object.hasOwn(obj, target)) return true;
  return Object.values(obj).some((v) => hasKey(v, target));
}

test("snowflake helpers round-trip millisecond timestamps", async () => {
  const { toSnowflake, fromSnowflake, createModernIds } = await import("./modern-x.mjs");
  const now = 1795650000000;
  const id = toSnowflake(now, 7);
  assert.ok(id.length >= 18);
  assert.equal(fromSnowflake(id), now);

  const { idMap, timeMap } = createModernIds(now);
  assert.equal(fromSnowflake(idMap["111"]), timeMap["111"]);
  assert.equal(now - fromSnowflake(idMap["222"]), 3 * 86400e3);
});

test("toModernGraphQL converts all fixture JSONs and drops every legacy object", async () => {
  const { toModernGraphQL, createModernIds } = await import("./modern-x.mjs");
  const now = 1795650000000;
  const { idMap, timeMap } = createModernIds(now);

  for (const file of ["home-timeline.json", "user-tweets.json", "following.json", "notifications.json"]) {
    const raw = JSON.parse(readFileSync(join(__dirname, "fixtures", file), "utf8"));
    const modern = toModernGraphQL(raw, { idMap, timeMap });
    assert.equal(hasKey(modern, "legacy"), false, `${file} must have no legacy objects`);
    assert.equal(hasKey(modern, "quoted_status_result"), false, `${file} must rename quoted_status_result`);
    assert.equal(hasKey(modern, "viewer_v2"), false, `${file} must rename viewer_v2`);
    assert.equal(hasKey(modern, "notification_icon"), false, `${file} must rename notification_icon`);
  }

  // Spot-check key modern fields on home-timeline and notifications.
  const home = toModernGraphQL(JSON.parse(readFileSync(join(__dirname, "fixtures/home-timeline.json"), "utf8")), { idMap, timeMap });
  assert.equal(home.data.viewer.user_results.result.profile_bio.description, "Building small solar monitoring tools. Notes on batteries and inverters.");
  const t111 = home.data.home.home_timeline_urt.instructions[1].entries[0].content.itemContent.tweet_results.result;
  assert.equal(t111.rest_id, idMap["111"]);
  assert.equal(t111.details.full_text, "post 111");
  assert.equal(t111.details.created_at_ms, timeMap["111"]);
  assert.equal(t111.counts.favorite_count, 42);
  assert.equal(t111.quoted_tweet_results.result.details.full_text, "post 900");

  const notif = toModernGraphQL(JSON.parse(readFileSync(join(__dirname, "fixtures/notifications.json"), "utf8")));
  assert.equal(notif.data.viewer.user_results.result.core.screen_name, "viewer_jack");
  const likeNotif = notif.data.notification_timeline.timeline.instructions[0].entries[0].content.itemContent;
  assert.equal(likeNotif.icon, "heart_icon");
  assert.equal(likeNotif.template.from_users[0].id_results.result.core.screen_name, "liker_bob");
  assert.equal(likeNotif.template.target_objects[0].id_results.result.details.full_text, "First post by jack");
  const replyTweet = notif.data.notification_timeline.timeline.instructions[0].entries[4].content.itemContent.tweet_results.result;
  assert.equal(replyTweet.reply_to_results.rest_id, "501");
  assert.equal(replyTweet.reply_to_user_results.result.core.screen_name, "viewer_jack");
  assert.deepEqual(replyTweet.details.display_text_range, [13, 24]);
});

test("toModernGraphQL converts mentions, counts, and legacy User fields", async () => {
  const { toModernGraphQL } = await import("./modern-x.mjs");
  const sample = {
    __typename: "Tweet",
    rest_id: "555",
    core: {
      user_results: {
        result: {
          __typename: "User",
          rest_id: "1",
          legacy: { screen_name: "alice", name: "Alice", description: "Solar notes", following: true, followed_by: false, followers_count: 120 },
        },
      },
    },
    legacy: {
      full_text: "@bob hello @carol",
      display_text_range: [5, 17],
      created_at: "Wed Nov 11 12:00:00 +0000 2026",
      reply_count: 2,
      favorite_count: 5,
      retweet_count: 1,
      quote_count: 0,
      in_reply_to_status_id_str: "111",
      in_reply_to_screen_name: "bob",
      entities: { user_mentions: [{ id_str: "3", screen_name: "carol", indices: [11, 17] }] },
    },
  };
  const modern = toModernGraphQL(sample);
  assert.equal(hasKey(modern, "legacy"), false);
  assert.equal(modern.core.user_results.result.core.screen_name, "alice");
  assert.equal(modern.core.user_results.result.relationship_perspectives.following, true);
  assert.equal(modern.core.user_results.result.relationship_counts.followers, 120);
  assert.equal(modern.core.user_results.result.profile_bio.description, "Solar notes");
  assert.deepEqual(modern.counts, { reply_count: 2, favorite_count: 5, retweet_count: 1, quote_count: 0 });
  assert.deepEqual(modern.mention_entities, [{ id_str: "3", screen_name: "carol", indices: [11, 17] }]);
  assert.equal(modern.reply_to_results.rest_id, "111");
  assert.equal(modern.reply_to_user_results.result.core.screen_name, "bob");
});

test("modernHtml transforms fixtures into modern X DOM without breaking focal or Draft.js pages", async () => {
  const { modernHtml, createModernIds } = await import("./modern-x.mjs");
  const { idMap } = createModernIds(1795650000000);

  const tl = modernHtml(readFileSync(join(__dirname, "fixtures/timeline.html"), "utf8"), "timeline", idMap);
  assert.doesNotMatch(tl, /<article[^>]*data-testid=/);
  assert.doesNotMatch(tl, /<time\b/);
  assert.match(tl, /<div role="link" data-e2e-wrapper="fresh" tabindex="0"><article id="fresh">/);
  assert.match(tl, new RegExp(`href="/alice/status/${idMap["111"]}"`));
  assert.match(tl, new RegExp(`href="/compose/post\\?in_reply_to=${idMap["111"]}"`));
  assert.match(tl, /<form>[\s\S]*<textarea aria-label="Post your reply" aria-multiline="true" aria-autocomplete="list"/);
  assert.match(tl, /<button type="button" data-slot="xds-button">Reply<\/button>/);
  assert.match(tl, /<nav><a aria-label="Profile" href="\/me_test">Profile<\/a><\/nav>/);
  assert.doesNotMatch(tl, /data-testid="tweetButton"/);

  const st = modernHtml(readFileSync(join(__dirname, "fixtures/status.html"), "utf8"), "status", idMap);
  assert.match(st, /<a data-base-ui-tooltip-trigger data-status aria-current="page" href="\/alice\/status\/111"><time id="t-focal"><\/time><\/a>/);
  assert.doesNotMatch(st, /<time id="t-reply">/);
  assert.match(st, /<form id="inline-reply" class="cmp">/);

  const ds = modernHtml(readFileSync(join(__dirname, "fixtures/draft-status.html"), "utf8"), "draft-status", idMap);
  assert.match(ds, /<time id="t-focal"><\/time>/);
  assert.match(ds, /tweetButtonInline/); // real Draft.js composer kept as is

  const prof = modernHtml(readFileSync(join(__dirname, "fixtures/profile.html"), "utf8"), "profile", idMap);
  assert.doesNotMatch(prof, /data-testid="9-follow"/);
  assert.match(prof, /<button type="button" data-slot="xds-button" aria-label="Follow @eve">Follow<\/button>/);

  const fol = modernHtml(readFileSync(join(__dirname, "fixtures/following.html"), "utf8"), "following", idMap);
  assert.doesNotMatch(fol, /data-testid="20-unfollow"/);
  assert.match(fol, /<button type="button" data-slot="xds-button" data-e2e-uid="20" aria-label="Following @zed">Following<\/button>/);

  const own = modernHtml(readFileSync(join(__dirname, "fixtures/own-profile.html"), "utf8"), "own-profile", idMap);
  assert.doesNotMatch(own, /<article[^>]*data-testid=/);
  assert.match(own, /document\.getElementById\(id\)\?\.setAttribute/);
});

test("modernHtml throws loudly when a fixture is missing an expected pattern", async () => {
  const { modernHtml } = await import("./modern-x.mjs");
  assert.throws(() => modernHtml("<html><body>no nav</body></html>", "timeline"), /expected pattern did not match/);
  assert.throws(
    () => modernHtml('<nav><a data-testid="AppTabBar_Profile_Link" href="/me_test"></a></nav>', "timeline"),
    /expected pattern did not match/
  );
  assert.throws(() => modernHtml("", "unknown-kind"), /unknown fixture kind/);
});

test("toModernGraphQL throws on cyclic input instead of recursing forever", async () => {
  const { toModernGraphQL } = await import("./modern-x.mjs");
  const cyc = { __typename: "Tweet" };
  cyc.self = cyc;
  assert.throws(() => toModernGraphQL(cyc), /cyclic input/);
});
