# Xhandy Messaging (draft)

> Generated from brand.yaml by messaging.py. Do not edit by hand. brand.yaml v12 (2026-12-09)

## Pitch

### 10s · 33 words

Xhandy is your X growth assistant: it uses what you already see and do on X to pick posts worth a reply, keep track of people and draft replies that sound like yours.

### 30s · 85 words

Xhandy is a browser extension that helps you grow on X. Next to each post it shows the heat, where you stand with the author and how often you've talked, so you pick the replies worth writing. Notes and key accounts keep track of people. AI drafts take their cue from your most-viewed replies, and the Review panel shows what gets seen. It learns as you go, never sends for you, needs no X API plan, and keeps your data in your browser by default.

### 2min · 282 words

Growing on X, whether that means followers, connections or customers, comes down to the replies and posts you write every day. Time is the hard part. You can't tell at a glance which posts deserve a reply, the person you talked to last week is already a blur, and generic AI replies read like everyone else's.

Xhandy is a browser extension for Chrome, Edge and Brave that works from what you already see and do on X. Next to each post you get its age and views per hour, like "2h · 15K/h", whether you follow each other, and how often each of you has interacted. Star the people who matter and add notes and tags, so you recognise them the next time they show up.

In a reply box, press Alt+G for three AI drafts. They take their cue from your most-viewed replies of the last 30 days and your About me. You pick one, edit it and press send yourself. Use 30 free cloud AI requests a month, or your own key, with no charge or limit from Xhandy. The Review panel shows which replies get seen, by reply timing, author size and post heat.

All of this builds up in your browser as you go, so Xhandy knows you better the longer you use it. It never clicks, sends, likes or follows for you, needs no X API plan, and never asks for access to your account.

The free version is on the Chrome Web Store and open source. Pro is $9 a month for 1,500 cloud AI requests. Next: sync across devices, saved posts and hot posts, and then your data inside your own ChatGPT or Claude.

## Message house

**Roof**: Your X growth assistant that learns as you go: growth help built from what you already see and do on X, while every send stays yours

### Spend your time where it counts

Heat, relationship and interaction history sit next to each post, and notes and key accounts keep track of people, so you know who to reply to at a glance

- Proof: **See which posts are taking off**: Orange from 1,000 views an hour, red with 🔥 from 10,000; posts older than 48 hours go grey
- Proof: **Remembers where you stand with every author**: Shows follow status (⇄ mutual / → you follow / ← follows you), how often each of you has interacted and when you last did; notes, tags and key accounts are yours to keep
- Proof: **All of it in one extension**: Post heat and reply signals, follow status, interaction history, notes, key accounts, AI drafts and rewrites, the Review panel, duplicate-reply warnings, daily stats, the follow assistant and the "not following you back" panel

### Learns as you go

AI drafts take their cue from your most-viewed replies and Review shows what gets seen; the more you use it, the more it has to work with

- Proof: **AI drafts learn from your own replies**: Style examples carry up to 5 of your most-viewed replies from the last 30 days; About me starts from your X bio and is yours to edit; the Avoid list is editable; you get three drafts to pick from and edit
- Proof: **Learns as you go**: Interaction history, notes, key accounts and reply views build up in your browser as you use X; AI style examples are picked from your own replies; the Review panel breaks down which replies get seen by reply timing, author size and post heat

### Your account, your data

It never sends for you, needs no X API plan and no access to your account; your data stays in your browser by default, and the code is public

- Proof: **Never acts for you**: It never clicks, sends, likes or follows. An AI draft goes into the reply box only after you pick it, and you press send. The follow assistant only moves focus to X's own Follow button; you press Enter. End-to-end tests ("extension never clicks anything by itself", "never fakes mouse or pointer events") enforce it
- Proof: **Your data stays in your browser by default**: The only required permissions are storage and unlimitedStorage; no analytics or remote code in the extension; it goes online only for features you turn on (your Xhandy account, cloud AI, your own AI provider), and asks for that access only then; export, import or delete everything
- Proof: **No X API plan needed**: Heat, follow status and interaction history come from data X already sends to your browser as you scroll; the extension makes no extra requests to X and needs no access to your account
- Proof: **Free and open source**: Install free from the Chrome Web Store; the source is public at jackxlabs/xhandy (MIT licence); Pro adds cloud AI uses now and the cloud features as they ship

## FAQ

### Users

**What does "learns as you go" mean? Are you collecting my data?** (draft)

- Short: Your browser does the learning: interaction history, notes and reply views are stored in your own browser, and AI drafts pick examples from there. We don't receive them.
- Long: As you scroll, reply and take notes, Xhandy records interaction counts, follow status, notes and your replies' views in your own browser. The longer you use it, the more there is: relationship labels fill in, Review gets sharper, and AI drafts can draw on your most-viewed replies. By default none of this leaves your browser. Only when you use AI do the post you picked, your About me and the example replies go to the AI provider you chose, or to Xhandy Cloud, to write that one set of drafts.
- source: `readme` · 2026-12-09

**Can Xhandy get my account limited?** (draft)

- Short: Xhandy never clicks, sends or follows for you, and it reminds you when follows or unfollows pass a daily soft limit. No tool can promise an account won't be limited.
- Long: Xhandy only reads the page and your own actions. It never clicks, sends, likes or follows, and never fakes mouse events; end-to-end tests check this. An AI draft goes into the reply box only when you pick it, and you press send. By default it reminds you after 20 follows or 20 unfollows a day (a reminder only, nothing is blocked), because following fast is what gets accounts limited, and it warns you when a reply is very similar to a recent one. Whether an account gets limited is X's call; Xhandy helps you avoid the most common causes.
- source: `readme` · 2026-12-09

**Which browsers does it support, and how do I install it?** (draft)

- Short: Chrome, Edge and Brave on desktop. Install it from the Chrome Web Store; it updates by itself.
- Long: Search for Xhandy on the Chrome Web Store or click Add to Chrome on xhandy.app; Edge and Brave install from the same store page, and it updates by itself. If you used the unpacked version, export your data from its Options first and import it into the store version: the two have different extension IDs, so data doesn't carry over on its own.
- source: `readme` · 2026-12-09

**Is it free?** (draft)

- Short: Free covers every local feature and unlimited AI drafts on your own key, plus 30 cloud AI requests a month once you sign in. Pro is $9 a month for 1,500 cloud AI requests.
- Long: Free covers every local feature. AI drafts on your own provider key carry no charge or limit from Xhandy; your provider bills you for what you use. Sign in to an Xhandy account and you also get 30 cloud AI requests a month with no key. Pro is $9 a month or $90 a year for 1,500 cloud AI requests a month, and the cloud features to come (sync, the API) are part of Pro. The source is open under the MIT licence.
- source: `site-claims` · 2026-12-09

**Why is the "not following you back" list incomplete?** (draft)

- Short: It only uses data X has already loaded while you scrolled. Open your own Following page, scroll to the bottom once, then press Alt+U.
- Long: Xhandy makes no extra requests to X; follow data comes from what X already sends to your browser as you scroll. For the full list, open your own Following page and scroll to the bottom once, then press Alt+U. If none of the accounts you follow shows as following you back, the panel warns that X may have changed its data, so don't trust that list.
- source: `readme` · 2026-12-09

**Can it follow, reply or post automatically?** (draft)

- Short: Auto-follow and auto-reply: no, and that won't change. Scheduled posting is on the roadmap, only through X's official API with your permission.
- Long: On X's pages, Xhandy never acts for you: it never clicks, sends, likes, follows or unfollows, and does nothing in bulk. It is not built for growth on autopilot. Scheduled posting is different: it will go through X's official API with your permission, the way Buffer does, on a higher paid plan, and it comes last on the roadmap.
- source: `jack-2026-12-09` · 2026-12-09

### Press

**Who makes Xhandy?** (draft)

- Short: Xhandy is an independent project maintained by Jack; feedback goes to @JackHuang47 on X.
- Long: Xhandy is an independent project maintained by Jack. Send feedback to @JackHuang47 on X or open an issue at github.com/jackxlabs/xhandy/issues.
- source: `readme` · 2026-12-09

**Is Xhandy affiliated with X?** (draft)

- Short: Xhandy is an independent project. It is not affiliated with, endorsed by or sponsored by X Corp.
- Long: Xhandy is an independent project. It is not affiliated with, endorsed by or sponsored by X Corp. Its logo is deliberately built differently from X's.
- source: `readme` · 2026-12-09

**Where do I get it, and what comes next?** (draft)

- Short: On the Chrome Web Store. Next comes sync across devices, then saved posts and hot posts.
- Long: Install it from the Chrome Web Store, or click Add to Chrome on xhandy.app. The roadmap, in order: optional sync across devices; saved posts and hot posts, both from what you have already seen; an API so your own ChatGPT or Claude can read your notes, saved posts, hot posts and account data; and last, scheduled posting through X's official API on a higher paid plan.
- source: `jack-2026-12-09` · 2026-12-09

### Partners

**Does Xhandy have an API or integrations?** (draft)

- Short: Not live yet. An API and MCP server are on the roadmap: notes, saved posts, hot posts and account data, read-only, in Pro.
- Long: Not live yet. An API and MCP server are on the roadmap, so your own AI tools such as ChatGPT and Claude can read your notes, saved posts, hot posts and account data; read-only, in Pro. To talk about an integration, message @JackHuang47 on X.
- source: `jack-2026-12-09` · 2026-12-09

**Can I use the Xhandy name and logo?** (draft)

- Short: The MIT licence covers the code, not the name or logo. When writing about Xhandy, use the files in the brand kit unchanged.
- Long: The MIT licence covers the code, not the name or logo. When writing about Xhandy, use the files in the brand kit unchanged, and don't present your own product as Xhandy.
- source: `readme` · 2026-12-09

## Platform bios

| Platform / field | Text | Count |
|---|---|---|
| X · name (draft) | Xhandy | 6/50 (third-party) |
| X · bio (draft) | Your X growth assistant that learns as you go. Picks posts worth a reply, remembers people, drafts replies like yours. Data stays in your browser. | 146/160 (third-party) |
| GitHub repository · description | Browser helpers for people who engage on X by hand. Never clicks, sends or follows for you; all data stays in your browser. | 123/350 (observed) |
| Chrome Web Store · short description | AI reply drafts for X (Twitter): 30 free a month, or use your own key. Plus post heat, follow status and notes. Offline by default. | 131/132 (verified) |
| Chrome Web Store · Live today | AI reply drafts for X (Twitter): 30 free a month, or use your own key. Plus post heat, follow status and notes. Offline by default. | 131/132 (`x-helper/_locales/en/messages.json, x-helper/_locales/zh_CN/messages.json`, 2026-12-09) |
| GitHub organisation | [to fill] | |
| LinkedIn | [to fill] | |
| YouTube | [to fill] | |
| Instagram | [to fill] | |
| Xiaohongshu | [to fill] | |

## Press boilerplate (draft)

### 50 · 58 words

Xhandy is a browser extension that helps you grow on X. It works from what you already see and do there to pick posts worth a reply, keep track of people and draft replies modelled on your own, and it learns as you go. It never sends for you and keeps your data in your browser by default.

### 100 · 119 words

Xhandy is a browser extension that helps you grow on X: followers, connections, customers. It works from what you already see and do there. Labels next to each post show its heat, where you stand with the author and how often you've talked; notes and key accounts keep track of people; AI drafts take their cue from your most-viewed replies. It learns as you go, never sends for you, needs no X API plan and keeps your data in your browser by default. Xhandy runs on Chrome, Edge and Brave; the free version is open source and on the Chrome Web Store. Xhandy is an independent project. It is not affiliated with, endorsed by or sponsored by X Corp.

### 250 · 261 words

Xhandy is a browser extension for Chrome, Edge and Brave that helps you grow on X. Followers, connections and customers on X come from the replies and posts you write every day, and time is the hard part: you can't tell which posts deserve a reply, people you've talked to slip from memory, and generic AI replies sound like everyone else's.

Xhandy works from what you already see and do on X. Next to each post you see its age and views per hour (orange from 1,000 an hour, red from 10,000, grey after 48 hours), whether you follow each other, and how often each of you has interacted. Star the people who matter and add notes and tags. In a reply box, Alt+G gives you three AI drafts modelled on your most-viewed recent replies and your About me; you pick, edit and press send yourself. The Review panel shows which replies get seen. All of it builds up in your browser, so Xhandy knows you better the longer you use it.

Xhandy never clicks, sends, likes or follows for you, needs no X API plan and no access to your account, runs no analytics in the extension and keeps your data in your browser by default. The free version is open source, with unlimited AI drafts on your own key; Pro is $9 a month for 1,500 cloud AI requests.

Get Xhandy on the Chrome Web Store or at xhandy.app. Xhandy is an independent project. It is not affiliated with, endorsed by or sponsored by X Corp.

## Contacts

- Feedback: X @JackHuang47 · github.com/jackxlabs/xhandy/issues
