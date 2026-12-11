# Xhandy

Browser helpers for people who engage on X by hand.

> Xhandy is an independent project. It is not affiliated with, endorsed by or sponsored by X Corp.

**You choose what to write and send.** Xhandy never clicks, sends, likes, follows or schedules anything.
Optional AI drafts insert text only after you select a candidate; you review and send it yourself.
AI is off by default. Local data stays in your browser except optional account requests to xhandy.app and the text you choose to send to your AI provider or Xhandy Cloud.

## Features

- **Optional Xhandy account and cloud AI**: sign in under Options → Account (free, 30 cloud AI uses/month, no API key), choose Xhandy Cloud under Options → AI, and see your email, tier, monthly usage and remaining uses (with a reset date when quota is used up, plus sign-out and upgrade links). Signing in alone does not turn AI on; nothing of AI shows on X until you turn it on in Options → AI.
- **Optional AI assistance** (`Alt+G` in a reply composer): off by default, and nothing of it shows on X until you turn it on in Options → AI. In Options → AI, choose between **Xhandy Cloud** (30 free requests/month, no API key, with sign-in right there) and **Your own provider** (OpenRouter, Gemini, OpenAI, Anthropic, DeepSeek, Ollama or any OpenAI-compatible endpoint). A small **AI draft** button appears in reply boxes only (reply dialogs and a post page's inline reply box, not new-post or quote composers), sitting in the toolbar next to Reply (or, while the box is collapsed, on its own line under the editor at the same spot, never beside the editor). It opens a panel where you choose tone and output language, get three drafts, regenerate, or polish, shorten, translate and make your text conversational. To keep the reply box untouched, turn off "Show the AI button in reply boxes" in Options → AI; `Alt+G` still works. Only selecting a candidate changes the editor; sending stays manual. Where X's editor can't take the text directly (an empty reply box, or a rewrite across several lines), the picked draft is copied instead: the panel marks it and says "Copied" right under it, the caret is already in the reply box, and you press Ctrl+V (⌘V on a Mac) to paste it. If the browser refuses both ways of copying, the draft is shown selected for you to copy with Ctrl+C. With output language "same as the post", the reply is asked for in the post's language (from X's language mark), never the language of your style examples. Optional examples use up to five matched high-view replies from the last 30 days. Configure and apply in Options → AI (off by default).
- **How drafts sound** (Options → AI): tell the AI who you are (**About me**, up to 600 characters; pre-filled from your own X bio once you open x.com, editable to make it your own, with **Use my X bio** to switch back), what to **Avoid** (one item per line; starts from a built-in list of generic praise and agreement openers, AI-sounding words, em dashes, hashtags, more than one emoji and ending every reply with a question, which you can edit or clear, and **Restore defaults** brings back) and any **Extra instructions** (up to 500 characters). They are saved as you type and go with every draft and rewrite, to your own provider or Xhandy Cloud. Xhandy's fixed rules always come first: three drafts, the length limit, no invented facts or experiences, never claiming you did something, never claiming to be AI, the requested language. On your own profile, with AI on (your own key or Xhandy Cloud), a **Draft About me** button under your bio reads your bio and your posts already on the page, asks the AI for one brief and shows it for you to edit; nothing is saved until you press Save. On Xhandy Cloud, it counts as one cloud AI use. When a model returns drafts Xhandy can't read, it asks once more before showing an error.

- **Review** (`Alt+R`, or the button in the toolbar popup): review the performance of your replies and track your follower growth. Shows 7-day reply count and median views, follower change over the last 7 and 30 days, a 30-day chart of replies bars and follower polyline (split at missing days), breakdown of what gets seen across reply delay, author size and post heat (groups with clear differences marked Best), top 10 most-viewed replies from the last 30 days, and a link to your Replies tab to refresh numbers. Data is kept in this browser only and can be turned off in Options.
- **Feature switches and autosave**: every feature (heat chip, heat colouring, interaction chips, interaction tint, reply signals, replied mark, relationship chip, key accounts, top posts, notes, duplicate-reply warning, follow/unfollow reminders, and stats bar) has an on/off switch in its own section in Options. All changes save automatically as you make them (no Save button needed). All these helpers are on by default; AI is off by default.
- **Notes** (`Alt+N`, or the button on profiles): keep private notes, tags and relationship stages for any account. Choose from four status presets (To reach out, In touch, Regular, Working together), up to 5 tags, and up to 500 characters of text. Posts by that account show a status chip or `#tag` next to the author's name (hover to preview the note). Manage, search and filter all notes in Options. Data is stored strictly in your browser and never leaves.
- **Top posts** (`Alt+B`, or the button on profiles): opens X's own search for an account's best-received original posts (`from:<handle> min_faves:<N> -filter:replies`), with the threshold N chosen from their follower count; the browser's Back button returns to the profile. Helps you find winning topics and opening lines without typing search queries by hand. Turn it off in Options.
- **Language**: English or Chinese, chosen at the top of Options (default: follow the browser language). It applies to the settings page, the toolbar popup and every hint on x.com, without reloading X.
- **Key accounts** (`Alt+K`, or the button in the toolbar popup): star accounts you care about directly from post badges (`☆` to star, `★` when starred) or with `Alt+S` on the post selected with `j`/`k`. Their posts get a blue edge, and the filled `★` is the only marker; click it again to unstar. A dedicated panel (`Alt+K`) lists your key accounts sorted by silence (accounts with no recent interaction in either direction first) and marks quiet accounts (default 14 days without interaction in either direction, threshold customizable in Options). You can also manage key accounts in Options with search, added dates, last interaction dates, one-click removal, and bulk paste-to-add.
- **Post badges**: how many times you have interacted with the author and when (`1× · 2d ago`), and a highlight for accounts you choose.
  Once the author has interacted with you too, the chip shows both sides: `you 3 · them 5 · today` (likes,
  replies, quotes and mentions they gave you, from your notifications and the posts X shows you; each counted
  once). Turn the second half off in Options. The badge sits next to the author's name and moves
  above the post text when it does not fit. When a list shows a post again (going back, scrolling back),
  the badge keeps the place it had, so the list doesn't jump; chips added since then may be cut off.
- **Interaction tint**: posts by people you interact with in both directions get a light violet background, deeper with more two-way interactions (the smaller side counts), fading by half every 30 days without interaction, shown without hovering. Counts come from what X showed in this browser. Settings and switch in Options.
- **Post heat**: views per hour since posting (`15K/h`, `🔥 950K/h`).
  Turns orange from 1,000/h and red with 🔥 from 10,000/h, so you can see at a glance which posts are worth joining.
  Old posts (older than 48 h) are greyed out with an "old post" mark (`694/h · old post`). A recent post with no view
  data shows no heat chip. The view count is the one X already sent with the post; posts under 30 minutes old count as
  30 minutes so a few early views don't look like a spike. Thresholds are in Options.
- **Reply signals**: `💬 23 · 12×` shows how many replies a post already has and, when the author is at least twice
  your size, how many times bigger, so you can pick posts
  where a reply gets seen. `✓ replied` marks posts you already replied to, also from another device once X has shown
  your reply in this browser. Both come from data X already sent and each can be turned off in Options.
  Your own posts only show heat and the reply count: no relationship or interaction chip.
- **Follow relationship**: each post shows whether you and the author follow each other
  (`⇄ mutual`, `→ you follow`, `← follows you`). When neither follows the other, no chip is shown. It is read from
  the data X already sends to your browser while you scroll; Xhandy makes no extra requests. Display only: it never
  follows or unfollows anyone.
- **Not following you back** (`Alt+U`, or the button in the toolbar popup): a panel on the right listing
  accounts you follow that don't follow you, with search. Built from the same data; for the full list, open your
  own Following page and scroll to the bottom once. Read-only on purpose: each row only links to the profile,
  there is no unfollow button and no bulk action. Unfollows you make by hand on X are counted, with reminders
  above a soft daily limit (default 20) or when you unfollow too quickly within a window (default over 10 in 60 minutes). If none of the accounts you follow shows as following you back,
  the panel warns that X may have changed its data instead of showing a misleading list.
  Each row shows the account's follower and following counts when X provided them (e.g. `12K followers · 310 following`), so you can gauge account size and activity at a glance without opening each profile; counts X never sent stay absent. The panel stays open across page loads in the same tab (after opening a profile, reloading, or using Back) with your search text and scroll position preserved.
  Mutuals who stop following you back are listed on top under "Recently unfollowed you", newest first, with when
  Xhandy noticed and when you were last seen as mutuals. It notices from the same data as you browse (no extra
  requests), so it only catches accounts X shows you again. Unfollows you make yourself never show up there.
  `×` moves an account down into the normal list.
- **Saved posts** (`Alt+M`, or the row in the toolbar popup): every post you bookmark on X goes into a private,
  searchable library in this browser, with its author, text and the counts last seen. The list shows the first
  600 characters; a longer post is kept whole (up to X's 25,000). An X article keeps its title, summary and cover
  image address, shown with an "Article" label, and its text once you open it on X (only X's older page sends it
  so far). Whole texts and article texts share 2 million characters; when full, the oldest saves keep only their
  preview (Options → Data shows how much is used). It is filled from X's answer to your own bookmark (removing the bookmark on X removes it here) and, when you open
  your bookmarks page, from the posts X loads there as you scroll, so bookmarks made before Xhandy come in too.
  Xhandy never bookmarks, scrolls or loads anything itself. Keeps your latest 3,000 saves. Options → features
  can turn it off; Options → Data → "Clear saved posts" empties it (your bookmarks on X stay).
- **Hot posts** (`Alt+T`, or the row in the toolbar popup): fast-growing posts you scrolled past, kept for 7 days
  after you last saw them so you can come back to them, fastest first. A post counts when it was drawn on the
  page with at least the warm heat level (Options → Post marks, 1,000 views per hour by default), is not older than
  the old-post limit, and is not a reply, your own post or an ad. Two tabs: "Seen by me" (all) and "From people
  I follow" (authors X has shown you that you follow). Built only from data X already sent for the heat badge:
  Xhandy never scrolls, opens pages or asks X for anything to find them. Keeps up to 300, the slowest dropped
  first. Options → features can turn it off; Options → Data → "Clear hot posts" empties it.
- **Follow assistant** (`Shift+F` on a post selected with `j`/`k`): finds the author's own Follow button
  (already on the page, e.g. in a hover card you opened by pointing at the author, or else on the author's
  profile) and focuses it. You press `Enter` to follow or `Esc` to cancel (`Alt+←` returns from the profile);
  Xhandy never clicks it and never fakes mouse events.
  Counts follows per day and reminds you above a soft daily limit (default 20) or when you follow too quickly
  within a window (default over 10 in 60 minutes), because following fast is
  what gets accounts limited. Follows and unfollows are counted when X confirms them, so every way of
  following counts (Follow buttons, a post's ⋯ menu, ...) and failed ones don't.
- **Duplicate-reply warning**: while you type, warns if the reply is very similar to one you sent recently,
  or if you are about to send the same short reply ("great!", "加油") for the third time.
  Repetitive replies are what spam filters look for.
- **Daily stats**: a rounded pill in the bottom-right corner with today's likes, replies, posts, follows and time on X, plus an optional daily reply goal. It sits where it won't cover the reply box, and you can drag it anywhere in the window (clamped inside on resize; position saved locally and can be reset in Options). `Alt+H` hides it, and it fades while you scroll. Time on X counts only while you scroll, type or click (a tab left open doesn't count); Options → General → "Count time on X" turns it off. Once you've replied at least once and spent 5 minutes, the popup adds one line such as "1 reply every 6 min on X today".
- **Toolbar popup**: today's five numbers, a 7-day replies bar chart with weekly total and daily average, quick-access rows for Review (`Alt+R`), Key accounts (with quiet count and `Alt+K`), Saved posts (with count and `Alt+M`), Hot posts (with count and `Alt+T`) and Not following back (with count and `Alt+U`), an Options button, a bottom privacy line that links to sign in to xhandy.app (or shows that you are signed in), checked locally with no network request, and a link to the author's X account for questions and ideas. After you have used Xhandy on X on three different days, the popup shows one line asking for a Chrome Web Store rating, with a link to the store's review page; opening the link or closing the line hides it for good, and nothing is sent. If X changes its page so that Xhandy can no longer find the posts on it, the popup says so and offers a report to copy and send yourself: only the page's structure (element names and X's layout marks), no text, names or links, and nothing is sent by Xhandy.
- **Looks at home on X**: post badges use X's own colours and follow its Default, Dim and Lights out themes.
  Xhandy's own surfaces (stats bar, panels, toasts, popup, settings) share one neutral look matching X, stroke SVG icons, and proportional numbers with tabular figures. Toasts ignore the mouse
  (`pointer-events: none`), so they never block a click on X; the stats bar takes the mouse only so you can drag it.

X's own shortcuts already cover navigation and actions (`j`/`k`, `l` like, `r` reply, `t` repost, `?` for the list),
and Xhandy adds `Alt+S` (star/unstar selected post's author), `Alt+B` (top posts search), `Alt+N` (edit note), `Alt+K` (key accounts panel), `Alt+M` (saved posts panel), `Alt+T` (hot posts panel), `Alt+U` (not following you back panel), `Alt+R` (review panel), `Shift+F` (follow assistant), and `Alt+H` (toggle stats bar).

## Install

Install Xhandy from the [Chrome Web Store](https://chromewebstore.google.com/detail/xhandy/ddchjfknionekeplnehokjbngoeccaan). It works in Chrome, Edge and Brave, and updates by itself.

**Moving from the unpacked version:** the store version has a different extension ID, so it can't see the old
version's data. In the old version's Options, export your data; install from the store; import the file in the
new version's Options; then remove the old one in `chrome://extensions`, or both will badge and count every post.

### Install unpacked (optional)

1. Download `xhandy-<version>.zip` from the [latest release](https://github.com/jackxlabs/xhandy/releases/latest) and unzip it.
   Put the `xhandy` folder somewhere it can stay: Chrome loads it from there every time.
2. Open `chrome://extensions` (Chrome, Chromium, Edge, Brave), turn on **Developer mode**.
3. Click **Load unpacked** and choose the `xhandy` folder (the one with `manifest.json` in it).
4. Open x.com. Settings are under the extension's **Options**.

To update, unzip the new release over the same folder and click reload on Xhandy in `chrome://extensions`.
Keep the folder where it is: the extension ID, and with it your data, is tied to the folder's path.

## Privacy

- Permissions: `storage` and `unlimitedStorage` (so a long follow list never hits Chrome's 10 MB cap).
  Scripts run on `x.com` and `twitter.com` only.
- Stored in this browser only: your settings (including the stats bar position and whether you closed the popup's rating line), daily counts (likes, replies, posts, follows, unfollows, time on X, and a daily follower count snapshot when X sends it), per-author like/reply counts, follow relationships
  (with when an account was last seen as a mutual, when it stopped following you back, when you dismissed that, and follower/following counts when X sends them),
  timestamps of up to 100 recent follows and 100 recent unfollows (dropped after 24 hours, used for pace reminders),
  the text of your last 300 replies and posts (used for the duplicate-reply warning), the ids of up to 5,000
  posts you replied to (for the `✓ replied` mark), your own handle, follower count and X bio (read from X's responses and your own profile page, only your signed-in account, used to pre-fill About me), how often each account
  liked, replied to, quoted or mentioned you, up to 20,000 ids of those interactions so each is counted once,
  up to 1,000 key accounts you starred, with the time each was added, up to 5,000 private notes you wrote about accounts (status, tags, text, and when each was created and last edited), and up to 2,000 records of your own posts and replies (post id, reply or post kind, created time, account replied to, the first 80 characters of your text, latest views/likes/reply count and when received, and reply context such as parent creation time, parent author followers, your followers, and parent views per hour; oldest by creation time dropped first, used for the Review view), and up to 3,000 saved posts: posts you bookmarked on X or that X loaded on your bookmarks page (post id, author handle and display name, the first 600 characters of the text, when it was posted, views/likes/replies as last seen, and when it was saved; oldest saves dropped first; for an X article also its id, title, summary and cover image address), and for those saved posts, in a separate place, the whole text of posts longer than 600 characters (up to 25,000) and the text of saved X articles you opened on X (paragraphs, headings, list items, quotes and code, without styles, links or images), 2 million characters in all, the oldest saves losing theirs first, and up to 300 hot posts: fast-growing posts you scrolled past (post id, author handle and display name, the first 600 characters of the text, when it was posted, views/likes/replies and views per hour when last seen, and when you last saw it; dropped 7 days after you last saw them, the slowest first when full).
- In tab session storage (`sessionStorage`): panel open state (view, hot posts tab, search text, scroll position) across reloads within the same tab, cleared when the panel or tab is closed.
- `src/page-hook.js` runs in the page so it can read X's own API responses (follow relationships,
  view counts, and X's answers to your own follows, unfollows, likes, bookmarks, posts and replies; for a like or bookmark,
  also which post X's own request named; the posts X loads for your bookmarks page; the text of an X article X sends when you open it). It clones responses and never changes or sends anything. On X's newer pages it also reads
  the same kind of data from the first page's inline scripts (as text, with `JSON.parse`; it never runs them) and the
  signed-in account's id and handle X puts on the page. A reply or post is recorded only after X confirms it was created.
- No network requests by default, no analytics, no remote code. AI is optional: after enabling it and granting the selected provider origin, the background worker sends original post text and author, your composer text, and (if enabled) up to five style-example replies directly from your browser to your selected provider, without passing through Xhandy when using your own key. The provider processes that text under its own policy.
- AI preferences are stored in settings, including About me (pre-filled from your own X bio until you edit it), Avoid and Extra instructions, which are sent with each AI request you start only when AI is on (to your own provider or Xhandy Cloud) and with nothing else. Draft About me sends your bio and up to 20 of your own posts already shown on the page (4,000 characters in all), only when you press it. The API key is stored locally under a separate `xh:aiKey`, bound to the API base URL, excluded from exports and untouched by imports. Import leaves AI disabled; clearing all data also deletes the key. With your own provider, connection testing sends only a tiny synthetic prompt. Custom endpoints require HTTPS, except local loopback HTTP (Ollama).
- Optional Xhandy account and cloud AI: signing in requests optional access to `https://xhandy.app/*`. Account details and usage are fetched when you open or refresh Options → Account. Login alone does not enable AI. After you select Xhandy Cloud, turn AI on and request a draft or rewrite, the worker sends the original post and author, your composer text, selected language and tone, optional style examples, and (when set) your About me, Avoid and Extra instructions to xhandy.app. Draft About me on Xhandy Cloud sends only your bio and your own posts shown on the page. xhandy.app does not retain these texts, candidates or the About me brief, and records each request's token use, cost, model and outcome to apply plan limits; requests go through xhandy.app to OpenRouter, handled under OpenRouter's own privacy policy, and are passed only to hosting companies it lists as not collecting the data (currently DeepSeek V4.1 Flash, run by one of those hosts, or Qwen3 235B if unavailable). The local `xh:account` session token, expiry and ID are excluded from exports, preserved on import and deleted on reset. Sign-out revokes the session when its ID is available; otherwise a warning links to the website Account page for manual revocation. Cloud connection tests only query usage.
- Export, import or delete everything from the Options page.

The full privacy policy is in [PRIVACY.md](PRIVACY.md).

## Feedback

Ideas, bugs, things that feel off: message me on X at [@JackHuang47](https://x.com/JackHuang47), no GitHub account needed.
A screenshot and the page you were on help most, since X changes its pages often.
If you use GitHub, [issues](https://github.com/jackxlabs/xhandy/issues) work too.

## Credits

Support for X's newer page format (posts without time marks, the new reply box, data in the first page) builds on a fix
by [@ffcclabs](https://github.com/ffcclabs), who also sent the first real samples of those pages. Counting only active time on X came from his time tracker. Thank you.

（中文：X 新版页面的适配，基于 [@ffcclabs](https://github.com/ffcclabs) 的修复和他提供的第一批真实页面样本；在线时长只算有操作的时间，来自他做的计时功能。谢谢他。）

## Roadmap

- Never: auto-follow, auto-reply, auto-like, bulk actions, or posting anything you haven't read and confirmed.

## Development

```sh
npm install
npm test                                   # unit tests
CHROMIUM=/usr/bin/chromium npm run e2e     # loads the extension against a fake timeline, never touches real X
```

X changes its markup often. Selectors live at the top of `src/content.js` (`SEL`), based on `data-testid` attributes.

## 中文说明

Xhandy 是给“手动玩 X”的人用的浏览器插件：标出帖子每小时浏览量（每小时 1000 以上标橙，1 万以上标红 🔥，一眼看出哪条正火、值得跟进；旧帖标灰）、你和作者是否互关、互动过几次，双方来回互动的作者帖子带淡紫色底色（来回互动越多底色越深，以较少一方为准，无互动每 30 天淡化一半，无需悬停直接显示，互动数来自本浏览器内 X 显示过的数据；可在设置中调节或关闭），在帖子上点击 ☆ 或按 Alt+S 将作者设为重点账号（帖子显示蓝色边线，星星变成实心 ★，再点一次取消），按 Alt+K 打开重点账号面板（按最久未互动排序并标出沉寂账号），在别人主页点击「备注」或按 Alt+N 打开账号备注编辑器（设置待破冰、已破冰、常互动、合作中 4 种状态，添加标签和 500 字私密备忘，并在帖子上显示状态或标签角标），选中帖子按 Shift+F 选中作者的「关注」按钮（页面上有就直接选中，比如你自己把鼠标移到作者头像上弹出的资料卡；没有就跳到作者主页再选中。你按 Enter 才会关注，插件不模拟鼠标），按 Alt+U 在右侧列出「我关注了、但没回关我」的账号（只读，没有取关按钮，X 有提供时显示对方的粉丝数与关注数，在同标签页内跳转主页、刷新或后退保持展开并记住滚动位置，取关要自己去对方主页点，超过每日软上限或短时间内取关过快会提醒；原来互关、后来取关你的人排在最上面「最近取关了你」一栏），打字时提醒“这条回复和你刚发过的很像”，关注太快或超过每日上限时提醒防限流，右下角统计条记录今天的点赞、回复、发帖、关注、取关数和在线时长（可自由拖拽，位置随窗口调整自适应，设置页可重置；关注和取关以 X 确认成功为准，从关注按钮、帖子「⋯」菜单等任何入口操作都算），在别人主页点击「高赞帖」或按 Alt+B 一键搜索该博主的高赞原创推文（在当前页打开，按浏览器的后退回到主页）。每个功能都可以在设置页对应的分区里开启或关闭（普通功能默认开启、AI 默认关闭），普通设置改动自动保存。

数据都来自 X 本来就发给你浏览器的内容：X 的接口返回，以及新版页面里直接写在首屏的同类数据（Xhandy 只把它当文字读，不运行它），以及当前登录账号的编号、用户名（用来分辨哪些是你自己的帖子和回复）和你自己的 X 简介（仅限当前登录账号，从 X 的接口返回和你自己的主页读取并存在本地，用于预填「关于我」）。不额外向 X 发请求。

它不点击、不发送、不点赞、不关注，也不做批量动作。**只有你点选 AI 候选后才会填入文字，发送始终由你自己按。** AI 默认关闭；开启并授权后，原帖及作者、框内文字、可选的好回复样例和「草稿的口吻」里的设置（包括由 X 简介预填或你自己修改的「关于我」、「避免」和其他要求）才会在你发起 AI 请求时发给你选择的服务商（自带密钥时从浏览器直连，不经过 Xhandy；选用「Xhandy 云端」时经由 xhandy.app 发往 OpenRouter）。「生成关于我」只在你点按钮时发送你的简介和本页已显示的你的最多 20 条帖子（合计不超过 4000 字）。密钥和账号登录令牌只存在本机，不进导出，导入不覆盖且关闭 AI，清空数据会一并删除。

已配置过 AI 的用户关闭 AI 后，回复框工具栏会隐藏，升级后也保持隐藏。自定义服务商尚未填完时，仍可取消开启 AI 并点「应用」隐藏工具栏。

Xhandy 是独立项目，与 X Corp. 没有任何关联，也未获其认可或赞助。

### 安装

到 [Chrome 应用商店](https://chromewebstore.google.com/detail/xhandy/ddchjfknionekeplnehokjbngoeccaan)安装，Chrome、Edge、Brave 都能用，之后会自动更新。

**原来用解压版的：** 商店版的扩展 ID 不一样，读不到原来的数据。先在旧版的设置页导出数据，再从商店安装，在新版的设置页导入，最后到 `chrome://extensions` 删掉旧版。不删的话两个会同时运行，每条帖子都会重复标记、重复计数。

#### 解压安装（可选）

1. 到 [Releases 页面](https://github.com/jackxlabs/xhandy/releases/latest)下载最新的 `xhandy-版本号.zip` 并解压，得到一个 `xhandy` 文件夹。把它放在一个以后不会动的位置，浏览器每次都从这里加载。
2. 在 Chrome、Edge 或 Brave 的地址栏打开 `chrome://extensions`，打开右上角的**开发者模式**。
3. 点**加载已解压的扩展程序**，选择 `xhandy` 文件夹（里面有 `manifest.json` 的那一层）。
4. 打开 x.com 刷新一下，右下角出现一条统计条就说明装好了。建议把 Xhandy 固定到工具栏，方便打开弹窗。

更新：下载新版本的 zip，解压覆盖原来的文件夹，再到 `chrome://extensions` 点 Xhandy 的「重新加载」。**不要换文件夹位置**：扩展 ID 跟着文件夹路径走，换了位置，原来的数据就读不到了。要换的话先在设置页导出数据，换完再导入。

### 怎么用

装好后不用做任何设置，正常刷 X 就行：

![热帖标记：发布 2 小时、每小时 64 万浏览，标红并带 🔥](docs/heat-zh.png)

- **帖子标记**：每条帖子作者名旁边会多几个小标签：
  - 每小时浏览量，例如 `1.5万/时` 或 `🔥 1.5万/时`。每小时 1000 以上变橙，1 万以上变红并带 🔥；超过 48 小时的帖子会变灰并标「旧帖」，没有浏览数据的近期帖子不显示热度标签。
  - 你和作者的关注关系：`⇄ 互关`、`→ 我关注` 或 `← 关注我`。双方均未关注时不显示标签。
  - 你和这个作者互动过几次、最近一次是什么时候，例如 `3次 · 今天`。对方也和你互动过的话，会显示双方的次数，例如 `我3 · 他5 · 今天`：对方给你的点赞、回复、引用和提及，来自你的通知页和 X 显示过的帖子，每条只算一次。设置里可以关掉对方那一半。
  - **互动底色**：只要你和作者有来回双向互动，帖子就会带上一层淡紫色底色，无需悬停直接显示。双向互动次数越多底色越深（以较少一方的次数为准），若无新互动每 30 天减半淡化。互动数均来自 X 在本浏览器中显示过的内容。可在设置中调整最深门槛、减半天数或关闭。
  - 帖子已有多少回复、作者是你的几倍，例如 `💬 23 · 12×`（作者比你大 2 倍以上才显示倍数），方便挑回复了能被看到的帖子。
  - 你已经回复过的帖子标 `✓ 已回复`，在别的设备上回复的，只要 X 在这个浏览器里显示过你的回复，也会标出来。
  - 标签跟在作者名字后面，放不下时自动换到正文上方。同一个列表里再次显示同一条帖子时（比如返回、滚回来），标签位置保持不变，免得列表跳动；这之后新加的标签放不下时会被截掉一部分。

  这些标签都用 X 本来就发给浏览器的数据，可以在设置里分别关掉。自己的帖子只显示热度和回复数，不显示关注关系和互动次数。

  浏览器语言是中文时界面显示中文，否则显示英文。

![帖子上的关注关系和互动次数，右侧是「没回关我」列表，右下角是今日统计（其他用户的信息已打码）](docs/relations-zh.png)

- **可选账号与云端 AI**：在设置 → 账号登录 xhandy.app（免费，每月 30 次云端 AI，不用密钥），在设置 → AI 选择「Xhandy 云端」并开启 AI。账号页显示邮箱、档位和本月用量，可刷新、退出或升级；候选区显示剩余次数，额度用完提示重置日期。登录本身不会开启 AI，AI 关闭时 X 页面上不显示任何 AI 控件。登录后仅查询账号与用量；明确选用云端、开启 AI 并发起生成时，才向 xhandy.app 发送原帖、作者、框内文字、语言、语气、可选样例，以及已设置的「关于我」、「避免」和其他要求；在自己主页点「生成关于我」时只发送简介和本页已显示的你自己的帖子。xhandy.app 不保存这些内容、候选或生成的介绍，只按账号记录每次请求的用量、成本、模型和结果，用来执行额度；请求经由 xhandy.app 发往 OpenRouter，按 OpenRouter 的隐私政策处理，并且只交给它标注为不收集数据的托管商（当前模型为由其中一家托管商运行的 DeepSeek V4.1 Flash，不可用时回退到 Qwen3 235B）。登录令牌只存本机，不进导出、导入不覆盖、清空时删除；如果网站未提供会话 ID 或撤销失败，会提示去网站账号页手动撤销。
- **AI 草稿与改写**：默认关闭，在设置里打开之前，X 页面上不出现任何 AI 按钮。在设置 → AI 中，可以在「Xhandy 云端」（免费账号每月 30 次，不用密钥，可就地登录）和「自己的服务商」（自带接口密钥，服务商和模型自选）之间二选一，选好语言和语气，点「应用」保存并授权域名。小的「AI 草稿」按钮和 `Alt+G` 只出现在回复框里（回复弹窗和帖子详情页的内嵌回复框，不出现在发新帖或引用框），位于工具栏里「回复」按钮旁边（回复框收起、还没有工具栏时，在输入框下方单独一行的同一位置，不挤占输入框），按 `Alt+G` 或点它打开面板：在面板里选语气和输出语言，获取三个候选或重新生成；已有文字可润色、缩短、翻译或变得更口语。不想让回复框里多出按钮，可在设置 → AI 关掉「在回复框显示 AI 按钮」，`Alt+G` 照常可用。选中候选才填入，`Esc` 关闭，发送由你操作。X 的编辑器不能直接填入时（回复框还是空的，或改写的文字有好几行），会把选中的候选复制下来：面板标出这条候选并在它下面写明「已复制」，光标已在回复框里，你按 Ctrl+V（Mac 上按 ⌘V）粘贴。浏览器两种复制方式都不让用时，草稿会显示出来并选中，你按 Ctrl+C 复制。输出语言选「跟原帖相同」时，按原帖的语言（X 给帖子标的语言）生成，不会跟着参考样例的语言走。可参考近 30 天浏览最多且能关联原文的最多五条回复（可关）。Ollama 本地服务不需要密钥。
- **草稿的口吻**（设置 → AI）：告诉 AI 你是谁（「关于我」，最多 600 字；打开一次 x.com 后会自动填入你自己的 X 简介，改完也可点「改回我的 X 简介」恢复）、要避免什么（「避免」，每行一条；默认列表包括空洞的夸奖和附和开头、AI 腔的词、长破折号、话题标签、一条里超过一个表情、每条都以问句结尾，可以改也可以清空，点「恢复默认」找回），以及其他要求（最多 500 字）。边打边保存，每次生成和改写都会带上，发给你自选的服务商或 Xhandy 云端。Xhandy 的固定规则始终优先：三条草稿、长度上限、不编造事实和经历、不替你声称做过什么、不自称 AI、按要求的语言写。AI 开启后（使用自己的密钥或 Xhandy 云端；用 Xhandy 云端时算一次云端 AI），打开自己的主页，简介下方有「生成关于我」按钮：它读取你的简介和本页已显示的你的帖子，请 AI 写一段介绍，显示出来让你修改，点「保存」才会存下。模型返回的草稿读不出来时，会自动再请求一次，仍不行才报错。
- **收藏**（`Alt+M`，或工具栏弹窗入口）：你在 X 上加书签的帖子会存进这个浏览器里的收藏库，可以搜索，带作者、正文和最近看到的浏览、点赞、回复数。列表显示前 600 字，更长的帖子存全文（最多 X 允许的 25,000 字）。X 文章存标题、摘要和封面图地址，列表里标「文章」；你在 X 上打开过的文章还会存下正文（目前只有 X 旧版页面会发正文）。全文和文章正文合计最多 200 万字，存满后最早的收藏只留预览，用了多少在设置的「数据」里能看到。来源是 X 对你自己加书签的回应（在 X 上取消书签，这里也删掉），以及你打开书签页时 X 随你往下翻加载出来的帖子，所以装 Xhandy 之前的书签也能补进来。Xhandy 自己不加书签、不翻页、不加载任何东西。保留最近 3000 条。设置里可以关掉，「数据」里的「清空收藏库」可以清空（X 上的书签不受影响）。
- **热帖**（`Alt+T`，或工具栏弹窗入口）：你刷到的、浏览涨得快的帖子，最后一次看到后保留 7 天，方便回头再看，涨得最快的排前面。条件是帖子真的显示在页面上、浏览速度达到「有热度」（设置 → 帖子标记，默认每小时 1000 次浏览）、没超过「旧帖」时限，并且不是回复、不是你自己的帖子、不是广告。分两栏：「我刷到的」（全部）和「我关注的人的」（X 显示过、你关注了的作者）。只用 X 为热度标记已经发来的数据，Xhandy 不会为了找热帖去翻页、打开页面或向 X 请求任何东西。最多保留 300 条，满了先删涨得最慢的。设置里可以关掉，「数据」里的「清空热帖」可以清空。
- **防重复回复**：写回复时如果和你最近发过的某条很像，或者同一句短回复（比如「加油」）要发第三次了，右下角会提醒。重复的回复最容易被当成垃圾内容。
- **效果复盘**（`Alt+R`，或工具栏弹窗入口）：复盘你的回复效果与粉丝增长。显示近 7 天回复数与中位数浏览量、近 7 天和 30 天粉丝增量、近 30 天每日回复柱状图与粉丝折线图（未打开的日子保留折线缺口，不虚报为 0）、按回复时机/对方粉丝量/原帖热度三个维度的效果对比（有明显优势的标为「最佳」），以及近 30 天最受关注的前 10 条回复，附「回复」页面链接以刷新数据。数据仅保存在本浏览器，可在设置中关闭。
- **今日统计**：页面右下角的圆角统计条显示今天的点赞、回复、发帖、关注数和在线时长，不遮挡回复框，滚动时会变淡。在线时长只算你在滚动、打字或点击的时间（标签页开着不动不算），设置页「通用」里的「统计在 X 上的时间」可以关掉。当天回复过、在线满 5 分钟后，弹窗会多一行，比如「今天每 6 分钟回复 1 条」。按住可以随意拖拽到屏幕任何位置（调整窗口大小时始终留在窗口内，设置页可一键重置回默认位置）。
- **工具栏弹窗**：点击工具栏上的 Xhandy 图标可以看今日 5 项数据、近 7 天回复柱状图（含总计与日均），以及「效果复盘」（带 Alt+R 提示）、「重点账号」（带沉寂数和 Alt+K 提示）、「收藏」（带条数和 Alt+M 提示）、「热帖」（带条数和 Alt+T 提示）与「没回关我」（带未回关数和 Alt+U 提示）的快捷入口；底部的隐私说明行附带登录 xhandy.app 的链接（已登录时显示已登录状态），仅在本地检查、不联网；最下面有作者的 X 账号链接，有问题或建议可以找我。在 X 上用满三天后，弹窗会出现一行「去商店评分」，点链接（打开商店评论页）或关掉后就不再出现，不发送任何东西。如果 X 改了页面、Xhandy 找不到上面的帖子，弹窗会说明，并提供一份报告让你复制后自己发给我：报告里只有页面结构（元素名和 X 的页面标记），没有文字、名字和链接，Xhandy 不会自己发送任何东西。

### 快捷键

| 按键 | 作用 |
|---|---|
| `j` / `k` | X 自带：选中下一条 / 上一条帖子 |
| `Alt+S` | 重点账号：将选中帖子的作者设为或取消重点账号（有轻提示确认） |
| `Alt+B` | 博主高赞帖：在当前页打开选中帖子作者或当前主页的高赞原创推文搜索 |
| `Alt+N` | 账号备注：打开选中帖子作者或当前主页的备注编辑器，`Esc` 关闭 |
| `Alt+K` | 打开或关闭「重点账号」面板，按最久未互动排序并标出沉寂账号，`Esc` 关闭 |
| `Alt+R` | 打开或关闭「效果复盘」面板，查看回复表现与粉丝增长趋势，`Esc` 关闭 |
| `Alt+M` | 打开或关闭「收藏」面板，可以搜索，`Esc` 关闭 |
| `Alt+T` | 打开或关闭「热帖」面板，分「我刷到的」和「我关注的人的」两栏，可以搜索，`Esc` 关闭 |
| `Shift+F` | 关注助手：找到选中帖子作者的「关注」按钮并让它获得焦点。页面上已有就直接用（比如你把鼠标移到作者头像上弹出的资料卡），没有就跳到作者主页 |
| `Enter` / `Esc` | 关注助手出现后：按 `Enter` 关注，按 `Esc` 取消。插件自己永远不会点 |
| `Alt+←` | 浏览器自带的后退：关注助手跳到作者主页后，用它回到时间线 |
| `Alt+U` | 打开或关闭「没回关我」列表，可以搜索，`Esc` 关闭 |
| `Alt+G` | 回复框生成 AI 候选；点选才填入，发送由你操作 |
| `Alt+H` | 隐藏或显示统计条 |

Mac 上的 `Alt` 就是 `Option` 键。X 自带的快捷键（`l` 点赞、`r` 回复、`t` 转发、`?` 查看全部）照常可用，Xhandy 不会占用它们。

**「没回关我」列表**用的是你刷 X 时已经加载过的数据。想要完整名单，先打开自己主页的「正在关注」页面，一直滚到底，再按 `Alt+U`。列表只能看，没有取关按钮：要取关的话点进对方主页自己操作，每天取关超过 20 个或短时间内取关过快会提醒你。X 有返回数据时，每行会显示该账号的粉丝数和关注数（如「粉丝 1.2万 · 关注 310」），不用逐个点进主页也能一眼看出博主体量与活跃程度。同标签页内跳转主页、刷新或后退时，侧边栏面板会保持展开状态，并保留搜索词与滚动位置。原来互关、后来不再关注你的人，会排在最上面的「最近取关了你」一栏，写着什么时候发现的、最后一次看到你们互关是什么时候。你自己先取关的不会出现在这里。发现靠的也是你刷 X 时加载的数据（不额外发请求），所以只有 X 再次显示这个人时才能发现。点 `×` 把他移到下面的普通名单。

### 设置

在 `chrome://extensions` 里点 Xhandy 的「详细信息 → 扩展程序选项」，或者右键工具栏图标 →「选项」。设置页按功能划分为 9 个分区（常规、帖子标记、关注与取关、重复回复、重点账号、备注、账号、AI、数据），细调项收纳在折叠的「高级设置」中，**普通设置自动保存**；AI 分区的服务商设置需点「应用 AI 设置／授权域名」，「草稿的口吻」边打边保存：

- 界面语言：中文或英文，默认跟随浏览器语言。设置页、工具栏弹窗和 X 页面上的提示都会一起切换，不用刷新 X
- 功能开关：各功能开关放在对应分区顶部，可独立开启或关闭对应功能（默认全开）
- 统计条位置：在「常规」分区可一键重置回右下角默认位置
- 重点账号：搜索、查看添加日期与双方最近互动、一键移除、批量粘贴添加（带不带 @ 均可），以及自定义沉寂天数阈值（默认 14 天）
- 账号备注：搜索用户名/标签/正文、按状态筛选（待破冰、已破冰、常互动、合作中）、查看最后编辑日期、一键删除备注
- 互动底色：达到最深底色的双向互动次数门槛（默认 20 次）以及颜色减半天数（默认 30 天）
- 多少小时算旧帖、多少浏览量算「热」和「火」
- 关注和取关的每日提醒上限（默认各 20 个）以及节奏提醒（默认 60 分钟内超过 10 个时提醒，窗口和数量均可调，只提醒，不拦截）
- 防重复回复的灵敏度与比对范围
- 每日回复目标（统计栏会显示进度条）
- 导出、导入、清空全部数据

### 接下来

- 下一步：上架 Chrome 网上应用店，安装和更新都只要点一下。
- 不做：自动关注、自动回复、自动点赞、批量操作，以及发出任何你没看过、没确认的内容。

### 反馈

有想法、遇到问题、觉得哪里别扭，直接在 X 上私信我 [@JackHuang47](https://x.com/JackHuang47)，不需要 GitHub 账号。
最好附一张截图，说明当时在哪个页面：X 经常改版，截图能最快找到问题。用 GitHub 的话也可以提 [issue](https://github.com/jackxlabs/xhandy/issues)。

## License

MIT
