// Runs in the page's own JS world (MAIN) so it can see the responses X's web app already
// receives, including GraphQL payloads X embeds in inline scripts of the first page. It never
// sends requests of its own, never executes page code, and never modifies responses.
(function () {
  function count(value) {
    if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) return undefined;
      const n = Number(trimmed);
      return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
    }
    return undefined;
  }

  function pickCount(oldVal, newVal) {
    const a = count(oldVal);
    const b = count(newVal);
    if (a === undefined || (a === 0 && b !== undefined)) return b;
    return a;
  }

  function nonEmptyObject(value) {
    return value && typeof value === "object" && Object.keys(value).length > 0 ? value : null;
  }

  function pickObject(oldVal, newVal) {
    return nonEmptyObject(oldVal) || nonEmptyObject(newVal) || oldVal;
  }

  function extractViewer(json) {
    return (
      nonEmptyObject(json?.data?.viewer_v2?.user_results?.result) ||
      nonEmptyObject(json?.data?.viewer?.user_results?.result)
    );
  }

  function userIdentity(u) {
    if (!u || typeof u !== "object") return { handle: null, id: null, name: null };
    const handle = (u.core && u.core.screen_name) || (u.legacy && u.legacy.screen_name) || null;
    const rawId = u.rest_id != null && u.rest_id !== "" ? u.rest_id : u.legacy?.id_str;
    const id = rawId != null && rawId !== "" ? String(rawId) : null;
    const name = (u.core && u.core.name) || (u.legacy && u.legacy.name) || null;
    return {
      handle: typeof handle === "string" && handle ? handle : null,
      id,
      name: typeof name === "string" && name ? name : null,
    };
  }

  function userBio(u) {
    if (!u || typeof u !== "object") return undefined;
    // X sends links in the bio as t.co; put back the address the user wrote.
    const expand = (text, urls) => {
      if (typeof text !== "string" || !Array.isArray(urls)) return text;
      for (const x of urls) {
        if (x && typeof x.url === "string" && x.url && typeof x.expanded_url === "string") text = text.split(x.url).join(x.expanded_url);
      }
      return text;
    };
    const legacy = expand(u.legacy?.description, u.legacy?.entities?.description?.urls);
    const modern = expand(u.profile_bio?.description, u.profile_bio?.entities?.url?.urls || u.profile_bio?.entities?.description?.urls);
    if (typeof legacy === "string" && (legacy.length > 0 || typeof modern !== "string")) return legacy;
    if (typeof modern === "string") return modern;
    return undefined;
  }

  // Extract signed-in user info (handle, id, followers, bio) from viewer or matching User nodes in root.
  function collectMe(root, me) {
    if (!root || typeof root !== "object") return null;
    const viewer = extractViewer(root);
    let handle = null;
    let id = null;
    let followers;
    let bio;
    function takeBio(u) {
      const b = userBio(u);
      if (b !== undefined && (bio === undefined || (bio === "" && b !== ""))) bio = b;
    }
    if (viewer) {
      const info = userIdentity(viewer);
      handle = info.handle;
      id = info.id;
      const fc = pickCount(viewer.legacy?.followers_count, viewer.relationship_counts?.followers);
      if (fc !== undefined) followers = fc;
      takeBio(viewer);
    }
    const hasViewerId = Boolean(handle || id);
    const targetHandle = (handle || (!hasViewerId && me?.handle) || "").toLowerCase() || null;
    const viewerId = id;
    const targetId = !targetHandle && (viewerId || (!hasViewerId && me?.id != null ? String(me.id) : null));
    if (targetHandle || targetId) {
      const stack = [root];
      while (stack.length) {
        const v = stack.pop();
        if (!v || typeof v !== "object") continue;
        if (Array.isArray(v)) {
          for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
          continue;
        }
        if (v.__typename === "User") {
          const info = userIdentity(v);
          // Keep handle and id from the same User node (or data.viewer), never a stale me.id.
          const sameHandle = targetHandle && info.handle && info.handle.toLowerCase() === targetHandle;
          const sameViewerId = viewerId && !info.handle && info.id === viewerId;
          const sameIdOnly = targetId && info.id && info.id === targetId;
          if (sameHandle) {
            if (!handle) handle = info.handle;
            if (!id && info.id) id = info.id;
            const fc = pickCount(v.legacy?.followers_count, v.relationship_counts?.followers);
            if (fc !== undefined && (followers === undefined || fc > followers)) followers = fc;
            takeBio(v);
          } else if (sameViewerId) {
            const fc = pickCount(v.legacy?.followers_count, v.relationship_counts?.followers);
            if (fc !== undefined && (followers === undefined || fc > followers)) followers = fc;
            takeBio(v);
          } else if (sameIdOnly) {
            if (!handle && info.handle) {
              handle = info.handle;
              id = info.id;
            } else if (!id) {
              id = info.id;
            }
            if (!handle || !info.handle || info.handle.toLowerCase() === handle.toLowerCase()) {
              const fc = pickCount(v.legacy?.followers_count, v.relationship_counts?.followers);
              if (fc !== undefined && (followers === undefined || fc > followers)) followers = fc;
              takeBio(v);
            }
          }
        }
        for (const k in v) stack.push(v[k]);
      }
    }
    if (!handle && !id) return null;
    const out = {};
    if (handle) out.handle = handle;
    if (id) out.id = id;
    if (followers !== undefined) out.followers = followers;
    if (bio !== undefined) out.bio = bio;
    return out;
  }

  // Walk any JSON value and collect User objects that carry relationship info (never the viewer).
  function collectRelations(root, me) {
    const out = new Map();
    const viewer = extractViewer(root);
    const vInfo = viewer ? userIdentity(viewer) : { handle: null, id: null };
    const myHandle = (me?.handle || vInfo.handle || "").toLowerCase() || null;
    const myId = (me?.id ?? vInfo.id) != null ? String(me?.id ?? vInfo.id) : null;
    const stack = [root];
    while (stack.length) {
      const v = stack.pop();
      if (!v || typeof v !== "object") continue;
      if (Array.isArray(v)) {
        for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
        continue;
      }
      if (v.__typename === "User") {
        // Require relationship_perspectives; deprecated legacy booleans can be stale always-false values.
        const r = v.relationship_perspectives;
        const info = userIdentity(v);
        if (r && typeof r === "object" && info.handle) {
          const key = info.handle.toLowerCase();
          const isMe = (myId && info.id && info.id === myId) || (myHandle && key === myHandle);
          if (!isMe) {
            const entry = {
              handle: info.handle,
              name: info.name,
              id: info.id,
            };
            // Only pass a flag X actually sent: an omitted one is unknown, not false.
            if (typeof r.following === "boolean") entry.following = r.following;
            if (typeof r.followed_by === "boolean") entry.followedBy = r.followed_by;
            const fc = pickCount(v.legacy?.followers_count, v.relationship_counts?.followers);
            if (fc !== undefined) entry.followers = fc;
            const fg = pickCount(v.legacy?.friends_count, v.relationship_counts?.following);
            if (fg !== undefined) entry.followingCount = fg;
            const existing = out.get(key);
            if (existing) {
              if (!entry.name && existing.name) entry.name = existing.name;
              if (!entry.id && existing.id) entry.id = existing.id;
              for (const k of ["following", "followedBy", "followers", "followingCount"]) {
                if (entry[k] == null && existing[k] != null) entry[k] = existing[k];
              }
            }
            out.set(key, entry);
          }
        }
      }
      for (const k in v) stack.push(v[k]);
    }
    return [...out.values()];
  }

  function decodeEntities(s) {
    return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  }

  function postTime(tweet) {
    if (tweet.legacy?.created_at) {
      const raw = tweet.legacy.created_at;
      const t = /^\d+$/.test(String(raw)) ? Number(raw) : Date.parse(raw);
      if (Number.isFinite(t) && t > 0) return t;
    }
    const rawMs = tweet.details?.created_at_ms;
    if (rawMs != null && rawMs !== "") {
      const ms = typeof rawMs === "number" ? rawMs : (/^\d+$/.test(String(rawMs)) ? Number(rawMs) : NaN);
      if (Number.isFinite(ms) && ms > 0) return ms;
    }
    return NaN;
  }

  function postReply(tweet) {
    const legacy = tweet.legacy;
    const parent = tweet.reply_to_results;
    const target = tweet.reply_to_user_results;
    const user = target?.result;
    const rawId =
      legacy?.in_reply_to_status_id_str ||
      parent?.rest_id ||
      parent?.result?.rest_id ||
      parent?.result?.tweet?.rest_id ||
      null;
    const rawUserId =
      legacy?.in_reply_to_user_id_str ||
      user?.rest_id ||
      target?.rest_id ||
      null;
    const handle =
      legacy?.in_reply_to_screen_name ||
      user?.core?.screen_name ||
      user?.legacy?.screen_name ||
      null;
    return {
      id: rawId != null && rawId !== "" ? String(rawId) : null,
      handle: typeof handle === "string" && handle ? handle : null,
      userId: rawUserId != null && rawUserId !== "" ? String(rawUserId) : null,
    };
  }

  function postText(tweet) {
    const rawNote = tweet.note_tweet?.note_tweet_results?.result?.text;
    const noteText =
      typeof rawNote === "string" && rawNote
        ? rawNote
        : typeof tweet.note_tweet?.text === "string" && tweet.note_tweet.text
          ? tweet.note_tweet.text
          : "";
    if (noteText) return decodeEntities(noteText);
    const legacyText = tweet.legacy?.full_text;
    const detailsText = tweet.details?.full_text;
    const useLegacy =
      typeof legacyText === "string" && (legacyText.length > 0 || typeof detailsText !== "string");
    const text = useLegacy ? legacyText : detailsText;
    if (typeof text !== "string") return undefined;
    const range = useLegacy ? tweet.legacy?.display_text_range : tweet.details?.display_text_range;
    const display =
      Array.isArray(range) && range.length === 2 && Number.isInteger(range[0]) && Number.isInteger(range[1])
        ? Array.from(text).slice(range[0], range[1]).join("")
        : text;
    return decodeEntities(display);
  }

  const COUNT_KEYS = new Set(["views", "replies", "likes", "authorFollowers"]);
  // Order-independent merge so an earlier or later stub (text: "", views: 0) never overwrites a fuller record.
  function mergePost(prev, next) {
    if (!prev) return next;
    const merged = { ...prev };
    for (const [k, val] of Object.entries(next)) {
      if (val === undefined || val === null) continue;
      const cur = merged[k];
      if (cur === undefined || cur === null) {
        merged[k] = val;
      } else if (typeof val === "string") {
        if (val !== "" && (cur === "" || (k === "text" && val.length > cur.length))) merged[k] = val;
      } else if (COUNT_KEYS.has(k)) {
        if (val > cur) merged[k] = val;
      } else if (k === "at") {
        if (cur <= 0 && val > 0) merged[k] = val;
      }
    }
    return merged;
  }

  // An X article's card, on the post that is the article (not on a post quoting it: that one is its own Tweet
  // object): article id, title, summary and cover image address (seen on real X 2026-12-10, both pages).
  function articleCard(tweet) {
    const r = tweet.article && tweet.article.article_results && tweet.article.article_results.result;
    if (!r || typeof r !== "object" || r.rest_id == null || !/^\d{1,20}$/.test(String(r.rest_id))) return undefined;
    const card = { i: String(r.rest_id) };
    if (typeof r.title === "string" && r.title) card.t = Array.from(r.title).slice(0, 200).join("");
    if (typeof r.preview_text === "string" && r.preview_text) card.s = Array.from(r.preview_text).slice(0, 300).join("");
    const cover = r.cover_media_results?.result?.media_info?.original_img_url;
    if (typeof cover === "string" && cover.startsWith("https://pbs.twimg.com/") && cover.length <= 500) card.c = cover;
    return card;
  }

  // Walk any JSON value and collect post stats: [{ id, views?, replies?, likes?, at?, to?, author?, authorFollowers?, inReplyTo?, text?, full?, article? }].
  // text and name are cut to 600 and 50 characters (store.js MAX_POST_TEXT, MAX_POST_NAME); a longer text also
  // comes whole in full, up to X's longest post (MAX_FULL_TEXT); article is the card of an X article; ad marks a
  // promoted post.
  function collectPosts(root, me) {
    const out = new Map();
    const ads = new Set(); // ids of posts X shows as ads: the timeline item holding them has promotedMetadata
    const stack = [root];
    while (stack.length) {
      const v = stack.pop();
      if (!v || typeof v !== "object") continue;
      if (Array.isArray(v)) {
        for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
        continue;
      }
      if ((v.promotedMetadata || v.promoted_metadata) && v.tweet_results) {
        let ad = v.tweet_results.result;
        if (ad && ad.tweet) ad = ad.tweet; // TweetWithVisibilityResults
        if (ad && ad.rest_id) ads.add(String(ad.rest_id));
      }
      if (v.__typename === "Tweet" && v.rest_id) {
        const post = { id: String(v.rest_id) };
        const views = count(v.views?.count);
        if (views !== undefined) post.views = views;
        const replies = pickCount(v.legacy?.reply_count, v.counts?.reply_count);
        if (replies !== undefined) post.replies = replies;
        const likes = pickCount(v.legacy?.favorite_count, v.counts?.favorite_count);
        if (likes !== undefined) post.likes = likes;
        const at = postTime(v);
        if (Number.isFinite(at)) post.at = at;
        const user = v.core && v.core.user_results && v.core.user_results.result;
        const author = user && ((user.core && user.core.screen_name) || (user.legacy && user.legacy.screen_name));
        if (typeof author === "string" && author) {
          post.author = author;
        }
        const followers = pickCount(user?.legacy?.followers_count, user?.relationship_counts?.followers);
        if (followers !== undefined) post.authorFollowers = followers;
        const reply = postReply(v);
        if (reply.id) post.inReplyTo = reply.id;
        if (reply.handle) post.to = reply.handle;
        const name = user && ((user.core && user.core.name) || (user.legacy && user.legacy.name));
        if (typeof name === "string" && name) post.name = Array.from(name).slice(0, 50).join("");
        const text = postText(v);
        if (text) {
          const all = Array.from(text);
          post.text = all.slice(0, 600).join("");
          if (all.length > 600) post.full = all.slice(0, MAX_FULL_TEXT).join("");
        }
        const card = articleCard(v);
        if (card) post.article = card;
        out.set(post.id, mergePost(out.get(post.id), post));
      }
      for (const k in v) stack.push(v[k]);
    }
    for (const id of ads) {
      const post = out.get(id);
      if (post) post.ad = true;
    }
    return [...out.values()];
  }
  const collectViews = collectPosts;

  // The user's own follow or unfollow, from X's reply to it: POST .../friendships/create.json
  // (or destroy.json) answers with the account. Seeing the request rather than a button means
  // every way of following counts (Follow buttons, the post's ⋯ menu, ...), and failed ones don't.
  const FRIENDSHIP = /\/friendships\/(create|destroy)\.json(\?|$)/;
  function collectFriendship(url, json) {
    const m = FRIENDSHIP.exec(url);
    if (!m || !json || typeof json.screen_name !== "string") return [];
    return [{ handle: json.screen_name, name: json.name || null, id: json.id_str || null, on: m[1] === "create" }];
  }

  // The user's own like or unlike, from X's answer to its GraphQL mutation, which comes without the post, so the
  // post's id is read from the request X itself sent. Seeing X's answer rather than a button means likes count
  // even when X's page has no like-button mark, and failed ones don't. Only the operations seen on real X are read
  // (their request body too): FavoriteTweet, UnfavoriteTweet, and the unlike X's new page sends since 2026-12,
  // likeButtonControlUnfavoriteMutation. X's answer decides the direction: {"data":{"favorite_tweet":"Done"}} or
  // {"data":{"unfavorite_tweet":"Done"}}. The id is variables.tweet_id, or variables.tweetId on the new page.
  const LIKE_URL = /\/graphql\/[^/]+\/(FavoriteTweet|UnfavoriteTweet|likeButtonControlUnfavoriteMutation)(\?|$)/;
  function collectLike(url, body, json) {
    if (typeof url !== "string" || !LIKE_URL.test(url) || !json || !json.data || typeof json.data !== "object") return [];
    const liked = json.data.favorite_tweet === "Done";
    const unliked = json.data.unfavorite_tweet === "Done";
    if (liked === unliked) return [];
    return requestPostId(body).map((id) => ({ id, on: liked }));
  }

  // The post a like or bookmark request names: variables.tweet_id, or variables.tweetId on X's new page.
  function requestPostId(body) {
    let vars = null;
    try {
      vars = typeof body === "string" ? JSON.parse(body).variables : null;
    } catch (_) {}
    const raw = vars && typeof vars === "object" ? (vars.tweet_id != null ? vars.tweet_id : vars.tweetId) : null;
    const id = raw != null ? String(raw) : "";
    return /^\d{1,20}$/.test(id) ? [id] : [];
  }

  // The user's own bookmark or its removal, read like a like: the mutation answers without the post, so the id
  // comes from the request X sent. Only the operations seen on real X are read: CreateBookmark and DeleteBookmark,
  // and BookmarkAdd and BookmarkDelete on X's new page (2026-12-10). X's answer decides, when it has no errors:
  // {"data":{"tweet_bookmark_put":"Done"}} is a bookmark, {"data":{"tweet_bookmark_delete":"Done"}} a removal.
  // Posts X loads for the bookmarks page itself (operation Bookmarks, or BookmarkTimeline on the new page; not
  // search or folders) are listed as page: true, so the library also fills with bookmarks made before Xhandy.
  const BOOKMARK_URL = /\/graphql\/[^/]+\/(CreateBookmark|DeleteBookmark|BookmarkAdd|BookmarkDelete)(\?|$)/;
  const BOOKMARKS_URL = /\/graphql\/[^/]+\/(Bookmarks|BookmarkTimeline)(\?|$)/;
  // Only each timeline item's own post is bookmarked: a post it quotes (quoted_status_result) is not. The item
  // holds tweet_results in itemContent, or in content.content on X's new page.
  function bookmarkedIds(root) {
    const ids = new Set();
    const stack = [root];
    while (stack.length) {
      const v = stack.pop();
      if (!v || typeof v !== "object") continue;
      if (Array.isArray(v)) {
        for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
        continue;
      }
      if (v.tweet_results && typeof v.tweet_results === "object") {
        let t = v.tweet_results.result;
        if (t && t.tweet) t = t.tweet; // TweetWithVisibilityResults
        const id = t && t.rest_id != null ? t.rest_id : v.tweet_results.rest_id;
        if (id != null && /^\d{1,20}$/.test(String(id))) ids.add(String(id));
        continue;
      }
      for (const k in v) stack.push(v[k]);
    }
    return [...ids];
  }

  function collectBookmark(url, body, json) {
    if (typeof url !== "string" || !json) return [];
    if (BOOKMARKS_URL.test(url)) return bookmarkedIds(json).map((id) => ({ id, on: true, page: true }));
    if (!BOOKMARK_URL.test(url) || !json.data || typeof json.data !== "object" || json.errors) return [];
    const put = json.data.tweet_bookmark_put === "Done";
    const removed = json.data.tweet_bookmark_delete === "Done";
    if (put === removed) return [];
    return requestPostId(body).map((id) => ({ id, on: put }));
  }

  // The body of an X article the user opened: on X's old page the TweetDetail answer for the article's status
  // page carries article_results.result.content_state, Draft.js blocks (seen on real X 2026-12-10). Only that
  // answer is read, so timelines carry no bodies. Kept as [[kind, text]]: styles, links and media are dropped,
  // a media block stays as a placeholder. Where X's new page sends the body is not known yet.
  const DETAIL_URL = /\/graphql\/[^/]+\/TweetDetail(\?|$)/;
  const MAX_FULL_TEXT = 25000; // X's longest post (X Premium, help.x.com, checked 2026-12-10)
  const MAX_BODY_CHARS = 100000;
  const MAX_BODY_BLOCKS = 3000;
  const BLOCK_KINDS = {
    unstyled: "p",
    "header-one": "h1",
    "header-two": "h2",
    "header-three": "h3",
    "unordered-list-item": "ul",
    "ordered-list-item": "ol",
    blockquote: "q",
    "code-block": "code",
    atomic: "media",
  };

  function articleBlocks(state) {
    if (!state || typeof state !== "object" || !Array.isArray(state.blocks)) return null;
    const out = [];
    let total = 0;
    for (const block of state.blocks) {
      if (out.length >= MAX_BODY_BLOCKS || total >= MAX_BODY_CHARS) break;
      if (!block || typeof block !== "object") continue;
      const kind = Object.prototype.hasOwnProperty.call(BLOCK_KINDS, block.type) ? BLOCK_KINDS[block.type] : "p";
      if (kind === "media") {
        out.push(["media", ""]);
        continue;
      }
      if (typeof block.text !== "string" || !block.text) continue;
      const text = Array.from(block.text).slice(0, MAX_BODY_CHARS - total);
      total += text.length;
      out.push([kind, text.join("")]);
    }
    return out.some(([kind]) => kind !== "media") ? out : null;
  }

  function collectArticleBody(url, root) {
    if (typeof url !== "string" || !DETAIL_URL.test(url) || !root) return [];
    const out = new Map();
    const stack = [root];
    while (stack.length) {
      const v = stack.pop();
      if (!v || typeof v !== "object") continue;
      if (Array.isArray(v)) {
        for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
        continue;
      }
      if (v.__typename === "Tweet" && v.rest_id != null && /^\d{1,20}$/.test(String(v.rest_id)) && !out.has(String(v.rest_id))) {
        const r = v.article && v.article.article_results && v.article.article_results.result;
        const blocks = r && articleBlocks(r.content_state);
        if (blocks) out.set(String(v.rest_id), { id: String(v.rest_id), b: blocks });
      }
      for (const k in v) stack.push(v[k]);
    }
    return [...out.values()];
  }

  // The user's own post or reply, from X's GraphQL mutation: POST .../(CreateTweet|CreateNoteTweet)
  const POST_URL = /\/graphql\/[^/]+\/(CreateTweet|CreateNoteTweet)(\?|$)/;

  function collectCreated(url, json, ok = true, receiveTime = Date.now()) {
    if (typeof url !== "string" || !POST_URL.test(url)) return null;
    if (!ok) return { ok: false };
    if (!json || typeof json !== "object") return { ok: false };

    let res = pickObject(
      json.data?.create_tweet?.tweet_results?.result,
      json.data?.notetweet_create?.tweet_results?.result
    );
    if (res && nonEmptyObject(res.tweet)) res = res.tweet;

    if (!res) {
      return json.errors ? { ok: false } : { shape: "unknown" };
    }

    const text = postText(res);
    if (text === undefined) return { shape: "unknown" };
    const reply = postReply(res);
    const inReplyTo = reply.id;
    const isReply = Boolean(inReplyTo);
    const kind = isReply ? "reply" : "post";
    const to = isReply ? reply.handle : null;
    const rawId = res.rest_id || res.legacy?.id_str;
    const id = rawId != null && rawId !== "" ? String(rawId) : null;
    let at = postTime(res);
    if (!Number.isFinite(at)) at = typeof receiveTime === "number" && Number.isFinite(receiveTime) ? receiveTime : Date.now();
    return { ok: true, id, at, kind, text, to, inReplyTo };
  }

  // X sends notification times as epoch milliseconds in a string, or as an ISO date.
  function parseTime(x) {
    if (x == null || x === "") return 0;
    const n = /^\d+$/.test(String(x)) ? Number(x) : Date.parse(x);
    return Number.isFinite(n) ? n : 0;
  }

  // Walk any JSON value and collect inbound interactions (likes, replies, quotes, mentions):
  // [{ kind, from: { handle, id, name }, key, at }]
  function collectInbound(json, me) {
    if (!json || typeof json !== "object") return [];
    if (!me || (!me.handle && !me.id)) return [];

    const myHandle = me.handle && typeof me.handle === "string" ? me.handle.toLowerCase() : null;
    const myId = me.id != null ? String(me.id) : null;

    function isTargetMe(targetHandle, targetId) {
      if (myId && targetId != null && String(targetId) === myId) return true;
      if (myHandle && targetHandle != null && String(targetHandle).toLowerCase() === myHandle) return true;
      return false;
    }

    function getUser(u) {
      if (!u || typeof u !== "object") return null;
      return nonEmptyObject(u.user_results?.result) || nonEmptyObject(u.id_results?.result) || nonEmptyObject(u.result) || u;
    }

    function getUserHandle(user) {
      if (!user || typeof user !== "object") return null;
      return (user.core && user.core.screen_name) || (user.legacy && user.legacy.screen_name) || user.screen_name || null;
    }

    function getUserId(user) {
      if (!user || typeof user !== "object") return null;
      const id = user.rest_id || user.id_str || user.id;
      return id != null ? String(id) : null;
    }

    function getUserName(user) {
      if (!user || typeof user !== "object") return null;
      return (user.core && user.core.name) || (user.legacy && user.legacy.name) || user.name || null;
    }

    function isUserMe(user) {
      if (!user) return false;
      return isTargetMe(getUserHandle(user), getUserId(user));
    }

    const out = new Map();
    const stack = [json];
    while (stack.length) {
      const v = stack.pop();
      if (!v || typeof v !== "object") continue;
      if (Array.isArray(v)) {
        for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
        continue;
      }

      // 1. Likes from notifications (old notification_icon first when non-empty; icon is new-shape only when a string)
      const notifIcon =
        typeof v.notification_icon === "string" && v.notification_icon
          ? v.notification_icon
          : typeof v.icon === "string"
            ? v.icon
            : undefined;
      if (notifIcon === "heart_icon") {
        const template = v.template;
        if (template && template.__typename === "TimelineNotificationAggregateUserActions") {
          const element = v.clientEventInfo && v.clientEventInfo.element;
          if (!element || element.includes("liked")) {
            const at = parseTime(v.timestamp_ms) || Date.now();
            const fromUsers = Array.isArray(template.from_users) ? template.from_users : [];
            const targetObjects = Array.isArray(template.target_objects) ? template.target_objects : [];

            for (const rawUser of fromUsers) {
              const user = getUser(rawUser);
              if (!user || isUserMe(user)) continue;
              const likerId = getUserId(user);
              const likerHandle = getUserHandle(user);
              const likerName = getUserName(user);
              if (!likerId || !likerHandle) continue;

              for (const rawTarget of targetObjects) {
                const result =
                  nonEmptyObject(rawTarget?.tweet_results?.result) ||
                  nonEmptyObject(rawTarget?.id_results?.result) ||
                  nonEmptyObject(rawTarget?.result) ||
                  rawTarget;
                const tweet = result && typeof result === "object" && nonEmptyObject(result.tweet) ? result.tweet : result;
                if (!tweet || typeof tweet !== "object") continue;
                const postId = tweet.rest_id || tweet.legacy?.id_str || tweet.id_str;
                if (!postId) continue;

                const tweetAuthor = pickObject(tweet.core?.user_results?.result, tweet.author);
                if (tweetAuthor && !isUserMe(tweetAuthor)) continue;

                const key = `L:${likerId}:${postId}`;
                if (!out.has(key)) {
                  out.set(key, {
                    kind: "like",
                    from: {
                      handle: likerHandle,
                      id: likerId,
                      name: likerName,
                    },
                    key,
                    at,
                  });
                }
              }
            }
          }
        }
      }

      // 2. Posts: replies, quotes, mentions (priority reply > quote > mention)
      if (v.__typename === "Tweet" && (v.rest_id || v.id_str)) {
        const postId = String(v.rest_id || v.id_str);
        const author = pickObject(v.core?.user_results?.result, v.author);
        const authorHandle = getUserHandle(author) || v.legacy?.screen_name;
        const authorId = getUserId(author) || v.legacy?.user_id_str;
        const authorName = getUserName(author);

        if (authorHandle && !isUserMe(author) && !isTargetMe(authorHandle, authorId)) {
          const legacy = v.legacy || {};
          const key = `P:${postId}`;

          // Reply
          const reply = postReply(v);
          const isReply = isTargetMe(reply.handle, reply.userId);

          // Quote
          let isQuote = false;
          const quotedResult =
            nonEmptyObject(v.quoted_status_result?.result) ||
            nonEmptyObject(v.quoted_tweet_results?.result);
          if (!isReply && quotedResult) {
            const quoted = pickObject(quotedResult.tweet, quotedResult);
            const quotedAuthor = pickObject(quoted.core?.user_results?.result, quoted.author);
            const quotedHandle = getUserHandle(quotedAuthor) || quoted.legacy?.screen_name;
            const quotedId = getUserId(quotedAuthor) || quoted.legacy?.user_id_str;
            if (isTargetMe(quotedHandle, quotedId)) {
              isQuote = true;
            }
          }

          // Mention
          let isMention = false;
          const legacyMentions = legacy.entities?.user_mentions;
          const useLegacyMentions = Array.isArray(legacyMentions) && legacyMentions.length > 0;
          const mentions = useLegacyMentions ? legacyMentions : v.mention_entities;
          if (!isReply && !isQuote && Array.isArray(mentions) && mentions.length > 0) {
            const legacyRange =
              Array.isArray(legacy.display_text_range) && legacy.display_text_range.length === 2
                ? legacy.display_text_range
                : null;
            const detailsRange =
              Array.isArray(v.details?.display_text_range) && v.details.display_text_range.length === 2
                ? v.details.display_text_range
                : null;
            const range = useLegacyMentions ? legacyRange || detailsRange : detailsRange || legacyRange;
            const textStart = range && typeof range[0] === "number" ? range[0] : 0;

            for (const m of mentions) {
              if (!m || typeof m !== "object") continue;
              if (isTargetMe(m.screen_name, m.id_str || m.id)) {
                if (Array.isArray(m.indices) && typeof m.indices[0] === "number" && m.indices[0] < textStart) {
                  continue; // auto-mention of a reply
                }
                isMention = true;
                break;
              }
            }
          }

          let kind = null;
          if (isReply) kind = "reply";
          else if (isQuote) kind = "quote";
          else if (isMention) kind = "mention";

          if (kind && !out.has(key)) {
            const t = postTime(v);
            const at = Number.isFinite(t) ? t : Date.now();
            out.set(key, {
              kind,
              from: {
                handle: authorHandle,
                id: authorId ? String(authorId) : null,
                name: authorName,
              },
              key,
              at,
            });
          }
        }
      }

      for (const k in v) stack.push(v[k]);
    }
    return [...out.values()];
  }

  const MAX_SCRIPT_LEN = 2 * 1024 * 1024;
  const MAX_LITERAL_LEN = 1 * 1024 * 1024;

  // X embeds first-page GraphQL payloads as JSON strings inside inline scripts.
  // Scan linearly from fromOffset and parse with JSON.parse only (never eval or execute page code).
  function extractPreloaded(source, fromOffset = 0) {
    const startOffset = Number.isInteger(fromOffset) && fromOffset > 0 ? fromOffset : 0;
    if (typeof source !== "string" || !source || source.length > MAX_SCRIPT_LEN || startOffset >= source.length) {
      return { items: [], nextOffset: startOffset };
    }
    if (source.indexOf('\\"__typename\\"', startOffset) === -1 && source.indexOf('\\"search_by_raw_query\\"', startOffset) === -1) {
      return { items: [], nextOffset: startOffset };
    }
    if (startOffset === 0) {
      if (source.indexOf("requestId") === -1) return { items: [], nextOffset: 0 };
      if (!/\brequestId["']?\s*:\s*\d+/.test(source)) return { items: [], nextOffset: 0 };
    }

    const items = [];
    let nextOffset = startOffset;
    const valueRe = /\bvalue["']?\s*:\s*"/g;
    valueRe.lastIndex = startOffset;
    let scanBudget = MAX_SCRIPT_LEN * 2;
    let match;
    while ((match = valueRe.exec(source)) !== null) {
      if (scanBudget <= 0) break;
      const start = match.index + match[0].length - 1;
      const maxEnd = Math.min(source.length, start + MAX_LITERAL_LEN);
      let escaped = false;
      let end = -1;
      let i = start + 1;
      for (; i < maxEnd; i++) {
        if (escaped) {
          escaped = false;
          continue;
        }
        const ch = source.charCodeAt(i);
        if (ch === 92) {
          escaped = true;
        } else if (ch === 34) {
          end = i;
          break;
        }
      }
      scanBudget -= i - start;
      if (end === -1) continue;
      const literal = source.slice(start, end + 1);
      if (literal.length > MAX_LITERAL_LEN) continue;
      if (!literal.startsWith('"{')) continue;
      if (literal.indexOf('\\"__typename\\"') === -1 && literal.indexOf('\\"search_by_raw_query\\"') === -1) continue;
      try {
        const inner = JSON.parse(literal);
        if (typeof inner !== "string") continue;
        const payload = JSON.parse(inner);
        // Only jump past a fully parsed JSON literal so an unterminated literal cannot hide the next one.
        valueRe.lastIndex = end + 1;
        nextOffset = end + 1;
        if (payload && typeof payload === "object" && payload.data && typeof payload.data === "object") {
          items.push({ payload, offset: start });
        }
      } catch (_) {
        // Broken literal or unrelated JS string; ignore and keep scanning.
      }
    }
    return { items, nextOffset };
  }

  function preloadedPayloads(source) {
    return extractPreloaded(source).items.map((item) => item.payload);
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      collectRelations,
      collectViews,
      collectPosts,
      collectFriendship,
      collectLike,
      collectBookmark,
      collectArticleBody,
      collectCreated,
      collectInbound,
      collectMe,
      preloadedPayloads,
    };
    return;
  }

  const API = /\/i\/api\/|\/graphql\//;
  const EVENT = "xh-relations";
  const PRELOAD_SAFETY_MS = 10000;
  const BUFFER_EXPIRE_MS = 30000;

  // The content script loads after the first timeline request, so keep payloads until it
  // says it is ready ("xh-ready"), then replay them. Drop the buffer if ready never arrives.
  let ready = false;
  let bufferExpired = false;
  const buffer = [];
  let bufferTimer =
    typeof setTimeout === "function"
      ? setTimeout(() => {
          bufferTimer = null;
          if (!ready) {
            bufferExpired = true;
            buffer.length = 0;
          }
        }, BUFFER_EXPIRE_MS)
      : null;
  if (bufferTimer && typeof bufferTimer.unref === "function") bufferTimer.unref();

  function send(detail) {
    window.dispatchEvent(new CustomEvent(EVENT, { detail }));
  }

  let currentMe = { handle: null, id: null };

  function updateMeFromViewer(json) {
    try {
      const viewer = extractViewer(json);
      if (viewer) {
        const info = userIdentity(viewer);
        if (info.handle) {
          if (currentMe.handle && currentMe.handle.toLowerCase() !== info.handle.toLowerCase()) {
            currentMe.id = null;
          }
          currentMe.handle = info.handle;
        }
        if (info.id) {
          if (currentMe.id && currentMe.id !== info.id && !info.handle) {
            currentMe.handle = null;
          }
          currentMe.id = info.id;
        }
      }
      return viewer;
    } catch (_) {
      return null;
    }
  }

  function getMe() {
    try {
      const initial = typeof window !== "undefined" ? window.__INITIAL_DATA__ : null;
      if (initial && typeof initial === "object") {
        if (!currentMe.id && initial.viewerId != null && /^\d{1,20}$/.test(String(initial.viewerId))) {
          currentMe.id = String(initial.viewerId);
        }
        if (
          !currentMe.handle &&
          typeof initial.viewerScreenName === "string" &&
          /^[A-Za-z0-9_]{1,15}$/.test(initial.viewerScreenName)
        ) {
          currentMe.handle = initial.viewerScreenName;
        }
      }
      if (!currentMe.handle && typeof document !== "undefined" && typeof document.querySelector === "function") {
        const a =
          document.querySelector('a[data-testid="AppTabBar_Profile_Link"]') ||
          document.querySelector('nav a[aria-label="Profile"], nav a[aria-label="个人资料"], nav a[aria-label="個人資料"]');
        const m = a && (a.getAttribute("href") || "").match(/^\/([A-Za-z0-9_]{1,15})$/);
        if (m) currentMe.handle = m[1];
      }
    } catch (_) {}
    return currentMe.handle || currentMe.id ? currentMe : null;
  }

  window.addEventListener("xh-ready", (e) => {
    ready = true;
    if (bufferTimer && typeof clearTimeout === "function") {
      clearTimeout(bufferTimer);
      bufferTimer = null;
    }
    let detail = e && e.detail;
    if (typeof detail === "string") {
      try {
        detail = JSON.parse(detail);
      } catch (_) {
        detail = null;
      }
    }
    if (detail && typeof detail === "object") {
      if (detail.handle && !currentMe.handle) currentMe.handle = detail.handle;
      const sameHandle =
        !currentMe.handle ||
        (detail.handle && detail.handle.toLowerCase() === currentMe.handle.toLowerCase());
      if (detail.id && !currentMe.id && sameHandle) currentMe.id = String(detail.id);
    }
    buffer.splice(0).forEach(send);
  });

  function dispatch(payload) {
    const detail = JSON.stringify(payload);
    if (ready) send(detail);
    else if (!bufferExpired && buffer.length < 50) buffer.push(detail);
  }

  function emitSeen() {
    try {
      dispatch({ u: [], v: [], f: [], c: [{ seen: true }], n: [], at: Date.now() });
    } catch (_) {}
  }

  function emit(json, url, ok = true, body = null) {
    try {
      if (json) updateMeFromViewer(json);
      const me = getMe();
      const mePayload = ok && json ? collectMe(json, me) : null;
      const u = ok ? collectRelations(json, me) : [];
      const v = ok ? collectPosts(json, me) : [];
      const f = ok ? collectFriendship(url, json) : [];
      const l = ok ? collectLike(url, body, json) : [];
      const b = ok ? collectBookmark(url, body, json) : [];
      const ab = ok ? collectArticleBody(url, json) : [];
      const created = collectCreated(url, json, ok);
      const c = created ? [created] : [];
      const n = ok && me ? collectInbound(json, me) : [];
      if (!u.length && !v.length && !f.length && !l.length && !b.length && !ab.length && !c.length && !n.length && !mePayload) return;
      // Strings cross the MAIN/isolated world boundary reliably; objects may not.
      const payload = { u, v, f, l, b, c, n, at: Date.now() };
      if (ab.length) payload.ab = ab;
      if (mePayload) payload.me = mePayload;
      dispatch(payload);
    } catch (_) {
      // Never let Xhandy break X.
    }
  }

  // Streamed inline-script preload reader: tracks per-script offset after the last parsed literal
  // so scripts split across chunks scan only the new suffix and never JSON.parse a literal twice.
  if (typeof document !== "undefined") {
    const scannedLength = new WeakMap();
    const scannedOffset = new WeakMap();

    function readPreloaded(script) {
      try {
        if (!script || script.nodeName !== "SCRIPT") return;
        if (typeof script.hasAttribute === "function" && script.hasAttribute("src")) return;
        const source = script.textContent;
        if (typeof source !== "string" || !source) return;
        const prevLen = scannedLength.get(script) || 0;
        if (prevLen === source.length) return;
        scannedLength.set(script, source.length);
        if (source.length > MAX_SCRIPT_LEN) return;
        const prevOffset = source.length < prevLen ? 0 : (scannedOffset.get(script) || 0);
        if (source.length < prevLen) scannedOffset.set(script, 0);
        const { items, nextOffset } = extractPreloaded(source, prevOffset);
        if (nextOffset !== prevOffset) scannedOffset.set(script, nextOffset);
        for (const { payload } of items) emit(payload, "");
      } catch (_) {}
    }

    function sweepPreloaded() {
      if (document.scripts) {
        for (let i = 0; i < document.scripts.length; i++) readPreloaded(document.scripts[i]);
      }
    }

    let preloadObserver = null;
    let preloadStopTimer = null;
    function stopPreload() {
      if (preloadStopTimer && typeof clearTimeout === "function") {
        clearTimeout(preloadStopTimer);
        preloadStopTimer = null;
      }
      sweepPreloaded();
      if (preloadObserver) {
        preloadObserver.disconnect();
        preloadObserver = null;
      }
    }

    function onDomReady() {
      sweepPreloaded();
      if (!preloadStopTimer && typeof setTimeout === "function") {
        preloadStopTimer = setTimeout(stopPreload, PRELOAD_SAFETY_MS);
        if (preloadStopTimer && typeof preloadStopTimer.unref === "function") preloadStopTimer.unref();
      }
    }

    if (typeof MutationObserver === "function") {
      try {
        preloadObserver = new MutationObserver((records) => {
          for (const record of records) {
            const target = record.target;
            if (record.type === "characterData") {
              if (target?.parentNode?.nodeName === "SCRIPT") readPreloaded(target.parentNode);
              continue;
            }
            if (target?.nodeName === "SCRIPT") {
              readPreloaded(target);
            } else if (target?.parentNode?.nodeName === "SCRIPT") {
              readPreloaded(target.parentNode);
            }
            if (record.addedNodes) {
              // A SCRIPT inside a newly added container is not read here; the DOMContentLoaded sweep of document.scripts covers it.
              for (let i = 0; i < record.addedNodes.length; i++) {
                const node = record.addedNodes[i];
                if (node && node.nodeName === "SCRIPT") readPreloaded(node);
              }
            }
          }
        });
        preloadObserver.observe(document, { childList: true, subtree: true, characterData: true });
      } catch (_) {
        preloadObserver = null;
      }
    }

    sweepPreloaded();
    if (document.readyState === "loading" && typeof document.addEventListener === "function") {
      document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
    } else if (preloadObserver) {
      onDomReady();
    }
  }

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const p = origFetch.apply(this, arguments);
    try {
      const url = typeof input === "string" ? input : input?.url ?? input?.href;
      if (url && (API.test(url) || FRIENDSHIP.test(url))) {
        const isPost = POST_URL.test(url);
        if (isPost) emitSeen();
        // A like's or bookmark's request body names the post (read only, for LIKE_URL and BOOKMARK_URL; a Request
        // object's body is not read).
        const body = (LIKE_URL.test(url) || BOOKMARK_URL.test(url)) && init && typeof init.body === "string" ? init.body : null;
        // Every step is caught: a failure here must never surface as an error, on X or in chrome://extensions.
        p.then((res) => {
          const ct = res.headers.get("content-type") || "";
          if (res.ok && ct.includes("json")) {
            return res
              .clone()
              .json()
              .then((json) => emit(json, url, true, body))
              .catch(() => {
                if (isPost) emit(null, url, false);
              });
          }
          if (isPost) {
            if (ct.includes("json")) {
              return res
                .clone()
                .json()
                .then((json) => emit(json, url, false))
                .catch(() => emit(null, url, false));
            }
            emit(null, url, false);
          }
        }).catch(() => {
          if (isPost) emit(null, url, false);
        });
      }
    } catch (_) {}
    return p;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const likeXhrs = new WeakMap(); // XHR of a like or bookmark -> the body X sends with it (null until sent)
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      const href = url && String(url);
      if (href && (API.test(href) || FRIENDSHIP.test(href))) {
        const isPost = POST_URL.test(href);
        if (isPost) emitSeen();
        if (LIKE_URL.test(href) || BOOKMARK_URL.test(href)) likeXhrs.set(this, null);
        this.addEventListener("load", function () {
          try {
            const ok = this.status >= 200 && this.status < 300;
            if (!ok && !isPost) return;
            let json = null;
            try {
              if (this.responseType === "json") json = this.response;
              else if (this.responseType === "" || this.responseType === "text") json = JSON.parse(this.responseText);
            } catch (_) {}
            emit(json, href, ok, likeXhrs.get(this) || null);
          } catch (_) {}
        });
        if (isPost) {
          this.addEventListener("error", function () {
            try { emit(null, href, false); } catch (_) {}
          });
          this.addEventListener("abort", function () {
            try { emit(null, href, false); } catch (_) {}
          });
        }
      }
    } catch (_) {}
    return origOpen.apply(this, arguments);
  };

  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (body) {
    try {
      if (likeXhrs.has(this)) likeXhrs.set(this, typeof body === "string" ? body : null);
    } catch (_) {}
    return origSend.apply(this, arguments);
  };
})();
