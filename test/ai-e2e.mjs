import { createServer } from 'node:http';
import { strict as assert } from './safe-assert.mjs';
import { evalUntil } from './poll.mjs';
import { focusPost } from './modern-x.mjs';

// Opens the reply box for post #id the way X lets a user in this e2e layout (see test/e2e.mjs): X's reply button, or,
// in layout c where the button carries no mark Xhandy reads, X's own r shortcut on the focused post.
export async function openReply(page, layout, id) {
  if (layout === 'c') { await page.focus('#' + id); await page.keyboard.press('r'); }
  else if (layout === 'modern') await page.click(`#${id} [data-e2e="reply"]`);
  else await page.click(`#${id} [data-testid="reply"]`);
}

// Real HTTP server: requests come from the extension worker, never Playwright route mocks.
export async function aiE2e(ctx, extId, step, layout) {
  let calls = 0, lastBody, statusCode = 200;
  const aboutBrief = 'Builds small solar monitoring tools and writes short, plain notes about batteries and inverters.';
  const candidates = ['Solar storage could shift that noon surplus into the evening.', 'How much demand can shift to the hours with the most sunshine?', 'Matching flexible loads to solar output seems worth testing.'];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      calls++; lastBody = JSON.parse(body);
      res.writeHead(statusCode, { 'Content-Type': 'application/json' });
      // The About me request has its own prompt and gets one plain-text brief.
      const brief = lastBody.messages?.[0]?.content?.includes('ghostwriter brief');
      res.end(JSON.stringify({ choices: [{ message: { content: brief ? aboutBrief : JSON.stringify(candidates) } }] }));
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  let options, page;
  const isModern = layout === 'modern';
  const editor = isModern ? 'form textarea[aria-multiline="true"]' : '[data-testid="tweetTextarea_0"][contenteditable="true"]';
  const editorText = (p = page) => isModern ? p.locator(editor).inputValue() : p.locator(editor).innerText();
  const replyTo = (id) => openReply(page, layout, id);
  const setButton = (on) => options.evaluate(on => XH.store.update(['settings'], s => { s.settings.aiButton = on; }), on);
  // Where the editor, our button and the avatar are inside one composer (scope), in page pixels.
  const geometry = (p, scope) => p.evaluate(({ scope, isModern }) => {
    const root = document.querySelector(scope);
    if (!root) throw new Error(`geometry(${scope}): composer root not found`);
    const chip = root.querySelector('.xh-ai-draft');
    const rect = el => el ? el.getBoundingClientRect().toJSON() : null;
    const form = root.matches('form') ? root : root.querySelector('form');
    let ta = null;
    if (isModern) {
      // Missing composer form/textarea must fail the step instead of silently passing inTextarea: false.
      if (!form) throw new Error(`geometry(${scope}): modern composer <form> not found`);
      ta = form.querySelector('textarea[aria-multiline="true"]');
      if (!ta) throw new Error(`geometry(${scope}): modern composer textarea not found`);
    }
    const boxEl = isModern ? ta : root.querySelector('[contenteditable="true"]');
    const sendSel = isModern ? 'button[data-slot="xds-button"]' : '[data-testid^="tweetButton"]';
    const box = rect(boxEl), chipRect = rect(chip);
    const overlaps = (a, b) => !!(a && b && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1);
    return { box, avatar: rect(root.querySelector('.cmp-av')), chip: chipRect, send: rect(root.querySelector(sendSel)),
      toolbar: !!chip?.closest('.cmp-tools'), afterIcons: !!chip?.previousElementSibling?.matches('nav'),
      inTextarea: isModern ? !!(chip && (ta.contains(chip) || overlaps(chipRect, box))) : !!chip?.closest('[data-testid^="tweetTextarea_"]') };
  }, { scope, isModern });
  // The button mounts without changing the editor's width, and sits below the editor and the avatar, never beside them.
  async function mountsBesideNothing(p, scope) {
    await setButton(false); await p.waitForSelector(`${scope} .xh-ai-draft`, { state: 'detached' });
    const off = await geometry(p, scope);
    await setButton(true); await p.waitForSelector(`${scope} .xh-ai-draft`);
    const on = await geometry(p, scope);
    assert.ok(Math.abs(on.box.width - off.box.width) <= 2, `editor width ${off.box.width} -> ${on.box.width}`);
    assert.ok(on.box.width > 400, `editor keeps the column's width (${on.box.width})`);
    assert.ok(on.chip.top >= on.box.bottom - 1 && on.chip.top >= on.avatar.bottom - 1, 'button is below the editor and the avatar');
    assert.ok(on.chip.height >= 26 && on.chip.height <= 32, `button is ${on.chip.height}px high`);
    assert.equal(on.inTextarea, false);
    return on;
  }
  try {
    options = await ctx.newPage();
    page = await ctx.newPage();
    await options.goto(`chrome-extension://${extId}/src/options/options.html#ai`);
    const backup = await options.evaluate(() => chrome.storage.local.get(['xh:settings', 'xh:aiKey', 'xh:relMeta']));
    try {
      await page.goto('https://x.com/home');
      await page.waitForSelector('.xh-badge');
      await step('options: "Turn on AI" is a switch like the AI button one, "off by default" under it, and it waits for Apply', async () => {
        const look = id => options.evaluate(id => {
          const el = document.getElementById(id), row = el.closest('.switch-row'), cs = getComputedStyle(el);
          return { role: el.getAttribute('role'), row: !!row, width: cs.width, height: cs.height, radius: cs.borderRadius, appearance: cs.appearance,
            title: row?.querySelector('.switch-title')?.textContent, desc: row?.querySelector('.switch-desc')?.textContent };
        }, id);
        const [on, button] = [await look('aiEnabled'), await look('aiButton')];
        assert.deepEqual({ ...on, title: 0, desc: 0 }, { ...button, title: 0, desc: 0 }, 'same switch look');
        assert.equal(on.title, 'Turn on AI');
        assert.ok(on.desc.startsWith('Off by default.') && on.desc.includes('Apply AI settings / grant access'), on.desc);
        assert.equal(await options.isChecked('#aiEnabled'), false, 'off by default');
        // Clicking the title flips the switch (it is the switch's label) but nothing is saved before Apply.
        await options.click('#sec-ai .switch-row:has(#aiEnabled) .switch-title');
        assert.equal(await options.isChecked('#aiEnabled'), true);
        assert.equal((await options.evaluate(async () => (await chrome.storage.local.get('xh:settings'))['xh:settings']?.aiEnabled)) === true, false, 'not saved without Apply');
        await options.reload(); await options.waitForSelector('#aiEnabled');
        assert.equal(await options.isChecked('#aiEnabled'), false);
      });
      await step('AI setup is opt-in and requests only its local provider origin', async () => {
        await options.waitForSelector('#aiSourceCloud:checked');
        assert.equal(await options.locator('#aiOwnFields').isVisible(), false);
        await options.check('#aiSourceOwn');
        assert.equal(await options.locator('#aiOwnFields').isVisible(), true);
        await options.selectOption('#aiProvider', 'custom');
        await options.fill('#aiBase', `http://127.0.0.1:${server.address().port}/v1`);
        await options.fill('#aiModel', 'fixture'); await options.fill('#aiKey', 'fake-e2e-key');
        assert.equal(calls, 0);
        await options.check('#aiEnabled'); await options.click('#aiSave');
        await options.waitForFunction(() => document.querySelector('#aiStatus').textContent === 'AI settings saved.');
        await replyTo('fresh');
        await page.waitForSelector('.xh-ai-draft');
        assert.equal(calls, 0, 'enabling never generates');
        assert.equal(await options.evaluate(() => chrome.permissions.contains({ origins: ['http://127.0.0.1/*'] })), true);
        assert.equal(await options.evaluate(() => chrome.permissions.contains({ origins: ['https://api.openai.com/*'] })), false);
      });
      await step('AI connection test uses a tiny synthetic request', async () => {
        await options.click('#aiTest');
        await options.waitForFunction(() => document.querySelector('#aiStatus').textContent === 'Connection successful.');
        assert.equal(lastBody.messages[1].content, 'Connection test.');
      });
      await step('AI candidates do not insert before selection, then insert without clicking or sending on X', async () => {
        await page.evaluate((modern) => {
          window.aiUntrustedClicks = 0; window.aiSends = 0; window.aiNativeInputs = 0;
          const boxSel = modern ? 'textarea[aria-multiline="true"]' : '[contenteditable="true"]';
          const sendSel = modern ? 'button[data-slot="xds-button"]' : '[data-testid="tweetButton"]';
          document.addEventListener('input', e => { if (e.isTrusted && e.target.matches(boxSel)) window.aiNativeInputs++; });
          document.addEventListener('click', e => { if (!e.isTrusted) window.aiUntrustedClicks++; if (e.target.closest(sendSel)) window.aiSends++; }, true);
        }, isModern);
        await page.fill(editor, ''); await replyTo('fresh');
        await page.click('.xh-ai-draft'); await page.waitForSelector('.xh-ai-candidate');
        assert.equal(await page.locator('.xh-ai-candidate').count(), 3);
        assert.equal(await editorText(), '');
        const payload = JSON.parse(lastBody.messages[1].content);
        assert.equal(payload.originalPost.handle, 'alice'); assert.equal(payload.originalPost.text, 'fresh post');
        const inputsBefore = await page.evaluate(() => window.aiNativeInputs);
        await page.locator('.xh-ai-candidate').first().click();
        assert.equal(await editorText(), candidates[0]);
        assert.ok(await page.evaluate(n => window.aiNativeInputs > n, inputsBefore), 'native insertText input reaches editor');
        assert.deepEqual(await page.evaluate(() => [window.aiUntrustedClicks, window.aiSends]), [0, 0]);
        await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
        assert.equal(await editorText(), '', 'candidate insertion preserves native undo');
      });
      await step('AI reply draft reads the post focused with X\'s r shortcut', async () => {
        await page.fill(editor, ''); await focusPost(page, layout, 'old'); await page.keyboard.press('r');
        await page.keyboard.press('Alt+KeyG'); await page.waitForSelector('.xh-ai-candidate');
        const payload = JSON.parse(lastBody.messages[1].content);
        assert.equal(payload.originalPost.handle, 'bob'); assert.equal(payload.originalPost.text, 'old post');
        assert.equal(await editorText(), '');
        await page.keyboard.press('Escape');
        await replyTo('fresh');
      });
      await step('AI Esc dismisses, stale candidates preserve edits, and Alt+G opens candidates', async () => {
        await page.fill(editor, ''); await page.focus(editor); await page.keyboard.press('Alt+KeyG');
        await page.waitForSelector('.xh-ai-candidate'); await page.keyboard.press('Escape');
        assert.equal(await page.locator('.xh-ai-panel:popover-open').count(), 0);
        assert.equal(await editorText(), '');
        await page.keyboard.press('Alt+KeyG'); await page.waitForSelector('.xh-ai-candidate');
        // Change without clicking outside, so the popover remains open, simulating an async editor update.
        await page.locator(editor).evaluate((el, modern) => { if (modern) el.value = 'My newer draft'; else el.textContent = 'My newer draft'; }, isModern);
        await page.locator('.xh-ai-candidate').first().click();
        assert.equal(await editorText(), 'My newer draft');
        await page.keyboard.press('Escape');
      });
      await step('AI button: one chip in the reply dialog\'s toolbar after the icons; the editor keeps its width', async () => {
        assert.equal(await page.evaluate(() => document.querySelector('#composer').getBoundingClientRect().width), 600);
        const on = await mountsBesideNothing(page, '#composer');
        assert.deepEqual([on.toolbar, on.afterIcons], [true, true], 'in the toolbar row, right after the icons');
        assert.equal(await page.locator('#composer .xh-ai-draft').innerText(), 'AI draft');
        assert.equal(await page.locator('#composer .xh-ai-draft').getAttribute('aria-label'), 'AI draft (Alt+G)');
        assert.equal(await page.locator('#composer .xh-ai-draft').getAttribute('aria-keyshortcuts'), 'Alt+G');
        assert.equal(await page.locator('.xh-ai-panel').count(), 0, 'the panel is in the page only while open');
      });
      await step('AI button and Alt+G stay out of the home new-post composer', async () => {
        const hp = await ctx.newPage();
        try {
          await hp.goto('https://x.com/home?composer=home');
          await hp.waitForSelector('.xh-badge');
          const homeBox = isModern
            ? '#home-composer textarea[aria-multiline="true"]'
            : '#home-composer [data-testid="tweetTextarea_0"][contenteditable="true"]';
          await hp.waitForSelector(homeBox);
          assert.equal(await hp.locator(homeBox).getAttribute(isModern ? 'placeholder' : 'data-placeholder'), "What's happening?");
          assert.equal(await hp.locator('#home-composer .cmp-tools input[type="file"]').count(), 1);
          await hp.waitForTimeout(500);
          assert.equal(await hp.locator('#home-composer .xh-ai-draft').count(), 0, 'no AI button in home composer');
          const callsBefore = calls;
          await hp.evaluate(() => {
            window.__altGPrevented = null;
            document.addEventListener('keydown', e => { if (e.altKey && e.code === 'KeyG') window.__altGPrevented = e.defaultPrevented; });
          });
          await hp.focus(homeBox);
          await hp.keyboard.press('Alt+KeyG');
          await hp.waitForTimeout(400);
          assert.equal(await hp.locator('.xh-ai-panel:popover-open').count(), 0, 'Alt+G opens no panel in home composer');
          assert.equal(calls, callsBefore, 'Alt+G makes no AI request from home composer');
          assert.equal(await hp.evaluate(() => window.__altGPrevented), false, 'Alt+G does not call preventDefault in home composer');
          // Even when a reply dialog is also active on the page, Alt+G focused in the home composer still does nothing.
          await openReply(hp, layout, 'fresh');
          await hp.waitForSelector('#composer .xh-ai-draft');
          await hp.focus(homeBox);
          await hp.keyboard.press('Alt+KeyG');
          await hp.waitForTimeout(400);
          assert.equal(await hp.locator('.xh-ai-panel:popover-open').count(), 0, 'Alt+G in home composer does not open reply dialog panel');
          assert.equal(calls, callsBefore);
          assert.equal(await hp.evaluate(() => window.__altGPrevented), false);
          assert.equal(await hp.locator('#home-composer .xh-ai-draft').count(), 0);
        } finally { await hp.close(); }
      });
      await step('AI button stays out of a quote dialog and appears in a reply dialog only after replying', async () => {
        const qp = await ctx.newPage();
        try {
          await qp.goto('https://x.com/home');
          await qp.waitForSelector('.xh-badge');
          await qp.waitForTimeout(500);
          assert.equal(await qp.locator('#composer .xh-ai-draft').count(), 0, 'no AI button in dialog before reply');
          // Simulate Repost > Quote (not a reply control): opens #quote-composer with a quoted-post card inside.
          const repostSel = layout === 'c' || isModern ? '#fresh [data-e2e="retweet"]' : '#fresh [data-testid="retweet"]';
          await qp.click(repostSel);
          await qp.click('#mi-quote');
          const quoteBox = isModern
            ? '#quote-composer textarea[aria-multiline="true"]'
            : '#quote-composer [data-testid="tweetTextarea_0"][contenteditable="true"]';
          await qp.waitForSelector(quoteBox);
          await qp.waitForSelector('#quote-composer #quoted-in-dialog');
          const quoteUrl = new URL(qp.url());
          assert.equal(quoteUrl.pathname, '/compose/post', 'quote dialog changes address to /compose/post');
          assert.equal(quoteUrl.searchParams.has('in_reply_to'), false, 'quote dialog URL has no in_reply_to');
          await qp.waitForTimeout(500);
          assert.equal(await qp.locator('#quote-composer .xh-ai-draft').count(), 0, 'no AI button in quote dialog');
          const callsBefore = calls;
          await qp.evaluate(() => {
            window.__altGPrevented = null;
            document.addEventListener('keydown', e => { if (e.altKey && e.code === 'KeyG') window.__altGPrevented = e.defaultPrevented; });
          });
          await qp.focus(quoteBox);
          await qp.keyboard.press('Alt+KeyG');
          await qp.waitForTimeout(400);
          assert.equal(await qp.locator('.xh-ai-panel:popover-open').count(), 0, 'Alt+G opens no panel in quote dialog');
          assert.equal(calls, callsBefore);
          assert.equal(await qp.evaluate(() => window.__altGPrevented), false);
          // Closing the quote dialog goes back; after replying, the button appears in the reply dialog.
          await qp.click('#quote-close');
          await qp.waitForFunction(() => location.pathname === '/home');
          await openReply(qp, layout, 'fresh');
          await qp.waitForSelector('#composer .xh-ai-draft');
          assert.equal(await qp.locator('#composer .xh-ai-draft').count(), 1, 'AI button appears in reply dialog after reply');
          // Opening a quote dialog right after a reply click (< 5 s) must still get no AI button.
          await qp.click(repostSel);
          await qp.click('#mi-quote');
          await qp.waitForSelector(quoteBox);
          await qp.waitForTimeout(500);
          assert.equal(await qp.locator('#quote-composer .xh-ai-draft').count(), 0, 'no AI button in quote dialog opened right after a reply click');
          await qp.click('#quote-close');
          await qp.waitForFunction(() => location.pathname === '/home');
        } finally { await qp.close(); }
      });
      await step('reply dialog opened via reply click after route change shows the button and sends parent post text', async () => {
        const rp = await ctx.newPage();
        try {
          await rp.goto('https://x.com/home');
          await rp.waitForSelector('.xh-badge');
          assert.equal(new URL(rp.url()).pathname, '/home');
          await openReply(rp, layout, 'fresh');
          const opened = new URL(rp.url());
          assert.equal(opened.pathname, '/compose/post', 'opening reply changes address to /compose/post');
          if (isModern) assert.ok(opened.searchParams.get('in_reply_to'), 'modern reply URL carries in_reply_to');
          else assert.equal(opened.searchParams.has('in_reply_to'), false, 'older layout reply URL has no in_reply_to');
          await rp.waitForSelector('#composer .xh-ai-draft');
          const callsBefore = calls;
          await rp.click('#composer .xh-ai-draft');
          await rp.waitForSelector('.xh-ai-candidate');
          assert.equal(calls, callsBefore + 1, 'fake AI server recorded the draft request');
          const payload = JSON.parse(lastBody.messages[1].content);
          assert.equal(payload.originalPost.handle, 'alice');
          assert.equal(payload.originalPost.text, 'fresh post');
          await rp.keyboard.press('Escape');
          await rp.click('#composer-close');
          await rp.waitForFunction(() => location.pathname === '/home');
          await rp.waitForSelector('#composer .xh-ai-draft', { state: 'detached' });
        } finally { await rp.close(); }
      });
      await step('AI button on a status page\'s inline reply box: its own row under the editor, then the toolbar once X shows it', async () => {
        const sp = await ctx.newPage();
        try {
          await sp.goto('https://x.com/alice/status/111');
          await sp.waitForSelector('#inline-reply .xh-ai-draft');
          const collapsed = await mountsBesideNothing(sp, '#inline-reply');
          assert.equal(collapsed.toolbar, false);
          // At the end of its own row, ending just before where Reply is (8px gap), the place it takes in the toolbar.
          const beforeReply = g => Math.abs(g.chip.right - (g.send.left - 8)) <= 3;
          assert.ok(beforeReply(collapsed), `collapsed: ends just before Reply (${collapsed.chip.right} vs Reply at ${collapsed.send.left})`);
          const shot = async name => { if (process.env.SHOTS) await sp.screenshot({ path: `${process.env.SHOTS}/ai-inline-${layout}-${name}.png`, clip: { x: 340, y: 0, width: 600, height: 420 } }); };
          await shot('collapsed-light');
          // Right to left the button is at the inline end too: on the left, just after Reply.
          await sp.evaluate(() => { document.documentElement.dir = 'rtl'; });
          const rtl = await mountsBesideNothing(sp, '#inline-reply');
          assert.ok(Math.abs(rtl.chip.left - (rtl.send.right + 8)) <= 3, `rtl: starts just after Reply (${rtl.chip.left} vs Reply at ${rtl.send.right})`);
          await shot('collapsed-rtl');
          await sp.evaluate(() => { document.documentElement.dir = ''; });
          assert.ok(beforeReply(await mountsBesideNothing(sp, '#inline-reply')), 'back to left to right');
          await sp.focus(editor);
          await sp.waitForSelector('#inline-reply .cmp-tools .xh-ai-draft');
          const open = await mountsBesideNothing(sp, '#inline-reply');
          assert.deepEqual([open.toolbar, open.afterIcons], [true, true]);
          assert.ok(beforeReply(open), `toolbar: next to Reply (${open.chip.right} vs Reply at ${open.send.left})`);
          assert.ok(Math.abs(open.chip.left - collapsed.chip.left) <= 3, `opening the box moves the button only down (left ${collapsed.chip.left} -> ${open.chip.left})`);
          await shot('toolbar-light');
          await sp.click('#inline-reply .xh-ai-draft'); await sp.waitForSelector('.xh-ai-candidate');
          const payload = JSON.parse(lastBody.messages[1].content);
          assert.equal(payload.originalPost.text, 'focal post text');
          assert.equal(await editorText(sp), '');
          await shot('panel-light');
          await sp.keyboard.press('Escape');
          if (process.env.SHOTS) {
            await sp.evaluate(() => document.body.classList.add('dark'));
            await sp.waitForFunction(() => document.documentElement.dataset.xhTheme === 'dark', null, { timeout: 7000 });
            await shot('toolbar-dark');
            await sp.click('#inline-reply .xh-ai-draft'); await sp.waitForSelector('.xh-ai-candidate');
            await shot('panel-dark');
            await sp.keyboard.press('Escape');
            await sp.reload(); await sp.waitForSelector('#inline-reply .xh-ai-draft');
            await sp.evaluate(() => document.body.classList.add('dark'));
            await sp.waitForFunction(() => document.documentElement.dataset.xhTheme === 'dark', null, { timeout: 7000 });
            await shot('collapsed-dark');
          }
        } finally { await sp.close(); }
      });
      // X's composer is a Draft.js editor: what X sends is Draft's state, read here from the fixture's React state.
      await step('AI drafts reach the editor state of a real Draft.js reply box: exactly the picked draft, once; Reply turns on; typing goes on', async () => {
        const dp = await ctx.newPage();
        const errors = []; dp.on('pageerror', e => errors.push(e.message));
        const box = '#inline-reply [data-testid="tweetTextarea_0"]';
        const draft = () => dp.evaluate(() => ({ text: E2E_DRAFT.state.getCurrentContent().getPlainText(), shown: document.querySelector('[data-testid="tweetTextarea_0"]')?.innerText,
          placeholder: !!document.querySelector('.public-DraftEditorPlaceholder-root'), reply: document.querySelector('[data-testid="tweetButtonInline"]')?.disabled === false,
          focused: !!document.activeElement?.closest('[data-testid="tweetTextarea_0"]'), open: !!document.querySelector('.xh-ai-panel:popover-open') }));
        // What a person sees and what X would send agree, the placeholder is gone, Reply is on, the panel closed and the
        // caret is back in the editor.
        const holds = async (text, why) => {
          await dp.waitForFunction(t => E2E_DRAFT.state.getCurrentContent().getPlainText() === t && !document.querySelector('.xh-ai-panel:popover-open'), text, { timeout: 3000 }).catch(() => {});
          assert.deepEqual(await draft(), { text, shown: text, placeholder: false, reply: true, focused: true, open: false }, why);
        };
        // Each case starts from a freshly loaded box (deleting text natively in Draft.js leaves stray nodes behind),
        // after checking the page before it saw no click or send from the extension.
        let loaded = false;
        const fresh = async () => {
          if (loaded) assert.deepEqual(await dp.evaluate(() => [window.aiUntrustedClicks, window.aiSends]), [0, 0], 'never clicks or sends');
          await dp.goto('https://x.com/alice/status/444');
          await dp.waitForSelector('#inline-reply .xh-ai-draft');
          await dp.evaluate(() => {
            window.aiUntrustedClicks = 0; window.aiSends = 0;
            document.addEventListener('click', e => { if (!e.isTrusted) window.aiUntrustedClicks++; if (e.target.closest('[data-testid="tweetButtonInline"]')) window.aiSends++; }, true);
          });
          loaded = true;
        };
        const clear = async () => { await fresh(); await dp.click(box); };
        // What the user sees after a pick: the picked draft marked, the result right under it and in view, and the
        // exact draft on the clipboard (recorded by test/fixtures/clipboard-shim.js).
        const picked = () => dp.evaluate(() => {
          const all = [...document.querySelectorAll('.xh-ai-candidate')], marked = all.filter(c => c.getAttribute('aria-current') === 'true');
          const note = document.querySelector('.xh-ai-note'), r = note?.getBoundingClientRect(), p = document.querySelector('.xh-ai-panel').getBoundingClientRect();
          const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { marked: marked.map(c => all.indexOf(c)), under: !!note && marked[0]?.nextElementSibling === note, seen: !!hit && note.contains(hit) && r.top >= p.top && r.bottom <= p.bottom,
            text: note?.querySelector('p').textContent, copied: document.documentElement.dataset.e2eCopied ?? null };
        });
        // mode: what test/fixtures/clipboard-shim.js does to the Clipboard API for this pick.
        const pickAndPaste = async (n, before = '', mode = '') => {
          await dp.evaluate(m => { document.documentElement.dataset.e2eClipboard = m; delete document.documentElement.dataset.e2eCopied; }, mode);
          await dp.locator('.xh-ai-candidate').nth(n).click();
          await dp.waitForFunction(() => document.querySelector('.xh-ai-note'));
          assert.deepEqual(await picked(), { marked: [n], under: true, seen: true, text: 'Copied. Press Ctrl+V in the reply box to paste it, then review and send it yourself.', copied: candidates[n] }, `pick (${mode || 'Clipboard API'})`);
          assert.equal((await draft()).text, before, 'the editor is unchanged until the user pastes');
          if (process.env.SHOTS) await dp.screenshot({ path: `${process.env.SHOTS}/ai-draft-${layout}-picked-${mode || 'api'}.png` });
          await dp.keyboard.press('Control+v');
        };
        try {
          await fresh();
          assert.deepEqual(await draft(), { text: '', shown: '\n', placeholder: true, reply: false, focused: false, open: false });
          // Empty box: the user's own paste puts the second draft in.
          await dp.click('#inline-reply .xh-ai-draft'); await dp.waitForSelector('.xh-ai-candidate');
          assert.equal(await dp.locator('.xh-ai-candidate').count(), 3);
          assert.equal(JSON.parse(lastBody.messages[1].content).originalPost.text, 'draft focal post', 'the post reaches the request');
          await pickAndPaste(1);
          await holds(candidates[1], 'one pick, one copy of the picked draft');
          await dp.keyboard.type(' Yes.');
          assert.equal((await draft()).text, candidates[1] + ' Yes.', 'typing right after goes on in X\'s state');
          // A one-line rewrite is replaced in place, once.
          await clear(); await dp.keyboard.type('My own draft here');
          await dp.click('#inline-reply .xh-ai-draft'); await dp.click('.xh-ai-rewrite[data-action="polish"]'); await dp.waitForSelector('.xh-ai-candidate');
          await dp.locator('.xh-ai-candidate').first().click();
          await holds(candidates[0], 'a one-line rewrite replaces the text once');
          await dp.keyboard.type('!');
          assert.equal((await draft()).text, candidates[0] + '!');
          // A reply draft added after text of the user's own goes in at the caret.
          await clear(); await dp.keyboard.type('Agreed. ');
          await dp.click('#inline-reply .xh-ai-draft'); await dp.click('.xh-ai-regenerate'); await dp.waitForSelector('.xh-ai-candidate');
          await dp.locator('.xh-ai-candidate').nth(2).click();
          await holds('Agreed. ' + candidates[2], 'added at the caret after the user\'s text');
          // A rewrite of several lines is pasted by the user over the selected text: once, nothing left over.
          await clear(); await dp.keyboard.type('line one'); await dp.keyboard.press('Enter'); await dp.keyboard.type('line two');
          await dp.click('#inline-reply .xh-ai-draft'); await dp.click('.xh-ai-rewrite[data-action="shorten"]'); await dp.waitForSelector('.xh-ai-candidate');
          await pickAndPaste(2, 'line one\nline two');
          await holds(candidates[2], 'a rewrite across lines replaces all of them once');
          // A draft of two lines into a one-line text is pasted too: a native line break splits the line under Draft.
          const kept = candidates[1]; candidates[1] = 'First line\nSecond line';
          try {
            await clear(); await dp.keyboard.type('hello');
            await dp.click('#inline-reply .xh-ai-draft'); await dp.click('.xh-ai-rewrite[data-action="polish"]'); await dp.waitForSelector('.xh-ai-candidate');
            await pickAndPaste(1, 'hello');
            await holds('First line\nSecond line', 'a two-line draft keeps both lines in X\'s state');
          } finally { candidates[1] = kept; }
          // Alt+G from the empty box; Esc first closes the panel and gives the caret back.
          await clear(); await dp.keyboard.press('Alt+KeyG'); await dp.waitForSelector('.xh-ai-candidate');
          await dp.keyboard.press('Escape');
          assert.deepEqual(await draft(), { text: '', shown: '\n', placeholder: true, reply: false, focused: true, open: false }, 'Esc closes and returns focus');
          await dp.keyboard.press('Alt+KeyG'); await dp.waitForSelector('.xh-ai-candidate');
          await pickAndPaste(0);
          await holds(candidates[0], 'Alt+G then a pick');
          // The Clipboard API refused (as a page or the browser can) or missing: the older copy does it, the caret is back
          // in the editor with the text to replace selected, and the user's paste puts the draft in.
          for (const mode of ['reject', 'missing']) {
            await fresh(); await dp.click('#inline-reply .xh-ai-draft'); await dp.waitForSelector('.xh-ai-candidate');
            await pickAndPaste(2, '', mode);
            await holds(candidates[2], `clipboard ${mode}: legacy copy, then the user's paste`);
            await clear(); await dp.keyboard.type('line one'); await dp.keyboard.press('Enter'); await dp.keyboard.type('line two');
            await dp.click('#inline-reply .xh-ai-draft'); await dp.click('.xh-ai-rewrite[data-action="shorten"]'); await dp.waitForSelector('.xh-ai-candidate');
            await pickAndPaste(1, 'line one\nline two', mode);
            await holds(candidates[1], `clipboard ${mode}: a rewrite across lines is replaced once`);
          }
          // X re-renders its composer when the box gets focus; if that takes the panel out of the page, the pick's result
          // still shows: the panel is put back, with the note under the picked draft.
          // With the Clipboard API refused too, the older copy still copies the draft, never the editor's selected text.
          const dropPanel = () => dp.evaluate(() => document.addEventListener('focusin', e => { if (e.target.closest('[data-testid="tweetTextarea_0"]')) document.querySelector('.xh-ai-panel')?.remove(); }, { once: true, capture: true }));
          for (const mode of ['', 'reject']) {
            await fresh(); await dp.click('#inline-reply .xh-ai-draft'); await dp.waitForSelector('.xh-ai-candidate');
            await dropPanel(); await pickAndPaste(0, '', mode);
            await holds(candidates[0], `panel taken out by a re-render (${mode || 'Clipboard API'}): shown again, then the paste`);
          }
          await clear(); await dp.keyboard.type('line one'); await dp.keyboard.press('Enter'); await dp.keyboard.type('line two');
          await dp.click('#inline-reply .xh-ai-draft'); await dp.click('.xh-ai-rewrite[data-action="shorten"]'); await dp.waitForSelector('.xh-ai-candidate');
          await dp.evaluate(() => document.querySelector('[data-testid="tweetTextarea_0"]').blur());
          await dropPanel(); await pickAndPaste(2, 'line one\nline two', 'reject');
          await holds(candidates[2], 'panel taken out during a rewrite: the draft is copied, not the old text');
          // Neither copy works: the draft is shown selected in a read-only field for the user's own Ctrl+C.
          await fresh(); await dp.click('#inline-reply .xh-ai-draft'); await dp.waitForSelector('.xh-ai-candidate');
          await dp.evaluate(() => { document.documentElement.dataset.e2eClipboard = 'reject nocopy'; delete document.documentElement.dataset.e2eCopied; });
          await dp.locator('.xh-ai-candidate').nth(1).click();
          await dp.waitForSelector('.xh-ai-note textarea');
          const manual = await picked();
          assert.deepEqual({ ...manual, copied: manual.copied }, { marked: [1], under: true, seen: true,
            text: 'Couldn\'t copy it for you. The draft is selected below: press Ctrl+C, then Ctrl+V in the reply box.', copied: null });
          assert.deepEqual(await dp.evaluate(() => { const f = document.querySelector('.xh-ai-note textarea');
            return { value: f.value, readOnly: f.readOnly, focused: document.activeElement === f, selected: f.value.slice(f.selectionStart, f.selectionEnd), label: f.getAttribute('aria-label') }; }),
          { value: candidates[1], readOnly: true, focused: true, selected: candidates[1], label: 'Chosen draft' });
          assert.equal((await draft()).text, '', 'nothing put in for the user');
          if (process.env.SHOTS) await dp.screenshot({ path: `${process.env.SHOTS}/ai-draft-${layout}-picked-manual.png` });
          await dp.keyboard.press('Control+c'); await dp.keyboard.press('Escape'); await dp.keyboard.press('Control+v');
          await holds(candidates[1], 'copied and pasted by the user');
          assert.deepEqual(errors, [], 'X\'s editor (React) never throws');
          assert.deepEqual(await dp.evaluate(() => [window.aiUntrustedClicks, window.aiSends]), [0, 0], 'never clicks or sends');
        } finally { await dp.close(); }
      });
      await step('AI reply to an English post asks for English by name, even when the style examples are Chinese', async () => {
        const before = await options.evaluate(() => chrome.storage.local.get(['xh:sent', 'xh:mine']));
        const sp = await ctx.newPage();
        try {
          await options.evaluate(async () => {
            const t = Date.now() - 60000, text = '这个角度很具体，我也遇到过类似的情况。';
            await chrome.storage.local.set({ 'xh:sent': [{ text, t, kind: 'reply', to: 'bob' }], 'xh:mine': { 990001: { k: 'r', t, v: 500, x: text, to: 'bob' } } });
          });
          await sp.goto('https://x.com/alice/status/111');
          await sp.waitForSelector('#inline-reply .xh-ai-draft');
          await sp.click('#inline-reply .xh-ai-draft'); await sp.waitForSelector('.xh-ai-candidate');
          const payload = JSON.parse(lastBody.messages[1].content);
          assert.equal(payload.originalPost.text, 'focal post text', 'the post under the inline reply box reaches the request');
          assert.deepEqual(payload.styleExamples, ['这个角度很具体，我也遇到过类似的情况。']);
          assert.equal(payload.language, 'English', 'output language "same as the post" is named from the post');
          assert.ok(lastBody.messages[0].content.includes("Style examples and the user's About me never decide the language") && lastBody.messages[0].content.includes('Write every draft in English.'));
        } finally {
          await sp.close();
          await options.evaluate(async b => { await chrome.storage.local.remove(['xh:sent', 'xh:mine']); await chrome.storage.local.set(b); }, before);
        }
      });
      await step('AI tone and language picked in the panel reach the request; rewrite buttons show only with text', async () => {
        await page.fill(editor, ''); await replyTo('fresh');
        await page.click('.xh-ai-draft'); await page.waitForSelector('.xh-ai-candidate');
        assert.equal(JSON.parse(lastBody.messages[1].content).tone, 'friendly');
        assert.equal(await page.locator('.xh-ai-rewrites').isHidden(), true, 'no rewrites for an empty box');
        await page.locator('.xh-ai-selects select').nth(0).selectOption('humorous');
        await page.locator('.xh-ai-selects select').nth(1).selectOption('English');
        await page.click('.xh-ai-regenerate'); await page.waitForSelector('.xh-ai-candidate');
        let payload = JSON.parse(lastBody.messages[1].content);
        assert.deepEqual([payload.tone, payload.language], ['humorous', 'English']);
        assert.equal((await editorText()).trim(), '', 'nothing inserted before a pick');
        await page.keyboard.press('Escape');
        await page.fill(editor, 'Some text of mine');
        const before = calls;
        await page.click('.xh-ai-draft');
        await page.waitForSelector('.xh-ai-panel:popover-open');
        assert.equal(calls, before, 'with text in the box the button only opens the panel');
        assert.deepEqual(await page.locator('.xh-ai-rewrite').evaluateAll(bs => bs.map(b => b.dataset.action)), ['polish', 'shorten', 'translate', 'casual']);
        assert.equal(await page.locator('.xh-ai-rewrites').isVisible(), true);
        assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'polish', 'focus moves to the first rewrite');
        assert.equal(await page.locator('.xh-ai-selects select').nth(0).inputValue(), 'humorous', 'the pick stays on this page');
        await page.click('.xh-ai-rewrite[data-action="polish"]'); await page.waitForSelector('.xh-ai-candidate');
        payload = JSON.parse(lastBody.messages[1].content);
        assert.deepEqual([payload.task, payload.tone], ['polish', 'humorous']);
        assert.equal(await editorText(), 'Some text of mine');
        await page.click('.xh-ai-close');
        await page.waitForSelector('.xh-ai-panel', { state: 'detached' }); // out of the page once closed
        assert.equal(await page.evaluate(modern => !!document.activeElement.closest(modern ? 'textarea[aria-multiline="true"]' : '[contenteditable="true"]'), isModern), true, 'close returns focus to the editor');
      });
      await step('AI button setting off removes the button and adds nothing to the reply box; Alt+G still drafts', async () => {
        await options.reload(); await options.waitForSelector('#aiButton');
        assert.equal(await options.isChecked('#aiButton'), true, 'on by default');
        await options.uncheck('#aiButton');
        await page.waitForSelector('.xh-ai-draft', { state: 'detached' });
        assert.equal((await options.evaluate(async () => (await chrome.storage.local.get('xh:settings'))['xh:settings'].aiButton)), false);
        assert.equal(await page.evaluate(() => document.querySelectorAll('#composer [class*="xh-ai"]').length), 0);
        await page.fill(editor, ''); await replyTo('fresh');
        await page.focus(editor); await page.keyboard.press('Alt+KeyG'); await page.waitForSelector('.xh-ai-candidate');
        assert.equal(JSON.parse(lastBody.messages[1].content).originalPost.text, 'fresh post');
        assert.equal((await editorText()).trim(), '', 'nothing inserted before a pick');
        await page.locator('.xh-ai-candidate').first().click();
        assert.equal(await editorText(), candidates[0]);
        await page.waitForFunction(() => !document.querySelector('[class*="xh-ai"]')); // the panel leaves too
        assert.deepEqual(await page.evaluate(() => [window.aiUntrustedClicks, window.aiSends]), [0, 0]);
        await options.check('#aiButton');
        await page.waitForSelector('#composer .cmp-tools .xh-ai-draft');
      });
      await step('AI rewrites replace only after selection and still trigger duplicate warnings', async () => {
        await options.evaluate(async text => {
          await chrome.storage.local.set({ 'xh:sent': [{ text, t: Date.now(), kind: 'reply', to: 'alice' }] });
          await XH.store.update(['settings'], s => { s.settings.dupWarn = true; });
        }, candidates[0]);
        await page.fill(editor, 'This is my original draft');
        await page.click('.xh-ai-draft'); await page.click('.xh-ai-rewrite[data-action="polish"]'); await page.waitForSelector('.xh-ai-candidate');
        assert.equal(await editorText(), 'This is my original draft');
        await page.locator('.xh-ai-candidate').first().click();
        assert.equal(await editorText(), candidates[0]);
        await page.waitForSelector('.xh-dup');
        assert.deepEqual(await page.evaluate(() => [window.aiUntrustedClicks, window.aiSends]), [0, 0]);
      });
      await step('AI shorten, translate and casual preserve text until selected', async () => {
        for (const action of ['shorten', 'translate', 'casual']) {
          await page.fill(editor, 'A sentence to rewrite');
          await page.click('.xh-ai-draft');
          await page.locator('.xh-ai-selects select').nth(1).selectOption('English');
          await page.click(`.xh-ai-rewrite[data-action="${action}"]`); await page.waitForSelector('.xh-ai-candidate');
          const payload = JSON.parse(lastBody.messages[1].content);
          assert.equal(payload.task, action); assert.equal(payload.language, 'English');
          assert.equal(await editorText(), 'A sentence to rewrite');
          await page.locator('.xh-ai-candidate').first().click();
          assert.equal(await editorText(), candidates[0]);
        }
      });
      const stored = () => options.evaluate(async () => (await chrome.storage.local.get('xh:settings'))['xh:settings']);
      const fixtureBio = 'Building small solar monitoring tools. Notes on batteries and inverters.';
      await step('About me starts as the user\'s X bio, reaches reply drafts, switches to custom on edit, restores the bio, and keeps an existing About me', async () => {
        // 1. Fresh state with unknown bio shows ai_about_bio_unknown.
        await options.evaluate(async () => {
          await chrome.storage.local.set({ 'xh:relMeta': { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, bio: null, t: 0 } } });
          await XH.store.update(['settings'], s => { s.settings.aiAbout = ''; s.settings.aiAboutCustom = false; });
        });
        await options.reload(); await options.waitForSelector('#aiAbout');
        assert.equal(await options.inputValue('#aiAbout'), '');
        assert.equal(await options.locator('#aiAboutStatus').isVisible(), true);
        assert.equal(await options.textContent('#aiAboutStatus'), 'Open x.com once and your X bio will be filled in here.');
        assert.equal(await options.locator('#aiAboutRestore').isVisible(), false);

        // 2. Loading X fills relMeta.me.bio and settings.aiAbout from the viewer bio (legacy.description / modern profile_bio.description).
        const bp = await ctx.newPage();
        try {
          await bp.goto('https://x.com/home');
          await bp.waitForSelector('.xh-badge');
          await options.waitForFunction(bio => document.querySelector('#aiAbout')?.value === bio, fixtureBio, { timeout: 5000 });
          assert.equal(await options.locator('#aiAboutStatus').isVisible(), true);
          assert.equal(await options.textContent('#aiAboutStatus'), 'Filled in from your X bio. Edit it to make it your own.');
          assert.equal(await options.locator('#aiAboutRestore').isVisible(), false);
          assert.deepEqual([(await stored()).aiAbout, (await stored()).aiAboutCustom], [fixtureBio, false]);

          // Reloading options still shows the bio and status line.
          await options.reload(); await options.waitForSelector('#aiAbout');
          assert.equal(await options.inputValue('#aiAbout'), fixtureBio);
          assert.equal(await options.textContent('#aiAboutStatus'), 'Filled in from your X bio. Edit it to make it your own.');
          assert.equal(await options.locator('#aiAboutRestore').isVisible(), false);

          // 3. A reply draft request after the bio is filled carries it in the system prompt.
          await openReply(bp, layout, 'fresh');
          await bp.waitForSelector('#composer .xh-ai-draft');
          await bp.click('#composer .xh-ai-draft'); await bp.waitForSelector('.xh-ai-candidate');
          assert.ok(lastBody.messages[0].content.includes(`Write as this person: ${fixtureBio}`), 'reply draft system prompt carries X bio');
          await bp.keyboard.press('Escape');

          // 4. Typing in About me switches it to custom and reveals the restore button; clicking restore brings the bio back.
          await options.fill('#aiAbout', 'My custom About me text.');
          assert.equal(await options.locator('#aiAboutStatus').isVisible(), false);
          assert.equal(await options.locator('#aiAboutRestore').isVisible(), true);
          assert.equal(await options.textContent('#aiAboutRestore'), 'Use my X bio');
          await evalUntil(options, async () => {
            const s = (await chrome.storage.local.get('xh:settings'))['xh:settings'];
            return s?.aiAbout === 'My custom About me text.' && s.aiAboutCustom === true;
          });
          await options.click('#aiAboutRestore');
          await options.waitForFunction(bio => document.querySelector('#aiAbout')?.value === bio, fixtureBio);
          await evalUntil(options, async (bio) => {
            const s = (await chrome.storage.local.get('xh:settings'))['xh:settings'];
            return s?.aiAbout === bio && s.aiAboutCustom === false;
          }, fixtureBio);
          assert.equal(await options.locator('#aiAboutStatus').isVisible(), true);
          assert.equal(await options.textContent('#aiAboutStatus'), 'Filled in from your X bio. Edit it to make it your own.');
          assert.equal(await options.locator('#aiAboutRestore').isVisible(), false);

          // 5. A user who had typed an About me before (settings with text and no aiAboutCustom) keeps their text after loading X.
          await options.evaluate(async () => {
            const s = { ...(await chrome.storage.local.get('xh:settings'))['xh:settings'], aiAbout: 'Kept from older version.' };
            delete s.aiAboutCustom;
            await chrome.storage.local.set({
              'xh:settings': s,
              'xh:relMeta': { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, bio: null, t: 0 } },
            });
          });
          await bp.goto('https://x.com/home');
          await bp.waitForSelector('.xh-badge');
          await evalUntil(options, async (bio) => (await chrome.storage.local.get('xh:relMeta'))['xh:relMeta']?.me?.bio === bio, fixtureBio, 5000);
          assert.equal((await stored()).aiAbout, 'Kept from older version.', 'existing About me is not overwritten by X bio');
          await options.reload(); await options.waitForSelector('#aiAbout');
          assert.equal(await options.inputValue('#aiAbout'), 'Kept from older version.');
          assert.equal(await options.locator('#aiAboutStatus').isVisible(), false);
          assert.equal(await options.locator('#aiAboutRestore').isVisible(), true);
        } finally { await bp.close(); }
      });
      await step('How drafts sound: About me, Avoid and Extra save as typed, survive a reload, reach the prompt; Avoid restores its defaults', async () => {
        await options.evaluate(() => XH.store.update(['settings'], s => { s.settings.aiAbout = ''; s.settings.aiAboutCustom = true; }));
        await options.reload(); await options.waitForSelector('#aiAvoid');
        const defaults = await options.inputValue('#aiAvoid');
        assert.ok(defaults.startsWith('Generic praise or agreement openers') && defaults.split('\n').length === 6, 'built-in list in the interface language');
        assert.equal(await options.textContent('#aiAboutCount'), '0/600');
        await options.fill('#aiAbout', 'Solar installer in Lisbon. Dry humour, short sentences.');
        await options.fill('#aiExtra', 'Mention batteries only when the post does.');
        await options.fill('#aiAvoid', 'Hashtags\nExclamation marks');
        await options.waitForFunction(() => document.querySelector('#aiPrefsStatus').textContent === 'Saved');
        await evalUntil(options, async () => { const s = (await chrome.storage.local.get('xh:settings'))['xh:settings']; return s?.aiExtra === 'Mention batteries only when the post does.' && s.aiAvoidCustom === true; });
        let s = await stored();
        assert.equal(s.aiAbout, 'Solar installer in Lisbon. Dry humour, short sentences.');
        assert.deepEqual([s.aiAvoidCustom, s.aiAvoid], [true, 'Hashtags\nExclamation marks']);
        await options.reload(); await options.waitForSelector('#aiAvoid');
        assert.equal(await options.inputValue('#aiAbout'), 'Solar installer in Lisbon. Dry humour, short sentences.');
        assert.equal(await options.inputValue('#aiAvoid'), 'Hashtags\nExclamation marks');
        assert.equal(await options.inputValue('#aiExtra'), 'Mention batteries only when the post does.');
        assert.equal(await options.textContent('#aiAboutCount'), '55/600');
        assert.equal(await options.getAttribute('#aiAbout', 'maxlength'), '600');
        // The next draft carries them in the system prompt, never in the page data. The reply box is put back as it was after.
        const prior = await editorText();
        await page.fill(editor, ''); await replyTo('fresh');
        await page.click('.xh-ai-draft'); await page.waitForSelector('.xh-ai-candidate');
        const [system, user] = lastBody.messages.map(m => m.content);
        assert.ok(system.includes('Write as this person: Solar installer in Lisbon.') && system.includes('Extra instructions: Mention batteries') && system.includes('- Exclamation marks'));
        assert.ok(!system.includes('Generic praise'), 'the edited list replaces the built-in one');
        assert.ok(!user.includes('Lisbon'));
        await page.keyboard.press('Escape');
        await page.fill(editor, prior);
        await options.click('#aiAvoidRestore');
        await options.waitForFunction(d => document.querySelector('#aiAvoid').value === d, defaults);
        await evalUntil(options, async () => (await chrome.storage.local.get('xh:settings'))['xh:settings']?.aiAvoidCustom === false);
        // An emptied list stays empty.
        await options.fill('#aiAvoid', ''); await options.locator('#aiAvoid').blur();
        await evalUntil(options, async () => { const s = (await chrome.storage.local.get('xh:settings'))['xh:settings']; return s?.aiAvoidCustom === true && s.aiAvoid === ''; });
        await options.reload(); await options.waitForSelector('#aiAvoid');
        assert.equal(await options.inputValue('#aiAvoid'), '');
        await options.click('#aiAvoidRestore');
        await evalUntil(options, async () => (await chrome.storage.local.get('xh:settings'))['xh:settings']?.aiAvoidCustom === false);
        await options.evaluate(() => XH.store.update(['settings'], s => { s.settings.aiAbout = ''; s.settings.aiExtra = ''; }));
        s = await stored(); assert.deepEqual([s.aiAbout, s.aiExtra, s.aiAvoidCustom], ['', '', false]);
      });
      await step('Draft About me: only on your own profile, nothing sent before the press, nothing saved before Save', async () => {
        await options.evaluate(() => XH.store.update(['settings'], s => { s.settings.aiAbout = ''; })); // independent of the step before
        const pp = await ctx.newPage();
        try {
          await pp.goto('https://x.com/eve');
          await pp.waitForSelector('[data-testid="UserName"]'); await pp.waitForTimeout(400);
          assert.equal(await pp.locator('button.xh-about-btn').count(), 0, 'not on someone else\'s profile');
          // Your Following list has your handle in the address and other people's bios, but no profile header.
          await pp.goto('https://x.com/me_test/following');
          await pp.waitForSelector('[data-testid="UserDescription"]'); await pp.waitForTimeout(400);
          assert.equal(await pp.locator('button.xh-about-btn').count(), 0, 'not on your Following list');
          // A fake click from page code sends nothing.
          await pp.goto('https://x.com/me_test'); await pp.waitForSelector('button.xh-about-btn');
          const untrusted = calls;
          await pp.evaluate(() => document.querySelector('button.xh-about-btn').click());
          await pp.waitForTimeout(300);
          assert.equal(calls, untrusted, 'an untrusted click sends nothing'); assert.equal(await pp.locator('.xh-about').count(), 0);
          const before = calls;
          await pp.goto('https://x.com/me_test');
          await pp.waitForSelector('button.xh-about-btn');
          assert.ok(await pp.evaluate(() => document.querySelector('button.xh-about-btn').previousElementSibling?.matches('[data-testid="UserDescription"]')), 'under the bio');
          await pp.waitForTimeout(400);
          assert.equal(calls, before, 'nothing sent before the press');
          await pp.click('button.xh-about-btn'); await pp.waitForSelector('textarea.xh-about-text');
          assert.equal(calls, before + 1, 'one request');
          assert.match(lastBody.messages[0].content, /ghostwriter brief/);
          assert.deepEqual(JSON.parse(lastBody.messages[1].content), {
            bio: 'Building small solar monitoring tools. Notes on batteries and inverters.',
            posts: ['Wired the inverter logs into the dashboard tonight. Noon surplus is bigger than I guessed.', '周末把电池的充放电曲线画出来了，晚上八点的缺口最明显。'],
          }, 'the bio and own posts only, no repost');
          assert.equal(await pp.inputValue('textarea.xh-about-text'), aboutBrief);
          assert.equal((await stored()).aiAbout, '', 'nothing saved before Save');
          await pp.click('.xh-about button:text("Cancel")');
          await pp.waitForSelector('.xh-about', { state: 'detached' });
          assert.equal((await stored()).aiAbout, '', 'Cancel leaves About me unchanged');
          await pp.click('button.xh-about-btn'); await pp.waitForSelector('textarea.xh-about-text');
          await pp.fill('textarea.xh-about-text', 'Edited brief: solar tools, plain notes.');
          await pp.click('.xh-about button:text("Save to About me")');
          await pp.waitForFunction(() => document.querySelector('.xh-about-status')?.textContent.startsWith('Saved.'));
          assert.equal((await stored()).aiAbout, 'Edited brief: solar tools, plain notes.');
          assert.equal((await stored()).aiAboutCustom, true);
          await options.reload(); await options.waitForSelector('#aiAbout');
          assert.equal(await options.inputValue('#aiAbout'), 'Edited brief: solar tools, plain notes.');
          // AI off: no button, even on your own profile.
          await options.evaluate(() => XH.store.update(['settings'], s => { s.settings.aiEnabled = false; }));
          await pp.waitForSelector('button.xh-about-btn', { state: 'detached' });
          await options.evaluate(() => XH.store.update(['settings'], s => { s.settings.aiEnabled = true; s.settings.aiAbout = ''; }));
          await pp.waitForSelector('button.xh-about-btn');
        } finally { await pp.close(); }
      });
      await step('AI safe HTTP error leaves editor untouched; disabling removes controls', async () => {
        statusCode = 401;
        await replyTo('fresh');
        await page.click('.xh-ai-draft'); await page.click('.xh-ai-rewrite[data-action="polish"]');
        await page.waitForFunction(() => document.querySelector('.xh-ai-panel').textContent.includes('HTTP 401'));
        assert.equal(await editorText(), candidates[0]);
        assert.ok(!(await page.locator('.xh-ai-panel').innerText()).includes('fake-e2e-key'));
        await options.uncheck('#aiEnabled'); await options.click('#aiSave');
        await page.waitForSelector('.xh-ai-draft', { state: 'detached' });
        assert.equal(await page.locator('.xh-ai-panel').count(), 0);
      });
    } finally {
      await options.evaluate(async backup => {
        await chrome.storage.local.remove('xh:aiKey'); await chrome.storage.local.set(backup);
      }, backup);
    }
  } finally { await page?.close(); await options?.close(); await new Promise(resolve => server.close(resolve)); }
}
