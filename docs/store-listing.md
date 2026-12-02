# Chrome Web Store listing

Text to paste into the developer dashboard. Checked against Chrome's docs on 2026-11-04:
[listing](https://developer.chrome.com/docs/webstore/cws-dashboard-listing),
[privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy),
[images](https://developer.chrome.com/docs/webstore/images),
[user data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).
Upload `dist/xhandy-<version>-store.zip`. The short description comes from `_locales/`.

## Store listing tab

**Don't list brand or product names in the descriptions** (2026-11-29: 0.9.0 was rejected as keyword spam, violation "Yellow Argon", for naming six AI providers in one line). Describe what the feature does; name providers only in the permission justification, which only reviewers see.

- **Category:** Social Networking (or the nearest one the dashboard offers).
- **Languages:** English and Chinese (Simplified), each with its own description below.
- **Homepage URL:** https://github.com/jackxlabs/xhandy
- **Support URL:** https://github.com/jackxlabs/xhandy/issues
- **Small promo tile:** `docs/store/promo-tile-440x280.png`
- **Screenshots:** see "Screenshots" below.

### Detailed description (English)

Updated for 0.9.1 (includes optional Xhandy account and Xhandy Cloud, without listing AI provider or model brand names).

```
Xhandy is a growth helper for people who use X (Twitter) by hand. It shows quiet hints next to posts and accounts, and its optional AI drafts replies for you to pick. You always press send yourself.

Xhandy shows quiet hints while you use X by hand, so you can see which posts are worth a reply and who you already know.

Xhandy never acts for you. It does not click, send, like, follow or schedule anything. It reads the X pages you open and your own actions on them, and shows hints. The one thing it ever types is an AI draft you picked, into the reply box, and you still press send.

NEXT TO EVERY POST
• Post heat: views per hour, orange and red when a post is taking off, grey when it is old
• Follow status: mutual, you follow, or follows you
• Interaction history: how often you and the author have interacted, in both directions
• Interaction tint: a light background on posts by people you talk with often
• Reply signals: how many replies a post already has, and how much bigger the author is than you
• A mark on posts you already replied to

WHILE YOU WRITE
• AI drafts (optional, off by default): press Alt+G in a reply box for three drafts in the tone and language you choose, or polish, shorten or translate what you wrote. Works with your own API key from the AI provider you choose, or a model running on your own computer, with no limit — or sign in and use Xhandy Cloud: 30 free requests a month, no key needed
• A warning when a reply is very similar to one you sent recently

KEEPING TRACK
• Key accounts: star the people you care about and see who has gone quiet
• Private notes, statuses and tags for any account
• Not following you back: a read-only list, with mutuals who recently stopped following you on top. It has no unfollow button and no bulk action
• Daily stats: today's likes, replies, posts, follows, unfollows and time on X
• Reminders when you follow or unfollow too fast or pass a daily limit you set. They only remind, they never block

SHORTCUTS
• Top posts (Alt+B): opens X's own search for an account's best-received posts
• Follow assistant (Shift+F): moves focus to the author's own Follow button. You press Enter

YOUR DATA
Your data stays in your browser. Xhandy has no analytics and no remote code. With AI off and not signed in, it makes no network requests of its own; it reads the data X already sends to your browser. Signing in connects to xhandy.app for your account and usage. When you turn AI on and ask for a draft, the post, your draft, your preferences (About me, Avoid, Extra instructions) and optional style examples go only to the AI provider you chose, or through xhandy.app when using Xhandy Cloud. You can export or delete everything from the settings page, and every feature has its own switch.

Whether X limits an account is up to X; Xhandy cannot promise it won't. What Xhandy does: it never acts for you, sends nothing to X in the background, and reminds you when you follow too fast or repeat a reply.

Xhandy is open source (MIT): https://github.com/jackxlabs/xhandy

Xhandy is an independent project. It is not affiliated with, endorsed by or sponsored by X Corp.
```

### Detailed description (中文)

```
Xhandy 是给手动玩 X（推特）的人用的增长助手：在帖子和账号旁边给出顺手的提示，可选的 AI 帮你写回复草稿，你挑一条，发送永远由你自己按。

Xhandy 在你手动刷 X 时给出顺手的提示：哪条帖子值得回，哪个作者你已经认识，一眼就能看到。

Xhandy 从不替你操作：不点击、不发送、不点赞、不关注，也不定时发布。它只读取你打开的 X 页面和你自己的操作，然后显示提示。唯一会填进输入框的，是你自己点选的 AI 草稿，发送仍然由你按。

每条帖子旁边
• 帖子热度：每小时浏览量，正在起量时标橙、标红，旧帖变灰
• 关注关系：互关、我关注或关注我
• 互动记录：你和作者双方各互动过几次
• 互动底色：经常来回互动的作者，帖子带一层淡色底
• 回复信号：帖子已有多少回复，作者的粉丝是你的几倍
• 已回复标记：标出你回复过的帖子

写回复时
• AI 草稿（可选，默认关闭）：在回复框按 Alt+G，按你选的语气和语言给出三条草稿；也可以润色、缩短或翻译你写好的内容。用你自己选的 AI 服务商的密钥，或者在你电脑上运行的本地模型，不限次数；或者登录后用 Xhandy 云端：每月免费 30 次，不用密钥
• 回复和你最近发过的很像时提醒你

帮你记着
• 重点账号：给在意的人加星标，看看谁好久没互动了
• 账号备注：给任何账号记私密备注、状态和标签
• 没回关我：只读列表，最近取关你的互关好友排在最上面。没有取关按钮，也没有批量操作
• 今日统计：今天的点赞、回复、发帖、关注、取关数和在线时长
• 节奏提醒：关注、取关太快或超过你设的每日上限时提醒，只提醒，不拦截

快捷操作
• 高赞帖（Alt+B）：打开 X 自带的搜索，查看某个账号反响最好的帖子
• 关注助手（Shift+F）：把焦点移到作者本人的「关注」按钮上，按 Enter 的是你

你的数据
数据存在你自己的浏览器里。Xhandy 不做统计，不加载远程代码。未登录且 AI 关闭时它自己不发任何网络请求，只读取 X 本来就发给浏览器的数据。登录时会连接 xhandy.app 读取账号和用量。你打开 AI 并请求草稿时，帖子、草稿、你的写作偏好（「关于我」、「避免」、其他要求）和可选样例只发给你自己选的 AI 服务商，或在选用 Xhandy 云端时发往 xhandy.app。设置页可以导出或删除全部数据，每个功能都有单独的开关。

账号会不会被限流最终由 X 决定，Xhandy 不能给你保证。Xhandy 做的是：从不替你操作，不在后台向 X 发请求，关注太快或重复回复时提醒你。

Xhandy 开源（MIT）：https://github.com/jackxlabs/xhandy

Xhandy 是独立项目，与 X Corp. 没有任何关联，也未获其认可或赞助。
```

## Privacy practices tab

### Single purpose

```
Show hints next to posts and in small panels while the user reads and replies on X by hand, based on the X pages the user opens and the user's own actions, so the user can decide where to engage. The extension never acts on X for the user.
```

### Permission justifications

`storage`:

```
Keeps the user's settings, daily counts, follow relationships, interaction counts, key accounts, notes, recent reply text, the user's own X bio (to pre-fill the AI "About me") and AI settings in chrome.storage.local on the user's device. The AI API key the user enters is stored there too and is sent only to the AI provider the user chose. If the user opts in to a Xhandy account, the dedicated extension session token is stored locally under xh:account and sent only to xhandy.app.
```

`unlimitedStorage`:

```
A long follow list (up to 30,000 accounts) plus notes and recent replies can exceed the default 10 MB limit. Without this permission, saving would fail for users who follow many accounts. Data stays on the device.
```

Host access (content scripts on `https://x.com/*` and `https://twitter.com/*`, plus optional host permissions including `https://xhandy.app/*`):

```
Content scripts run only on x.com and twitter.com: the extension adds hints next to posts, reads the user's own actions there, and places an optional "AI draft" button in X's reply boxes. A script in the page world clones X's own API responses to read follow relationships, view counts and the results of the user's own actions; it never changes a response and never sends a request to X of its own.

Optional host permissions only:
- https://xhandy.app/*: requested only when the user clicks "Sign in to xhandy.app" in Options > Account or enables Xhandy Cloud in Options > AI. Used by the background service worker to fetch account details, tier and monthly usage, revoke the session on sign-out, and send draft/rewrite or Draft About me requests when the user chooses Xhandy Cloud (requests go through xhandy.app to OpenRouter, handled under OpenRouter's own privacy policy and passed only to hosting companies it lists as not collecting the data; the model is currently DeepSeek V4.1 Flash, run by one of those hosts, or Qwen3 235B if unavailable).
- https://*/* and local loopback HTTP: when the user turns on AI drafts with their own key and picks a provider (for example OpenRouter, Google Gemini, OpenAI, Anthropic, DeepSeek, a local Ollama server or a custom OpenAI-compatible URL), the extension asks Chrome for that one provider's origin, so its background service worker can send the post text, the user's draft, About me, Avoid and Extra instructions to that provider. Nothing is requested while signed out and AI is off.
```

`externally_connectable` (`https://xhandy.app/*`):

```
Allows only the xhandy.app web page (verified against the exact origin https://xhandy.app) to send the extension a dedicated sign-in session message (auth.session) after the user clicks Sign in and authenticates on xhandy.app. The background service worker validates the exact origin, token format, expiry and prior host permission before storing the session locally. No other site can message the extension.
```

Service worker / background (if shown as a separate field):

```
The background service worker only handles optional account requests to xhandy.app (after the user signs in) and the user's own AI requests to the provider the user configured (or Xhandy Cloud), after the user asks for a draft. It loads no remote code.
```

### Remote code

"No, I am not using remote code."

### Data usage

Chrome requires disclosure even when data stays on the device (user data FAQ 3), so tick these four:

| Category | Tick | What Xhandy handles |
|---|---|---|
| Personally identifiable information | Yes | Handles, display names and user IDs of accounts X shows; the user's own handle, ID and bio. The bio goes to the user's chosen AI provider (or xhandy.app on Xhandy Cloud) only as part of About me or Draft About me, when AI is on. If the user signs in to a Xhandy account, their account email is retrieved from xhandy.app and shown in Options > Account |
| Authentication information | Yes | The AI API key the user enters, stored locally on the device and sent only to the AI provider the user chose; and, if the user signs in to a Xhandy account, the dedicated extension session token stored locally under xh:account and sent only to xhandy.app |
| User activity | Yes | The user's clicks on like, reply, send and follow, keyboard shortcuts, text typed in the reply box (for the duplicate warning) |
| Website content | Yes | The user's last 300 replies and posts, view and reply counts and post IDs, kept on the device. Only when the user turns on AI and asks for a draft: the post text, the user's draft, the user's About me, Avoid and Extra instructions, and up to 5 of the user's own earlier replies as style examples (optional) are sent to the AI provider the user chose (or through xhandy.app to OpenRouter when using Xhandy Cloud). Draft About me, pressed on the user's own profile, sends the user's bio and up to 20 of the user's own posts shown on that page to the same provider. |
| Health, financial, location | No | Not handled |
| Personal communications | No | Direct messages are not read or stored. API responses are only searched for account objects and post data |
| Web history | No | Visited pages are not recorded. Time on X is a single daily number |

Tick all three certifications: data is not sold to third parties, not used for purposes unrelated to the single purpose, and not used for creditworthiness or lending.

### Privacy policy URL

https://github.com/jackxlabs/xhandy/blob/main/PRIVACY.md

## Test instructions tab (for the reviewer)

Leave the username and password empty. The notes field holds 500 characters (this text is 478 characters).

```
No test account: works with any X account. Sign in to x.com, open Home: posts show chips by the author's name, stats bar bottom-right. Alt+U: not-following-back panel. Alt+K: key accounts. j/k then Shift+F: focus moves to Follow; it never clicks. AI is off by default: Options > AI, pick a provider, paste your own key, Apply; then click Reply on a post and press Alt+G. Drafts are inserted only when clicked; the user sends. page-hook.js only reads clones of X's API responses.
```

## Screenshots

1280×800, up to 5. The 0.11.0 set is in `docs/store/0.11.0/` (English `0N-*.png`, Chinese `0N-*-zh.png`; sources are the `.html` files, `node docs/store/0.11.0/render.mjs` re-renders them and checks for overflow). People, handles and posts in them are invented. They show Xhandy Cloud (0.9.1) and post tools (0.11.0), so upload them only once 0.11.0 is live; until then keep the current screenshots.

1. AI drafts in the reply box, you press send
2. Post marks on the timeline (heat, follow status, interactions, folded promoted post)
3. Post tools: clean link and post-to-image card
4. Not following you back panel (Alt+U) with the stats bar
5. Privacy and safety
