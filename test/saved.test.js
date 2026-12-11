// Saved posts (bookmarks) and promoted-post marks in the page hook. Invented ids, handles and text only.
const test = require("node:test");
const assert = require("node:assert");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { collectBookmark, collectPosts, collectArticleBody } = require("../src/page-hook.js");

const CREATE = "https://x.com/i/api/graphql/aB3dE/CreateBookmark";
const DELETE = "/i/api/graphql/fG5hI/DeleteBookmark";
const PAGE = "https://x.com/i/api/graphql/jK7lM/Bookmarks?variables=%7B%22count%22%3A20%7D";
const body = (id) => JSON.stringify({ variables: { tweet_id: id }, queryId: "q" });

test("collectBookmark reads the user's own bookmark and removal from X's answer, id from X's request", () => {
  assert.deepStrictEqual(collectBookmark(CREATE, body("111"), { data: { tweet_bookmark_put: "Done" } }), [{ id: "111", on: true }]);
  assert.deepStrictEqual(collectBookmark(DELETE, body("222"), { data: { tweet_bookmark_delete: "Done" } }), [{ id: "222", on: false }]);
  // Errors, answers without Done, and requests that do not name a post count nothing.
  assert.deepStrictEqual(collectBookmark(CREATE, body("111"), { errors: [{ code: 139 }] }), []);
  assert.deepStrictEqual(collectBookmark(CREATE, body("111"), { data: { tweet_bookmark_put: "Done" }, errors: [{ code: 1 }] }), []);
  assert.deepStrictEqual(collectBookmark(CREATE, body("111"), { data: { tweet_bookmark_put: "Failed" } }), []);
  assert.deepStrictEqual(collectBookmark(CREATE, body("111"), { data: null }), []);
  assert.deepStrictEqual(collectBookmark(CREATE, null, { data: { tweet_bookmark_put: "Done" } }), []);
  assert.deepStrictEqual(collectBookmark(CREATE, "not json", { data: { tweet_bookmark_put: "Done" } }), []);
  assert.deepStrictEqual(collectBookmark(CREATE, body("12a"), { data: { tweet_bookmark_put: "Done" } }), []);
  assert.deepStrictEqual(collectBookmark(CREATE, body("111"), null), []);
  // Other operations are not bookmarks.
  assert.deepStrictEqual(collectBookmark("/i/api/graphql/x/FavoriteTweet", body("111"), { data: { favorite_tweet: "Done" } }), []);
  assert.deepStrictEqual(collectBookmark("/i/api/graphql/x/CreateBookmarkX", body("111"), { data: { tweet_bookmark_put: "Done" } }), []);
});

test("X's new page (seen 2026-12-10): BookmarkAdd, BookmarkDelete, tweetId, and BookmarkTimeline with content.content", () => {
  const ADD = "https://x.com/i/api/graphql/Qw1Er2Ty3Ui4Op5As6Df7G/BookmarkAdd";
  const DEL = "https://x.com/i/api/graphql/Hj8Kl9Zx0Cv1Bn2Mq3Wr4T/BookmarkDelete";
  const TIMELINE = "https://x.com/i/api/graphql/Yu5Io6Pa7Sd8Fg9Hj0Kl1Z/BookmarkTimeline?variables=%7B%22count%22%3A20%7D";
  const newBody = (id) => JSON.stringify({ queryId: "q", variables: { tweetId: id } });
  assert.deepStrictEqual(collectBookmark(ADD, newBody("611"), { data: { tweet_bookmark_put: "Done" } }), [{ id: "611", on: true }]);
  assert.deepStrictEqual(collectBookmark(DEL, newBody("611"), { data: { tweet_bookmark_delete: "Done" } }), [{ id: "611", on: false }]);
  // X's answer decides the direction; an answer saying both or neither counts nothing.
  assert.deepStrictEqual(collectBookmark(ADD, newBody("611"), { data: { tweet_bookmark_put: "Done", tweet_bookmark_delete: "Done" } }), []);
  assert.deepStrictEqual(collectBookmark(ADD, newBody("611"), { data: { other: "Done" } }), []);
  assert.deepStrictEqual(collectBookmark(ADD, newBody("61x"), { data: { tweet_bookmark_put: "Done" } }), []);
  // The new bookmarks timeline: the item holds tweet_results (with its own rest_id too) in content.content.
  const quoting = tweet("621", "quoter_new", "Look");
  quoting.quoted_status_result = { result: tweet("629", "quoted_new", "Quoted") };
  const page = { data: { bookmark_timeline_v2: { id: "t", timeline: { id: "t", instructions: [{ entries: [
    { content: { content: { tweet_results: { rest_id: "621", result: quoting } } } },
    { content: { content: { tweet_results: { rest_id: "622", result: { __typename: "TweetWithVisibilityResults", tweet: tweet("622", "hidden_new", "x") } } } } },
    // A result without its own rest_id: the id tweet_results carries is used.
    { content: { content: { tweet_results: { rest_id: "623", result: { __typename: "Tweet" } } } } },
  ] }], response_objects: {} } } } };
  assert.deepStrictEqual(collectBookmark(TIMELINE, null, page), [
    { id: "621", on: true, page: true },
    { id: "622", on: true, page: true },
    { id: "623", on: true, page: true },
  ]);
  assert.deepStrictEqual(collectBookmark("/i/api/graphql/x/BookmarkFoldersSlice?variables=%7B%7D", null, page), []);
});

test("collectBookmark lists the bookmarks page's own posts, not the posts they quote, and not search or folders", () => {
  const quoting = tweet("301", "quoter_one", "Look at this");
  quoting.quoted_status_result = { result: tweet("309", "quoted_two", "The quoted post") };
  const page = { data: { bookmark_timeline_v2: { timeline: { instructions: [{ entries: [
    { content: { itemContent: { tweet_results: { result: quoting } } } },
    { content: { itemContent: { tweet_results: { result: { __typename: "TweetWithVisibilityResults", tweet: tweet("302", "hidden_one", "x") } } } } },
  ] }] } } } };
  assert.deepStrictEqual(collectBookmark(PAGE, null, page), [
    { id: "301", on: true, page: true },
    { id: "302", on: true, page: true },
  ]);
  assert.deepStrictEqual(collectBookmark("/i/api/graphql/x/BookmarkSearchTimeline?v=1", null, page), []);
  assert.deepStrictEqual(collectBookmark("/i/api/graphql/x/BookmarkFolderTimeline", null, page), []);
  assert.deepStrictEqual(collectBookmark(PAGE, null, null), []);
});

function tweet(id, handle, text, extra = {}) {
  return {
    __typename: "Tweet",
    rest_id: id,
    core: { user_results: { result: { __typename: "User", rest_id: "9" + id, core: { screen_name: handle, name: "Name " + handle } } } },
    legacy: { full_text: text },
    ...extra,
  };
}

test("collectPosts gives every post its text and author name, and marks promoted posts", () => {
  const json = {
    entries: [
      { content: { itemContent: { tweet_results: { result: tweet("401", "plain_amy", "Ordinary post") } } } },
      { content: { itemContent: { promotedMetadata: { advertiser_results: {} }, tweet_results: { result: tweet("402", "brand_co", "Buy now") } } } },
      // Modern shape: the promoted post wrapped in TweetWithVisibilityResults, snake_case marker.
      { content: { itemContent: { promoted_metadata: {}, tweet_results: { result: { __typename: "TweetWithVisibilityResults", tweet: tweet("403", "brand_two", "Also an ad") } } } } },
    ],
  };
  const byId = Object.fromEntries(collectPosts(json, null).map((p) => [p.id, p]));
  assert.deepStrictEqual(byId["401"], { id: "401", author: "plain_amy", name: "Name plain_amy", text: "Ordinary post" });
  assert.strictEqual(byId["402"].ad, true);
  assert.strictEqual(byId["403"].ad, true);
  // A long display name is cut at 50 characters.
  const long = tweet("404", "long_name", "x");
  long.core.user_results.result.core.name = "N".repeat(80);
  assert.strictEqual(collectPosts([long], null)[0].name, "N".repeat(50));
});

function hook({ fetchAnswer, xhrAnswer } = {}) {
  const events = [];
  const listeners = {};
  const sentBodies = [];
  const window = {
    addEventListener: (evt, fn) => ((listeners[evt] = listeners[evt] || []).push(fn)),
    dispatchEvent: (evt) => events.push(JSON.parse(evt.detail)),
    fetch: async () => ({ ok: true, headers: { get: () => "application/json" }, clone: () => ({ json: async () => fetchAnswer }) }),
  };
  class FakeXHR {
    constructor() {
      this.listeners = {};
      this.status = 200;
      this.responseType = "";
      this.responseText = JSON.stringify(xhrAnswer || {});
    }
    addEventListener(evt, fn) {
      (this.listeners[evt] = this.listeners[evt] || []).push(fn);
    }
    trigger(evt) {
      for (const fn of this.listeners[evt] || []) fn.call(this);
    }
    open() {}
    send(b) {
      sentBodies.push(b);
    }
  }
  class CustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  const ctx = { window, XMLHttpRequest: FakeXHR, CustomEvent, Date, Number, Array, String, JSON, Map, Set, WeakMap, Boolean, console };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/page-hook.js"), "utf8"), ctx);
  for (const fn of listeners["xh-ready"] || []) fn();
  return { window, FakeXHR, events, sentBodies };
}

test("a bookmark made through fetch is emitted in b with the id from the request body", async () => {
  const rt = hook({ fetchAnswer: { data: { tweet_bookmark_put: "Done" } } });
  await rt.window.fetch(CREATE, { method: "POST", body: body("5551") });
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(rt.events.length, 1);
  assert.deepStrictEqual(rt.events[0].b, [{ id: "5551", on: true }]);
});

test("a bookmark removed through XMLHttpRequest is emitted, and the call passes through unchanged", () => {
  const rt = hook({ xhrAnswer: { data: { tweet_bookmark_delete: "Done" } } });
  const xhr = new rt.FakeXHR();
  xhr.open("POST", DELETE);
  xhr.send(body("5552"));
  xhr.trigger("load");
  assert.deepStrictEqual(rt.sentBodies, [body("5552")]);
  assert.strictEqual(rt.events.length, 1);
  assert.deepStrictEqual(rt.events[0].b, [{ id: "5552", on: false }]);
});

test("posts loaded for the bookmarks page are emitted as page entries next to their data", async () => {
  const rt = hook({ fetchAnswer: { data: { bookmark_timeline_v2: { timeline: { instructions: [{ entries: [
    { content: { itemContent: { tweet_results: { result: tweet("601", "saver_one", "Worth keeping") } } } },
  ] }] } } } } });
  await rt.window.fetch(PAGE);
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(rt.events.length, 1);
  assert.deepStrictEqual(rt.events[0].b, [{ id: "601", on: true, page: true }]);
  assert.strictEqual(rt.events[0].v[0].text, "Worth keeping");
});

// ---------- whole texts and articles (saved-full-text). Invented ids, handles, text and image addresses. ----------

const DETAIL = "https://x.com/i/api/graphql/Zz9Yy8/TweetDetail?variables=%7B%7D";
const article = (id, extra = {}) => ({
  article: {
    article_results: {
      result: {
        rest_id: id,
        title: "How we grew a newsletter",
        preview_text: "Short summary of the piece",
        cover_media_results: { result: { media_info: { original_img_url: "https://pbs.twimg.com/media/invented.jpg", original_img_width: 1200 } } },
        ...extra,
      },
    },
  },
});

test("collectPosts sends the whole text of a long post next to the 600-character preview, and none for short ones", () => {
  const long = tweet("701", "long_writer", "cut", { note_tweet: { note_tweet_results: { result: { text: "a".repeat(30000) } } } });
  const [p] = collectPosts([long], null);
  assert.strictEqual(p.text.length, 600);
  assert.strictEqual(p.full.length, 25000, "cut at X's longest post");
  const [exact] = collectPosts([tweet("702", "short_one", "b".repeat(600))], null);
  assert.strictEqual(exact.full, undefined, "600 characters fit in the preview");
  // Emoji count as one character each, and are not split.
  const [emoji] = collectPosts([tweet("703", "emoji_fan", "😀".repeat(601))], null);
  assert.strictEqual(Array.from(emoji.full).length, 601);
  assert.strictEqual(Array.from(emoji.text).length, 600);
});

test("collectPosts reads an article's card on the article post only, not on a post quoting it", () => {
  const quoted = tweet("712", "article_author", "", article("9712"));
  const quoting = tweet("711", "quoter", "Read this", { quoted_status_result: { result: quoted } });
  const byId = Object.fromEntries(collectPosts([quoting], null).map((p) => [p.id, p]));
  assert.deepStrictEqual(byId["712"].article, { i: "9712", t: "How we grew a newsletter", s: "Short summary of the piece", c: "https://pbs.twimg.com/media/invented.jpg" });
  assert.strictEqual(byId["711"].article, undefined);
  // A cover elsewhere than X's image host, or a bad id, is not kept.
  const [offsite] = collectPosts([tweet("713", "a_b", "", article("9713", { cover_media_results: { result: { media_info: { original_img_url: "https://evil.example/x.jpg" } } } }))], null);
  assert.deepStrictEqual(offsite.article, { i: "9713", t: "How we grew a newsletter", s: "Short summary of the piece" });
  const [badId] = collectPosts([tweet("714", "a_b", "x", article("12a"))], null);
  assert.strictEqual(badId.article, undefined);
});

test("collectArticleBody reads an opened article's blocks from TweetDetail only, as [kind, text]", () => {
  const blocks = [
    { key: "a", type: "header-two", text: "Start", data: {}, inlineStyleRanges: [{ style: "Bold" }], entityRanges: [] },
    { key: "b", type: "unstyled", text: "First paragraph.", data: {}, inlineStyleRanges: [], entityRanges: [{ key: 0 }] },
    { key: "c", type: "atomic", text: " ", data: {}, inlineStyleRanges: [], entityRanges: [{ key: 1 }] },
    { key: "d", type: "unstyled", text: "", data: {} },
    { key: "e", type: "some-new-kind", text: "Still text.", data: {} },
    { key: "f", type: "ordered-list-item", text: "One", data: {} },
  ];
  const json = { data: { threaded_conversation_with_injections_v2: { instructions: [{ entries: [
    { content: { itemContent: { tweet_results: { result: tweet("721", "writer", "", article("9721", { content_state: { blocks, entityMap: [{ key: "0" }] } })) } } } },
  ] }] } } };
  assert.deepStrictEqual(collectArticleBody(DETAIL, json), [{ id: "721", b: [["h2", "Start"], ["p", "First paragraph."], ["media", ""], ["p", "Still text."], ["ol", "One"]] }]);
  // Timelines and the bookmarks page carry no bodies, even with the same shape.
  assert.deepStrictEqual(collectArticleBody("https://x.com/i/api/graphql/q/HomeTimeline", json), []);
  assert.deepStrictEqual(collectArticleBody(PAGE, json), []);
  // Only media, or no blocks: nothing.
  const onlyMedia = tweet("722", "writer", "", article("9722", { content_state: { blocks: [{ type: "atomic", text: " " }] } }));
  assert.deepStrictEqual(collectArticleBody(DETAIL, [onlyMedia]), []);
  assert.deepStrictEqual(collectArticleBody(DETAIL, [tweet("723", "writer", "", article("9723"))]), []);
});

test("collectArticleBody stops at 100,000 characters and 3,000 blocks", () => {
  const big = Array.from({ length: 30 }, (_, i) => ({ type: "unstyled", text: String(i % 10).repeat(4000) }));
  const [{ b }] = collectArticleBody(DETAIL, [tweet("731", "writer", "", article("9731", { content_state: { blocks: big } }))]);
  assert.strictEqual(b.reduce((n, [, t]) => n + t.length, 0), 100000);
  assert.strictEqual(b.length, 25);
  const many = Array.from({ length: 3500 }, () => ({ type: "unstyled", text: "x" }));
  const [{ b: b2 }] = collectArticleBody(DETAIL, [tweet("732", "writer", "", article("9732", { content_state: { blocks: many } }))]);
  assert.strictEqual(b2.length, 3000);
});

test("an opened article's body is emitted in ab next to its post", async () => {
  const rt = hook({ fetchAnswer: { data: { entries: [tweet("741", "writer", "", article("9741", { content_state: { blocks: [{ type: "unstyled", text: "Body text" }] } }))] } } });
  await rt.window.fetch(DETAIL);
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(rt.events.length, 1);
  assert.deepStrictEqual(rt.events[0].ab, [{ id: "741", b: [["p", "Body text"]] }]);
  assert.strictEqual(rt.events[0].v[0].article.i, "9741");
});
