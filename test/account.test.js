const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const expiry = new Date(Date.now() + 86400000).toISOString();
const auth = { type: 'auth.session', token: 'fixture-secret', expiresAt: expiry, id: 'session-1' };
const usage = { used: 1, limit: 30, resetsAt: expiry };
const input = { action: 'reply', parent: 'A topic', text: '', tone: 'friendly', language: 'English' };
const json = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
const plain = obj => JSON.parse(JSON.stringify(obj));
function worker({ permission = true, fetcher, enabled = true, origin, deadline = false, cloudEnabled = true } = {}) {
  const data = { 'xh:settings': { aiEnabled: enabled, aiProvider: 'cloud', aiBase: 'https://evil.test', aiExamples: false } };
  const requests = [], changes = [];
  let internal, external;
  const ctx = vm.createContext({ URL, AbortController, TextDecoder, TextEncoder, Uint8Array, setTimeout: (fn, ms) => setTimeout(fn, deadline ? 0 : ms), clearTimeout,
    fetch: async (url, init) => { requests.push({ url, init }); return fetcher ? fetcher(url, init) : json({ candidates: ['A', 'B', 'C'], usage }); },
    chrome: { permissions: { contains: async opts => typeof permission === 'function' ? permission(opts) : permission }, runtime: { id: 'extension', getURL: p => 'chrome-extension://extension/' + p,
      onMessage: { addListener: f => internal = f }, onMessageExternal: { addListener: f => external = f } },
      storage: { onChanged: { addListener: f => changes.push(f) }, local: {
        get: async keys => Object.fromEntries([].concat(keys).map(k => [k, data[k]])),
        set: async values => { const delta = {}; for (const [k, v] of Object.entries(values)) { delta[k] = { oldValue: data[k], newValue: v }; data[k] = v; } changes.forEach(f => f(delta, 'local')); },
        remove: async key => { const oldValue = data[key]; delete data[key]; changes.forEach(f => f({ [key]: { oldValue } }, 'local')); },
      } },
    },
  });
  ctx.importScripts = (...paths) => paths.forEach(p => {
    let source = fs.readFileSync('src/' + p, 'utf8');
    if (p === 'lib/ai.js') {
      if (typeof cloudEnabled === 'boolean') source = source.replace(/const CLOUD_ENABLED = (true|false);/, `const CLOUD_ENABLED = ${cloudEnabled};`);
      if (origin) source = source.replace("const CLOUD_ORIGIN = 'https://xhandy.app';", `const CLOUD_ORIGIN = ${JSON.stringify(origin)};`);
    }
    vm.runInContext(source, ctx);
  });
  vm.runInContext(fs.readFileSync('src/background.js', 'utf8'), ctx);
  return { data, requests, ai: ctx.XH.ai,
    login: (msg = auth, origin = 'https://xhandy.app') => new Promise(resolve => external(msg, { origin }, resolve)),
    send: (message = { type: 'xh-ai-generate', input }, content = false) => new Promise(resolve => internal(message,
      content ? { id: 'extension', url: 'https://x.com/home', tab: { id: 1 }, frameId: 0 }
        : { id: 'extension', url: 'chrome-extension://extension/src/options/options.html' }, resolve)),
  };
}
test('external handoff validates exact origin, schema, expiry and permission before storage', async () => {
  const w = worker();
  for (const origin of ['http://xhandy.app', 'https://xhandy.app.evil.test', undefined, 'https://xhandy.app:444']) {
    // undefined is tested directly by using a non-string origin (default args otherwise replace it).
    assert.equal((await w.login(auth, origin ?? null)).success, false);
  }
  for (const patch of [{ type: 'other' }, { token: '' }, { token: 'x\ny' }, { token: 'x'.repeat(4097) }, { expiresAt: 'bad' }, { expiresAt: '2000-01-01' }, { id: '../other' }]) {
    assert.equal((await w.login({ ...auth, ...patch })).success, false);
  }
  assert.equal(w.data['xh:account'], undefined);
  assert.equal((await worker({ permission: false }).login()).success, false);
  assert.equal((await w.login()).success, true);
  assert.equal(w.data['xh:account'].id, 'session-1');
  assert.equal(w.requests.length, 0);
});
test('cloud needs opt-in, session and permission; content cannot read account status or sign out', async () => {
  const off = worker({ enabled: false }); await off.login(); assert.equal((await off.send()).error, 'disabled'); assert.equal(off.requests.length, 0);
  const missing = worker(); assert.equal((await missing.send()).error, 'login'); assert.equal(missing.requests.length, 0);
  const denied = worker({ permission: false }); denied.data['xh:account'] = auth;
  assert.equal((await denied.send()).error, 'permission'); assert.equal(denied.requests.length, 0);
  for (const type of ['xh-account-status', 'xh-account-logout']) assert.equal((await missing.send({ type }, true)).error, 'sender');
});
test('cloud sends structured clipped Unicode input to fixed origin with bearer and no cookies or redirects', async () => {
  const w = worker(); await w.login();
  const result = await w.send({ type: 'xh-ai-generate', input: { ...input, parent: '🔥'.repeat(2000), text: '界'.repeat(3000) } }, true);
  assert.deepEqual(plain(result), { candidates: ['A', 'B', 'C'], usage });
  const req = w.requests[0], body = JSON.parse(req.init.body);
  assert.equal(req.url, 'https://xhandy.app/api/v1/ai/x-draft');
  assert.equal(req.init.headers.Authorization, 'Bearer fixture-secret');
  assert.equal(req.init.credentials, 'omit'); assert.equal(req.init.redirect, 'error');
  assert.ok(body.postText.length <= 2000); assert.ok(body.postText.endsWith('…')); assert.ok(!/[\uD800-\uDBFF]…$/.test(body.postText));
  assert.equal(body.draft.length, 2000); assert.equal(body.n, 3); assert.equal(body.lang, 'English');
  assert.equal(body.messages, undefined); assert.equal(body.prompt, undefined);
  const samples = w.ai.cloudBody(input, Array(9).fill('🔥'.repeat(200))).samples;
  assert.equal(samples.length, 5); assert.ok(samples.every(s => s.length === 300));
  for (const action of ['polish', 'shorten', 'translate', 'casual']) {
    const b = w.ai.cloudBody({ ...input, action, text: 'draft' }); assert.equal(b.mode, 'rewrite'); assert.equal(b.action, action);
  }
});
test('all cloud codes have safe mappings; quota date and usage are sanitized', async () => {
  const codes = { AI_QUOTA_EXCEEDED: 'quota', AI_DAILY_LIMIT: 'daily', AI_BUDGET_EXCEEDED: 'cloud_unavailable', AI_DISABLED: 'cloud_unavailable', AI_NOT_CONFIGURED: 'cloud_unavailable', AI_PROVIDER_FAILED: 'cloud_unavailable', RATE_LIMITED: 'rate', unknown: 'cloud_unavailable' };
  for (const [code, expected] of Object.entries(codes)) {
    const w = worker({ fetcher: () => json({ code, message: 'fixture-secret', usage }, 429) }); await w.login();
    const result = await w.send(); assert.equal(result.error, expected); assert.equal(result.resetsAt, expiry);
    assert.ok(!JSON.stringify(result).includes('fixture-secret'));
  }
  const w = worker();
  assert.equal(w.ai.usage({ ...usage, used: -1 }), null); assert.equal(w.ai.usage({ ...usage, resetsAt: 'bad' }), null);
  for (const candidates of [[], [''], ['a'.repeat(2001)], ['A','B','C','D']]) assert.throws(() => w.ai.cloudCandidates({ candidates }), /format/);
});
test('401 clears local session but a late 401 cannot clear a new login', async () => {
  const w = worker({ fetcher: () => json({ message: 'fixture-secret' }, 401) }); await w.login();
  assert.equal((await w.send()).error, 'login'); assert.equal(w.data['xh:account'], undefined);
  let respond;
  const race = worker({ fetcher: () => new Promise(r => respond = r) }); await race.login();
  const pending = race.send(); await new Promise(r => setImmediate(r));
  await race.login({ ...auth, token: 'new-secret' }); respond(json({}, 401));
  assert.equal((await pending).error, 'login'); assert.equal(race.data['xh:account'].token, 'new-secret');
});
test('account status fetches me, entitlements and usage but exposes no credential; connection test consumes no generation', async () => {
  const w = worker({ fetcher: url => json(url.endsWith('/me') ? { email: 'fixture@example.test' } : url.endsWith('/entitlements') ? { tier: 'free' } : usage) });
  await w.login();
  assert.deepEqual(plain(await w.send({ type: 'xh-account-status' })), { connected: true }); assert.equal(w.requests.length, 0);
  const result = await w.send({ type: 'xh-account-status', refresh: true });
  assert.equal(result.email, 'fixture@example.test'); assert.equal(result.tier, 'free'); assert.deepEqual(plain(result.usage), usage);
  assert.ok(!JSON.stringify(result).includes('fixture-secret')); assert.equal(w.requests.length, 3);
  assert.equal((await w.send({ type: 'xh-ai-test' })).candidates.length, 0);
  assert.ok(w.requests.every(r => r.init.method === 'GET'));
});
test('sign-out revokes its ID then clears, and warns when missing ID or network failure', async () => {
  const w = worker({ fetcher: () => json({ success: true }) }); await w.login();
  assert.equal((await w.send({ type: 'xh-account-logout' })).warning, null);
  assert.equal(w.requests[0].url, 'https://xhandy.app/api/v1/extension-sessions/session-1');
  assert.equal(w.requests[0].init.method, 'DELETE'); assert.equal(w.data['xh:account'], undefined);
  const legacy = worker(); await legacy.login({ type: 'auth.session', token: 'old-token', expiresAt: expiry });
  assert.equal((await legacy.send({ type: 'xh-account-logout' })).warning, 'revoke'); assert.equal(legacy.requests.length, 0); assert.equal(legacy.data['xh:account'], undefined);
  const offline = worker({ fetcher: () => { throw new Error('fixture-secret'); } }); await offline.login();
  assert.equal((await offline.send({ type: 'xh-account-logout' })).warning, 'revoke'); assert.equal(offline.data['xh:account'], undefined);
});
test('cloud rejects oversized, malformed or secret-echoing responses', async () => {
  for (const response of [{ ok: true, text: async () => 'x'.repeat(100001) }, json({ candidates: ['fixture-secret'] }), json({ candidates: [] })]) {
    const w = worker({ fetcher: () => response }); await w.login(); assert.equal((await w.send()).error, 'format');
  }
});

test('cloud About me: only from X pages, sends the profile alone, returns the brief with usage; bad or secret-echoing answers are format', async () => {
  const profile = { bio: 'Builds solar farms.', posts: ['Noon surplus again today.'], language: 'English' };
  const msg = { type: 'xh-ai-about', input: profile };
  const w = worker({ fetcher: async () => json({ about: ' ' + 'b'.repeat(900), usage }) }); await w.login();
  Object.assign(w.data['xh:settings'], { aiExamples: true, aiAbout: 'Solar installer.', aiExtra: 'Short.' });
  w.data['xh:sent'] = [{ kind: 'reply', to: 'a', text: 'An old reply', t: Date.now() }];
  assert.equal((await w.send(msg)).error, 'sender', 'not from the options page'); assert.equal(w.requests.length, 0);
  const r = plain(await w.send(msg, true));
  assert.deepEqual(r, { about: 'b'.repeat(600), usage });
  assert.equal(w.requests.length, 1);
  const req = w.requests[0];
  assert.equal(req.url, 'https://xhandy.app/api/v1/ai/x-draft'); assert.equal(req.init.method, 'POST');
  assert.equal(req.init.headers.Authorization, 'Bearer fixture-secret');
  assert.equal(req.init.credentials, 'omit'); assert.equal(req.init.redirect, 'error');
  assert.deepEqual(JSON.parse(req.init.body), { mode: 'about', profile });
  assert.equal((await w.send({ type: 'xh-ai-about', input: { bio: '', posts: [], language: 'English' } }, true)).error, 'input');
  assert.equal(w.requests.length, 1);
  for (const response of [json({ about: 'my token is fixture-secret', usage }), json({ about: '' }), json({ candidates: ['A', 'B', 'C'], usage })]) {
    const bad = worker({ fetcher: () => response }); await bad.login();
    const out = await bad.send(msg, true);
    assert.equal(out.error, 'format'); assert.ok(!JSON.stringify(out).includes('fixture-secret'));
  }
  const quota = worker({ fetcher: async () => json({ error: { code: 'AI_QUOTA_EXCEEDED' }, usage }, 429) }); await quota.login();
  assert.equal((await quota.send(msg, true)).error, 'quota');
});
test('quota error without date reads usage for its reset date', async () => {
  const w = worker({ fetcher: url => url.endsWith('/usage') ? json(usage) : json({ code: 'AI_QUOTA_EXCEEDED' }, 429) });
  await w.login(); const result = await w.send();
  assert.equal(result.error, 'quota'); assert.equal(result.resetsAt, expiry);
  assert.equal(w.requests.length, 2);
});

test('signed-in status preserves local connection on network, timeout, HTTP and permission errors', async () => {
  const failures = [
    ['network', () => { throw new Error('offline'); }],
    ['timeout', (_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))],
    ['cloud_unavailable', () => json({}, 503)],
    ['rate', () => json({ code: 'RATE_LIMITED' }, 429)],
  ];
  for (const [expected, fetcher] of failures) {
    const w = worker({ fetcher, deadline: expected === 'timeout' }); await w.login();
    const result = await w.send({ type: 'xh-account-status', refresh: true });
    assert.equal(result.connected, true); assert.equal(result.error, expected);
    assert.ok(w.data['xh:account']);
  }
  const denied = worker({ permission: false }); denied.data['xh:account'] = auth;
  assert.deepEqual(plain(await denied.send({ type: 'xh-account-status', refresh: true })), { connected: true, error: 'permission' });
  const expired = worker(); expired.data['xh:account'] = { ...auth, expiresAt: '2000-01-01' };
  assert.equal((await expired.send({ type: 'xh-account-status', refresh: true })).error, 'login');
  assert.equal(expired.data['xh:account'], undefined);
});

test('HTML HTTP failures map to cloud unavailable; 204 revocation succeeds without parsing', async () => {
  for (const status of [502, 503]) {
    const w = worker({ fetcher: () => ({ ok: false, status, text: async () => '<html>Unavailable</html>' }) }); await w.login();
    assert.equal((await w.send()).error, 'cloud_unavailable');
  }
  const w = worker({ fetcher: () => ({ ok: true, status: 204, text: async () => { assert.fail('204 must not be parsed'); } }) });
  await w.login();
  assert.equal((await w.send({ type: 'xh-account-logout' })).warning, null);
  assert.equal(w.data['xh:account'], undefined);
  let respond;
  const race = worker({ fetcher: () => new Promise(r => respond = r) }); await race.login();
  const pending = race.send({ type: 'xh-account-logout' }); await new Promise(r => setImmediate(r));
  await race.login({ ...auth, token: 'new-secret' }); respond({ ok: true, status: 204 }); await pending;
  assert.equal(race.data['xh:account'].token, 'new-secret');
});

test('auxiliary usage failure preserves quota or fetched account details; 401 still clears session', async () => {
  for (const failure of [
    () => { throw new Error('offline'); },
    () => ({ ok: true, status: 200, text: async () => 'invalid' }),
    () => ({ ok: false, status: 404, text: async () => '<html>Missing</html>' }),
    () => json({}, 401),
  ]) {
    for (const statusRequest of [false, true]) {
      const w = worker({ fetcher: url => url.endsWith('/usage') ? failure() : json(
        url.endsWith('/me') ? { email: 'fixture@example.test' } : url.endsWith('/entitlements') ? { tier: 'free' } : { code: 'AI_QUOTA_EXCEEDED' },
        url.endsWith('/x-draft') ? 429 : 200) });
      await w.login(); const result = await w.send(statusRequest ? { type: 'xh-account-status', refresh: true } : undefined);
      if (!w.data['xh:account']) { assert.equal(result.error, 'login'); continue; }
      if (statusRequest) {
        assert.equal(result.connected, true); assert.equal(result.email, 'fixture@example.test');
        assert.equal(result.tier, 'free'); assert.equal(result.usage, null); assert.ok(result.usageError);
      } else { assert.equal(result.error, 'quota'); assert.equal(result.resetsAt, null); }
    }
  }
});

test('optional session IDs accept null symmetrically but reject malformed non-null IDs', async () => {
  const w = worker();
  for (const patch of [{ id: null }, { id: undefined, sessionId: null }, { id: null, sessionId: null }]) {
    assert.equal((await w.login({ ...auth, ...patch })).success, true);
    assert.equal(w.data['xh:account'].id, undefined);
  }
  for (const id of ['', 0, false, {}, '../bad']) assert.equal((await w.login({ ...auth, id })).success, false);
});

test('local cloud copy strips permission ports while keeping exact request and sender origins', async () => {
  const origin = 'http://127.0.0.1:45678', permissions = [];
  const w = worker({ origin, permission: p => { permissions.push(p.origins[0]); return p.origins[0] === 'http://127.0.0.1/*'; } });
  assert.equal(w.ai.config({ aiProvider: 'cloud' }).permission, 'http://127.0.0.1/*');
  assert.equal((await w.login(auth, origin)).success, true);
  assert.equal((await w.login(auth, 'http://127.0.0.1:45679')).success, false);
  assert.equal((await w.send()).candidates.length, 3);
  assert.ok(permissions.length >= 2); assert.equal(w.requests[0].url, origin + '/api/v1/ai/x-draft');
});

test('usage deadline preserves primary quota/account results, but concurrent sign-out still invalidates them', async () => {
  for (const statusRequest of [false, true]) {
    const w = worker({ deadline: true, fetcher: (url, init) => {
      if (url.endsWith('/usage')) return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('deadline'))));
      return json(url.endsWith('/me') ? { email: 'fixture@example.test' } : url.endsWith('/entitlements') ? { tier: 'free' } : { code: 'AI_QUOTA_EXCEEDED' }, url.endsWith('/x-draft') ? 429 : 200);
    } });
    await w.login(); const result = await w.send(statusRequest ? { type: 'xh-account-status', refresh: true } : undefined);
    if (statusRequest) { assert.equal(result.email, 'fixture@example.test'); assert.equal(result.usageError, 'timeout'); }
    else assert.equal(result.error, 'quota');
  }
  let rejectUsage;
  const race = worker({ fetcher: url => url.endsWith('/usage') ? new Promise((_, reject) => rejectUsage = reject) : json({ code: 'AI_QUOTA_EXCEEDED' }, 429) });
  await race.login(); const pending = race.send(); await new Promise(r => setImmediate(r));
  delete race.data['xh:account']; rejectUsage(new Error('offline'));
  assert.equal((await pending).error, 'login');
});

test('reads the real xhandy-web shapes: { error: { code } } errors and { meters: [...] } usage', () => {
  const w = worker();
  assert.equal(w.ai.cloudError(429, { error: { code: 'AI_QUOTA_EXCEEDED' } }), 'quota');
  assert.equal(w.ai.cloudError(429, { error: { code: 'AI_DAILY_LIMIT' } }), 'daily');
  assert.equal(w.ai.cloudError(429, { error: { code: 'RATE_LIMITED' } }), 'rate');
  assert.equal(w.ai.cloudError(401, { error: { code: 'API_UNAUTHENTICATED' } }), 'login');
  const meters = { meters: [{ meter: 'other', used: 9, limit: 9, resetsAt: expiry }, { meter: 'ai_draft', used: 3, limit: 30, dailyUsed: 1, dailyLimit: 15, resetsAt: expiry }] };
  assert.deepEqual(plain(w.ai.usage(meters)), { used: 3, limit: 30, resetsAt: new Date(expiry).toISOString() });
  assert.equal(w.ai.usage({ meters: [] }), null);
  const long = w.ai.cloudBody({ ...input, name: '😀'.repeat(50), handle: 'alice' });
  assert.ok(long.author.name.length <= 80, 'display name fits the server limit of 80');
});

test('shipped build enables cloud; CLOUD_ENABLED = false still disables cloud provider and account messages', async () => {
  const shipped = worker({ cloudEnabled: null });
  assert.equal(shipped.ai.CLOUD_ENABLED, true);
  assert.equal(shipped.ai.config({ aiProvider: 'cloud', aiBase: 'https://xhandy.app', aiModel: '' }).provider, 'cloud');

  const w = worker({ cloudEnabled: false });
  assert.equal(w.ai.CLOUD_ENABLED, false);
  assert.throws(() => w.ai.config({ aiProvider: 'cloud', aiBase: 'https://xhandy.app', aiModel: '' }), /^Error: config$/);
  // External login handoff is rejected without storing a session.
  assert.equal((await w.login()).success, false);
  assert.equal(w.data['xh:account'], undefined);
  // Even with a pre-existing stored cloud session and aiProvider: "cloud", no request is sent.
  w.data['xh:account'] = auth;
  assert.equal((await w.send({ type: 'xh-ai-generate', input }, true)).error, 'config');
  assert.equal((await w.send({ type: 'xh-ai-test' }, false)).error, 'config');
  assert.equal((await w.send({ type: 'xh-ai-about', input: { bio: 'Bio', posts: ['Post'], language: 'English' } }, true)).error, 'config');
  for (const msg of [
    { type: 'xh-account-status' },
    { type: 'xh-account-status', refresh: true },
    { type: 'xh-account-logout' },
    { type: 'xh-account-options' },
  ]) {
    assert.equal((await w.send(msg, false)).error, 'disabled', msg.type);
  }
  assert.equal(w.requests.length, 0);
});
