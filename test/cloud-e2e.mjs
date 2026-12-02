import { openReply } from './ai-e2e.mjs';
import { createServer } from 'node:http';
import { strict as assert } from './safe-assert.mjs';
import { evalUntil } from './poll.mjs';

export async function cloudFixture() {
  const fixture = { requests: [], quota: false, unauthorized: false, meFailure: false, usageFailure: false, gatewayFailure: false };
  const resetsAt = '2099-01-01T12:00:00.000Z';
  const server = createServer((req, res) => {
    if (!req.url.startsWith('/api/')) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<!doctype html><html lang="en"><title>Fake Xhandy login</title><body>Fixture login</body></html>'); return;
    }
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      fixture.requests.push({ path: req.url, method: req.method, authorization: req.headers.authorization, body: raw ? JSON.parse(raw) : null });
      if ((fixture.meFailure && req.url.endsWith('/me')) || (fixture.usageFailure && req.url.endsWith('/usage')) || (fixture.gatewayFailure && req.url.endsWith('/x-draft'))) {
        res.writeHead(503, { 'Content-Type': 'text/html' }); res.end('<html>Unavailable</html>'); return;
      }
      let data, status = 200;
      if (fixture.unauthorized || req.headers.authorization !== 'Bearer cloud-fixture-token') { data = { error: { code: 'API_UNAUTHENTICATED' } }; status = 401; }
      else if (req.url === '/api/v1/me') data = { email: 'fixture@example.test' };
      else if (req.url === '/api/v1/entitlements') data = { tier: 'free' };
      else if (req.url === '/api/v1/usage') data = { meters: [{ meter: 'ai_draft', used: fixture.quota ? 30 : 1, limit: 30, dailyUsed: 0, dailyLimit: 15, resetsAt }] };
      else if (req.method === 'DELETE' && req.url === '/api/v1/extension-sessions/fixture-session') { res.writeHead(204); res.end(); return; }
      else if (req.url === '/api/v1/ai/x-draft') {
        if (fixture.quota) { data = { error: { code: 'AI_QUOTA_EXCEEDED' } }; status = 429; }
        else if (JSON.parse(raw).mode === 'about') data = { about: 'Cloud brief: builds solar monitoring tools, writes plain notes.', usage: { used: 2, limit: 30, resetsAt } };
        else data = { candidates: ['Cloud draft one.', 'Cloud draft two.', 'Cloud draft three.'], usage: { used: 1, limit: 30, resetsAt } };
      } else { data = { error: { code: 'NOT_FOUND' } }; status = 404; }
      res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data));
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return Object.assign(fixture, { origin: `http://127.0.0.1:${server.address().port}`, resetsAt,
    close: () => new Promise(resolve => server.close(resolve)) });
}

export async function cloudE2e(ctx, extId, step, fixture, layout) {
  let options, page, login;
  const isModern = layout === 'modern';
  const editor = isModern ? 'form textarea[aria-multiline="true"]' : '[data-testid="tweetTextarea_0"][contenteditable="true"]';
  const editorText = () => isModern ? page.locator(editor).inputValue() : page.locator(editor).innerText();
  try {
    options = await ctx.newPage();
    page = await ctx.newPage();
    await options.goto(`chrome-extension://${extId}/src/options/options.html#account`);
    const backup = await options.evaluate(() => chrome.storage.local.get(['xh:settings', 'xh:account', 'xh:aiKey']));
    try {
      await options.evaluate(async () => {
        await chrome.storage.local.remove('xh:account');
        const settings = (await chrome.storage.local.get('xh:settings'))['xh:settings'];
        await chrome.storage.local.set({ 'xh:settings': { ...settings, lang: 'en', aiEnabled: false, aiConfigured: false } });
      });
      await page.goto('https://x.com/home');
      await step('AI never set up: no AI button and no panel on X, and nothing goes out', async () => {
        await page.waitForSelector('.xh-badge');
        await openReply(page, layout, 'fresh');
        await page.waitForTimeout(500);
        assert.equal(await page.locator('.xh-ai-draft').count(), 0);
        await page.keyboard.press('Alt+KeyG');
        await page.waitForTimeout(300);
        assert.equal(await page.locator('.xh-ai-panel:popover-open').count(), 0);
        assert.equal(fixture.requests.length, 0);
        await page.keyboard.press('Escape');
      });
      await step('cloud login uses an actual external message and shows account, tier and usage', async () => {
        const newTab = ctx.waitForEvent('page');
        await options.click('#accountLogin'); login = await newTab;
        await login.waitForLoadState();
        assert.equal(new URL(login.url()).searchParams.get('extension_id'), extId);
        assert.equal(new URL(login.url()).searchParams.get('client'), 'extension');
        const result = await login.evaluate(({ id, expiresAt }) => new Promise(resolve => chrome.runtime.sendMessage(id,
          { type: 'auth.session', token: 'cloud-fixture-token', expiresAt, id: 'fixture-session' }, resolve)), { id: extId, expiresAt: fixture.resetsAt });
        assert.equal(result.success, true);
        await options.waitForFunction(() => document.querySelector('#accountStatus').textContent.includes('fixture@example.test'));
        assert.match(await options.locator('#accountStatus').innerText(), /free.*1 \/ 30/);
        assert.equal(await options.locator('#accountUpgrade').isVisible(), true);
        const enabled = await options.evaluate(async () => (await chrome.storage.local.get('xh:settings'))['xh:settings'].aiEnabled);
        assert.equal(enabled, false, 'login alone never enables AI');
        await options.click('[data-section="ai"]');
        await options.waitForSelector('#aiSourceCloud:checked');
        await options.waitForSelector('#aiCloudSignedIn:not([hidden])');
        assert.equal(await options.locator('#aiOwnFields').isVisible(), false);
        assert.equal(await options.locator('#aiCloudSignedOut').isVisible(), false);
        assert.equal(await options.locator('#aiProvider option[value="cloud"]').count(), 0);
        await options.check('#aiSourceOwn');
        assert.equal(await options.locator('#aiOwnFields').isVisible(), true);
        await options.check('#aiSourceCloud');
        assert.equal(await options.locator('#aiOwnFields').isVisible(), false);
        await options.check('#aiEnabled'); await options.click('#aiSave');
        await options.waitForFunction(() => document.querySelector('#aiStatus').textContent === 'AI settings saved.');
      });
      await step('cloud candidates preserve composer until selected and never click or send on X', async () => {
        await page.evaluate((modern) => {
          window.cloudClicks = 0; window.cloudSends = 0;
          const sendSel = modern ? 'button[data-slot="xds-button"]' : '[data-testid="tweetButton"]';
          document.addEventListener('click', e => { if (!e.isTrusted) window.cloudClicks++; if (e.target.closest(sendSel)) window.cloudSends++; }, true);
        }, isModern);
        await page.fill(editor, ''); await openReply(page, layout, 'fresh');
        await page.click('.xh-ai-draft'); await page.waitForSelector('.xh-ai-candidate');
        assert.equal(await editorText(), '');
        assert.match(await page.locator('.xh-ai-panel').innerText(), /29 cloud AI uses remaining/);
        const request = fixture.requests.find(r => r.path.endsWith('/x-draft'));
        assert.equal(request.body.mode, 'reply'); assert.equal(request.body.postText, 'fresh post');
        assert.equal(request.body.author.handle, 'alice'); assert.equal(request.body.n, 3);
        assert.equal(request.body.messages, undefined);
        await page.locator('.xh-ai-candidate').first().click();
        assert.equal(await editorText(), 'Cloud draft one.');
        assert.deepEqual(await page.evaluate(() => [window.cloudClicks, window.cloudSends]), [0, 0]);
      });
      await step('cloud Draft About me: button on your own profile, one request only after the press, nothing saved before Save', async () => {
        const aboutOf = () => options.evaluate(async () => (await chrome.storage.local.get('xh:settings'))['xh:settings'].aiAbout || '');
        await options.evaluate(() => XH.store.update(['settings'], s => { s.settings.aiAbout = ''; }));
        const drafts = () => fixture.requests.filter(r => r.path.endsWith('/x-draft'));
        const pp = await ctx.newPage();
        try {
          await pp.goto('https://x.com/me_test'); await pp.waitForSelector('button.xh-about-btn');
          const before = drafts().length;
          await pp.waitForTimeout(400);
          assert.equal(drafts().length, before, 'nothing sent before the press');
          await pp.click('button.xh-about-btn'); await pp.waitForSelector('textarea.xh-about-text');
          assert.equal(drafts().length, before + 1, 'one request');
          const request = drafts().at(-1);
          assert.equal(request.method, 'POST'); assert.equal(request.authorization, 'Bearer cloud-fixture-token');
          assert.deepEqual(request.body, { mode: 'about', profile: {
            bio: 'Building small solar monitoring tools. Notes on batteries and inverters.',
            posts: ['Wired the inverter logs into the dashboard tonight. Noon surplus is bigger than I guessed.', '周末把电池的充放电曲线画出来了，晚上八点的缺口最明显。'],
            language: 'English' } }, 'the bio and own posts only, no prefs or examples');
          assert.equal(await pp.inputValue('textarea.xh-about-text'), 'Cloud brief: builds solar monitoring tools, writes plain notes.');
          assert.equal(await aboutOf(), '', 'nothing saved before Save');
          await pp.click('.xh-about button:text("Save to About me")');
          await pp.waitForFunction(() => document.querySelector('.xh-about-status')?.textContent.startsWith('Saved.'));
          assert.equal(await aboutOf(), 'Cloud brief: builds solar monitoring tools, writes plain notes.');
          await options.evaluate(() => XH.store.update(['settings'], s => { s.settings.aiAbout = ''; }));
        } finally { await pp.close(); }
      });
      await step('cloud quota error shows reset date and upgrade link without changing draft', async () => {
        fixture.quota = true;
        await page.click('.xh-ai-draft'); await page.click('.xh-ai-rewrite[data-action="polish"]');
        await page.waitForFunction(() => document.querySelector('.xh-ai-panel').textContent.includes('quota is used up'));
        assert.match(await page.locator('.xh-ai-panel').innerText(), /2099/);
        assert.equal(await page.locator('.xh-ai-panel a').getAttribute('href'), fixture.origin + '/en/pricing');
        assert.equal(await editorText(), 'Cloud draft one.');
        assert.deepEqual(await page.evaluate(() => [window.cloudClicks, window.cloudSends]), [0, 0]);
        await page.keyboard.press('Escape');
      });
      await step('cloud failures preserve account controls and quota actions; 204 logout clears the session', async () => {
        fixture.meFailure = true;
        await options.click('[data-section="account"]');
        await options.waitForFunction(() => document.querySelector('#accountStatus').textContent.includes('temporarily unavailable'));
        assert.equal(await options.locator('#accountRefresh').isVisible(), true);
        assert.equal(await options.locator('#accountLogout').isVisible(), true);
        fixture.meFailure = false; fixture.usageFailure = true;
        await options.click('#accountRefresh');
        await options.waitForFunction(() => document.querySelector('#accountStatus').textContent.includes('fixture@example.test'));
        assert.match(await options.locator('#accountStatus').innerText(), /free/);
        await page.click('.xh-ai-draft'); await page.click('.xh-ai-rewrite[data-action="polish"]');
        await page.waitForFunction(() => document.querySelector('.xh-ai-panel').textContent.includes('quota is used up'));
        assert.equal(await page.locator('.xh-ai-panel a').getAttribute('href'), fixture.origin + '/en/pricing');
        await page.keyboard.press('Escape');
        fixture.gatewayFailure = true;
        await page.click('.xh-ai-draft'); await page.click('.xh-ai-rewrite[data-action="polish"]');
        await page.waitForFunction(() => document.querySelector('.xh-ai-panel').textContent.includes('temporarily unavailable'));
        assert.equal(await page.locator('.xh-ai-panel button', { hasText: 'Open settings' }).count(), 1);
        await page.keyboard.press('Escape');
        fixture.gatewayFailure = false; fixture.usageFailure = false;
        await options.click('[data-section="account"]'); await options.click('#accountLogout');
        await evalUntil(options, async () => !(await chrome.storage.local.get('xh:account'))['xh:account']);
        await options.waitForFunction(() => document.querySelector('#accountStatus').textContent === 'Signed out.');
        await options.evaluate(() => document.dispatchEvent(new Event('xh-section-changed')));
        assert.equal(await options.locator('#accountManage').isVisible(), false);
        assert.ok(fixture.requests.some(r => r.method === 'DELETE' && r.path.endsWith('/fixture-session')));
      });
      await step('missing session ID leaves a persistent revocation warning and management link', async () => {
        const result = await login.evaluate(({ id, expiresAt }) => new Promise(resolve => chrome.runtime.sendMessage(id,
          { type: 'auth.session', token: 'cloud-fixture-token', expiresAt, id: null }, resolve)), { id: extId, expiresAt: fixture.resetsAt });
        assert.equal(result.success, true);
        await options.waitForFunction(() => !document.querySelector('#accountLogout').hidden);
        await options.click('#accountLogout');
        await options.waitForFunction(() => document.querySelector('#accountStatus').textContent.includes('revocation'));
        await options.click('[data-section="ai"]');
        await options.waitForSelector('#aiCloudSignedOut:not([hidden])');
        assert.equal(await options.locator('#aiCloudSignedIn').isVisible(), false);
        await options.click('[data-section="account"]');
        await options.waitForFunction(() => document.querySelector('#accountStatus').textContent.includes('revocation'));
        assert.equal(await options.locator('#accountManage').isVisible(), true);
        assert.equal(await options.locator('#accountManage').getAttribute('href'), fixture.origin + '/en/account');
      });
    } finally {
      await options.evaluate(async backup => { await chrome.storage.local.remove(['xh:account', 'xh:aiKey']); await chrome.storage.local.set(backup); }, backup);
    }
  } finally { await login?.close(); await page?.close(); await options?.close(); }
}
