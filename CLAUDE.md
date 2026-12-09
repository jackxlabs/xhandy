# Xhandy（仓库名 x-helper）

给「手动玩 X」的人用的 Chromium 浏览器扩展（Manifest V3，没有构建步骤，仓库根目录就是扩展目录）。功能和路线图见 `README.md`。

对外名称是 Xhandy（2026-10-17 定）。本地文件夹和仓库目前还叫 `x-helper`：文件夹不要随手改名，改了扩展 ID 会变，数据就丢了（见「发版」）。存储键前缀 `xh:` 保持不变。

## 不能破的规矩

1. **永远不替用户操作**：不点击、不发送、不点赞、不关注、不取关，也不做任何批量动作。只读页面和用户自己的操作，然后显示提示。唯一的输入例外是：用户明确点选 AI 候选后，才可将文字填入回复框或发帖框；发送永远由用户自己按。关注助手只负责找到 X 自己的关注按钮并让它获得焦点，按 Enter 的是用户。e2e 里有「extension never clicks anything by itself」这一项，不能删，也不能绕过。
2. **默认不联网**：AI 默认关闭，关闭时不发网络请求，不做统计，不加载远程代码。`page-hook.js` 只克隆 X 自己的 API 响应来读数据，不修改，也不外发。AI 及以后加的外部功能（webhook、Notion 同步），必须由用户自己在设置里打开，联网权限用 `optional_host_permissions` 在打开时再申请，请求从后台 service worker 发，不从内容脚本发。
3. **数据只在本地**：用户数据只存在 `chrome.storage.local`。改了存什么、存在哪，同步改 README 的 Privacy 一节和 `PRIVACY.md`（上架商店用的隐私政策）。
4. **不要像机器人**：每日关注、取关有软上限，只提醒，不拦截；重复回复会提醒。新功能如果会让用户的操作更快、更像批量，要先想清楚会不会触发 X 的风控。

## 代码结构

- `src/page-hook.js`：跑在页面环境（`world: MAIN`），从 X 的 API 响应里读互关关系、浏览量，以及用户自己关注、取关的结果（`friendships/create|destroy.json`，每日关注、取关数就按它统计，不看点的是哪个按钮），通过事件交给内容脚本。事件谁都能发，内容脚本收到后先过 `store.cleanRelations` 校验。纯函数 `collectRelations` / `collectViews` / `collectFriendship` 有单元测试。
- `src/content.js`：内容脚本主体。X 页面的选择器全部放在文件开头的 `SEL` 里，用 `data-testid`。X 经常改页面结构，坏了先查这里。
- `src/lib/posts.js`：找帖子。页面上有 X 旧版的 `article[data-testid="tweet"]` 时只认它（和 0.7.0 一样）；没有时从帖子的「带时间的 /status/ 链接」往上找容器。内容脚本里不要再直接用 `closest(...)` 找帖子，用 `postOf` / `findPosts`。
- `src/lib/store.js`：存储层，见下一节。
- `src/lib/similarity.js`：重复回复的相似度计算。`src/lib/i18n.js`：中英文文案。
- `src/popup/`：工具栏弹窗（近 7 天统计）。`src/options/`：设置页（含导出、导入、清空）。

## 存储

- AI 密钥单独保存在 `xh:aiKey`，绑定接口地址，不属于 `store.PARTS`，内容脚本不读取。导出不含密钥，导入不覆盖密钥且关闭 AI，清空数据一并删除密钥。

- 每个顶层部分单独一个键：`xh:settings`、`xh:people`、`xh:sent`、`xh:days`、`xh:rel`、`xh:relMeta`、`xh:replied`、`xh:inSeen`、`xh:pace`、`xh:keys`、`xh:notes`、`xh:mine`（以 `store.js` 的 `PARTS` 为准）。版本号在 `xh:v`（当前是 6）。v1 时全部放在一个 `xh` 键里，`store.js` 第一次读写时会自动迁移。
- 写入用 `store.update([要改的部分], fn)`，只读写声明过的部分。fn 碰到没声明的部分会直接报错，所以加新逻辑时把用到的部分都列上。不要为了省事退回 `store.update(fn)` 全量写：在线计时每 15 秒写一次，`rel` 最多 3 万条，全量写会拖慢 X 页面。
- 改数据结构时：`DEFAULTS` 里加默认值；需要转换老数据就把 `VERSION` 加 1，在 `migrate()` 里写迁移，并在 `test/store.test.js` 里加迁移测试。不能让老用户丢数据。导出文件是完整的状态对象，`replaceAll` 要能导入旧版本导出的文件。
- 数据会越来越多的功能（`rel`、`people`、`sent`、计划中的想法列表）以后要搬进 IndexedDB。IndexedDB 必须在扩展自己的环境里打开（后台 service worker），不能在内容脚本里打开：那样数据库属于 x.com，X 的代码能读到，也能清掉。

## 测试

```sh
npm test                                   # 单元测试（node --test）
CHROMIUM=/usr/bin/chromium npm run e2e     # 在真实 Chromium 里加载扩展，跑假时间线，不碰真实的 X
```

提交前两样都要过。改了 X 页面的选择器，要同步更新 `test/fixtures/` 里的假页面。

`npm run e2e` 把全部场景按五种页面布局各跑一遍（最多 3 个并行，`XH_CONCURRENCY` 可改）：`old` 是 X 旧版，`a` 去掉 article 上的 `data-testid`，`b` 帖子换成放在 `cellInnerDiv` 里的普通 div，`c` 普通 div、没有列表格子、帖子里的 `data-testid` 也去掉（测试改从 `data-e2e` 找，扩展不读它）。`modern` 是 X 的新版页面（帖子链接没有 `<time>`、回复框是 `<textarea>`、按钮没有 `data-testid`、接口用新字段，由 `test/modern-x.mjs` 从旧假页面转换）。只跑一种：`XH_LAYOUT=c CHROMIUM=/usr/bin/chromium node test/e2e.mjs`。假页面里找帖子内元素用 `E2E.q("like")`，测试代码里用 `T("like")`，这样每种布局都能找到。

测试里的断言一律从 `test/safe-assert.mjs` 引入，不要直接用 `node:assert`：带 Playwright 元素句柄的断言失败时会把内存吃光（2026-11-26 把整台机器的内存和交换区用完，终端被系统杀掉）。`test/safe-assert.test.js` 会检查这一点。跑 e2e 时给它套上内存上限，例如 `systemd-run --user --scope -q -p MemoryMax=6G -p MemorySwapMax=0 npm run e2e`。

## 发版

- 版本号在 `manifest.json`。扩展名字也在 `_locales/` 的 `name`（品牌在前加功能词，75 字符内，理由见 `docs/store-listing.md`）。商店描述在 `_locales/en/messages.json` 和 `_locales/zh_CN/messages.json`，中英文都要有，各不超过 132 字符，来源是 `brand/brand.yaml` 的 `bios.chrome_web_store`。提交信息用 `vX.Y.Z: 改了什么` 的格式。
- 用户界面上的功能有变化时，同步更新 README 的功能列表（英文）和「中文说明」一节。
- 公开仓库是 `jackxlabs/xhandy`（remote `public`），日常开发推 `origin`（私有）。Jack 说可以发布时才推 `public`。
- 发布给用户：`npm run pack` 从 HEAD 打出 `dist/xhandy-<版本>.zip`（只含扩展需要的文件），然后在公开仓库建 Release 并附上这个 zip：`gh release create v<版本> dist/xhandy-<版本>.zip -R jackxlabs/xhandy --notes-file <说明>`。说明用 `scripts/release-notes.sh <版本> "<中文更新>" "<英文更新>"` 从 `docs/release-template.md` 生成：下载页（releases/latest）是分享出去的链接，每个版本的说明都要带完整的安装、更新和使用方法，不能只写改了什么。功能或快捷键变了，同步改模板。README 的安装说明先推荐商店，解压安装指向 Releases；解压版的下载次数从 Release 附件统计。
- 商店（2026-11-09 起已上架）：`npm run cws -- status` 查商店现状（只读），`npm run cws -- upload` 上传 `dist/xhandy-<版本>-store.zip`，`npm run cws -- publish` 提交审核、过审后自动发布。用的是 hq 共用的 Google 服务账号，ID 和密钥路径在 `.env`（已忽略，变量见 `scripts/cws.mjs` 开头）。上传和提交会公开给所有用户；2026-12-07 起由代理自己做，不用先问，做完在交接文件里记一笔（原规矩是每次先问 Jack）。推公开仓库 `public` 由代理自己决定；GitHub Release 要用 Jack 的 gh 账号，能跑就自己跑，跑不了再请 Jack（2026-12-07 起）。商店介绍文字和截图仍在开发者后台改。
- 改了云端请求（`src/lib/ai.js` 的 `cloudBody`、`cloudAboutBody`、`prefs`、`AVOID` 或各项上限），打包前在服务端仓库（xhandy-web）跑契约测试：`XHELPER_DIR=<这个工作树的绝对路径> pnpm exec vitest run --config vitest.config.node.ts src/product/extension-contract.node.test.ts`。它用这里的代码拼出各种最长、最怪的请求，逐个用服务端的校验检查，挂了就是用户会收到 400。改了备注或同步（`src/lib/store.js` 的 `cleanNote`、`src/lib/sync.js`），同样跑服务端的 `src/server/sync/extension-contract.node.test.ts`。
- 本地以「加载已解压的扩展程序」安装。扩展 ID 由文件夹路径决定，搬目录会换 ID，原来的数据就读不到了。要搬的话先在设置页导出，搬完再导入。
