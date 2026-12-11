> **推荐从 [Chrome 应用商店](https://chromewebstore.google.com/detail/xhandy/ddchjfknionekeplnehokjbngoeccaan)安装**，会自动更新。想用解压版的，点下面 Assets 里的 `xhandy-{{version}}.zip`（不是 Source code）。English below.

## 本版更新

{{changes_zh}}

## 从解压版换到商店版

商店版的扩展 ID 不一样，读不到解压版的数据：先在旧版的设置页导出数据，从[商店](https://chromewebstore.google.com/detail/xhandy/ddchjfknionekeplnehokjbngoeccaan)安装后在新版的设置页导入，再到 `chrome://extensions` 删掉旧版，免得两个同时运行、重复计数。

## 解压安装（第一次用）

1. 下载下面的 `xhandy-{{version}}.zip` 并解压，得到一个 `xhandy` 文件夹。**把它放在一个以后不会动的位置**（比如「文档」里），浏览器每次都从这里加载。
2. 在 Chrome、Edge 或 Brave 的地址栏打开 `chrome://extensions`，打开右上角的**开发者模式**。
3. 点**加载已解压的扩展程序**，选择 `xhandy` 文件夹（里面有 `manifest.json` 的那一层）。
4. 打开 x.com 刷新一下，右下角出现一条统计条就说明装好了。建议把 Xhandy 固定到工具栏。

## 更新（已经装过）

下载新的 zip，解压后**覆盖原来的 `xhandy` 文件夹**，再到 `chrome://extensions` 点 Xhandy 的 ⟳ 重新加载。不要换文件夹位置：换了位置，原来的数据就读不到了。

## 怎么用

装好后正常刷 X 就行，每条帖子旁边会多几个标签：

![热帖标记](https://github.com/jackxlabs/xhandy/raw/main/docs/heat-zh.png)

- `1.5万/时`：每小时浏览量（旧帖标「旧帖」）。1000/时以上变橙，1 万以上变红带 🔥
- `⇄ 互关` / `→ 我关注` / `← 关注我`：你和作者的关注关系（互未关注时不显示）
- `3次 · 今天`：你和这个作者互动过几次；对方也和你互动过时显示 `我3 · 他5 · 今天`
- `💬 23 · 12×`：已有多少回复，作者粉丝比你多 2 倍以上时显示是你的几倍
- `✓ 已回复`：你已经回复过这条
- `☆`：点一下把作者设为重点账号，变成实心 `★`，帖子有蓝色边线；再点一次取消
- 写回复时和你发过的很像，会提醒；右下角统计条显示今天的赞、回复、发帖、关注和在线时长

![关注关系、互动次数、「没回关我」列表和今日统计（其他用户的信息已打码）](https://github.com/jackxlabs/xhandy/raw/main/docs/relations-zh.png)

| 按键 | 作用 |
|---|---|
| `j` / `k` | X 自带：选中下一条 / 上一条帖子 |
| `Shift+F` | 选中帖子作者的「关注」按钮，按 `Enter` 关注、`Esc` 取消（插件自己不会点） |
| `Alt+S` | 将选中帖子的作者设为或取消重点账号（也可以直接点帖子上的 ☆） |
| `Alt+B` | 博主高赞帖：在当前页打开选中帖子作者或当前主页的高赞原创推文搜索 |
| `Alt+N` | 账号备注：打开选中帖子作者或当前主页的备注编辑器，`Esc` 关闭 |
| `Alt+K` | 打开「重点账号」面板，最久没互动的排在前面，标出沉寂账号 |
| `Alt+R` | 打开「效果复盘」面板，查看回复表现与粉丝增长趋势 |
| `Alt+U` | 打开「我关注了、没回关我」列表 |
| `Alt+M` | 打开或关闭「收藏」：你在 X 上加书签的帖子，可搜索，长帖存全文 |
| `Alt+T` | 打开或关闭「热帖」：你刷到的涨得快的帖子，分「我刷到的」「我关注的人的」两栏 |
| `Alt+H` | 隐藏或显示统计条 |

Mac 上 `Alt` 是 `Option` 键。完整说明见 [README 的中文说明](https://github.com/jackxlabs/xhandy#中文说明)。

Xhandy 不会替你点击、发送或关注。AI 默认关闭，开启前 X 页面上不出现任何 AI 控件。在设置 → AI 中用你自己的密钥或「Xhandy 云端」配置服务商并授权后，在回复框按 Alt+G 生成候选，点选才填入，发送由你操作。自带密钥时，原帖、草稿、「关于我」、「避免」、其他要求及可选样例直接发给你选的服务商，密钥只存本机且不进导出。

可选 Xhandy 账号与云端 AI：在设置 → 账号登录 xhandy.app（免费，每月 30 次云端 AI，不用密钥），再在设置 → AI 选择「Xhandy 云端」并开启 AI。登录不会自动开启 AI，也只连接 xhandy.app 查询账号和用量；生成草稿时才会发送原帖、草稿、「关于我」、「避免」、其他要求及可选样例。xhandy.app 不保存这些文本，只记录每次请求的用量、成本、模型和结果；请求经由 xhandy.app 发往 OpenRouter（按 OpenRouter 的隐私政策处理，仅交给它标注为不收集数据的托管商，当前模型为由其中一家托管商运行的 DeepSeek V4.1 Flash，不可用时回退到 Qwen3 235B）。登录令牌只存本机且不进导出。

想让草稿更像你：在设置 → AI 的「草稿的口吻」里写「关于我」（默认预填你自己的 X 简介，可随时修改）、要避免的写法和其他要求，边打边保存；自己主页的简介下方有「生成关于我」按钮，点了才发送，点「保存」才存下（用 Xhandy 云端时算一次云端 AI）。

## 反馈

有想法、遇到问题，直接在 X 上私信 [@JackHuang47](https://x.com/JackHuang47)，最好附一张截图。

---

## English

**Install** from the [Chrome Web Store](https://chromewebstore.google.com/detail/xhandy/ddchjfknionekeplnehokjbngoeccaan) (updates by itself), or download `xhandy-{{version}}.zip` from Assets below (not "Source code") to install unpacked.

**Moving to the store version:** export your data in the old version's Options, install from the store, import it in the new version's Options, then remove the old one so they don't both count.

**What's new:** {{changes_en}}

**Install unpacked:** unzip it somewhere it can stay, open `chrome://extensions` (Chrome, Edge, Brave), turn on **Developer mode**, click **Load unpacked** and choose the `xhandy` folder.
**Update:** unzip the new version over the same folder and click reload on Xhandy. Don't move the folder: your data is tied to its path.

**Use:** posts get badges for views per hour (🔥 when hot, old posts marked stale), your follow relationship with the author (hidden when neither follows the other), how often you've interacted (both ways, `you 3 · them 5`, or `1× · 2d ago`), the reply count and size ratio (`💬 23 · 12×`), and `✓ replied` on posts you already answered. Click `☆` to make the author a key account (`★`, click again to remove); `Alt+K` shows which key accounts have gone quiet. `Alt+B` opens an author's top posts search, `Alt+N` opens the note editor, `Alt+R` opens the review panel, `Shift+F` focuses the author's Follow button (you press Enter), `Alt+U` lists accounts that don't follow you back, `Alt+M` opens your saved posts (searchable, long posts kept whole), `Alt+T` opens hot posts you scrolled past, `Alt+H` hides the stats bar. Full guide in the [README](https://github.com/jackxlabs/xhandy#readme).

Xhandy never clicks, sends or follows for you. AI is off by default, and nothing of it shows on X until you turn it on: set up AI in Options → AI with your own key or Xhandy Cloud, then use Alt+G in a reply composer. Only selecting a candidate inserts text; you send manually. With your own key, the post, draft, About me, Avoid, Extra instructions and optional examples go directly to your provider; keys stay local and are excluded from export.

Optional Xhandy account and cloud AI: sign in under Options → Account at xhandy.app (free, 30 cloud AI uses/month, no key), then choose Xhandy Cloud and turn AI on in Options → AI. Signing in alone does not enable AI and only connects to xhandy.app for account details and usage; requesting a draft sends the post, draft, About me, Avoid, Extra instructions and optional examples through xhandy.app to OpenRouter, handled under OpenRouter's own privacy policy and passed only to hosting companies it lists as not collecting the data (the model is currently DeepSeek V4.1 Flash, run by one of those hosts, or Qwen3 235B if unavailable). xhandy.app does not keep your text, only each request's token use, cost, model and outcome, and your account session token stays local and is excluded from export.

To make drafts sound like you, fill in How drafts sound in Options → AI (About me — pre-filled from your X bio until you edit it — Avoid, and Extra instructions; saved as you type). A Draft About me button under your bio on your own profile drafts one for you; it sends only when pressed and saves only when you press Save (counts as one cloud AI use on Xhandy Cloud).
Feedback: DM [@JackHuang47](https://x.com/JackHuang47) on X.
