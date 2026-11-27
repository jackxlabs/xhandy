// Worker-only account transport. Never load this script in a content script.
(function () {
  const ai = globalThis.XH.ai, KEY = 'xh:account';
  let chain = Promise.resolve();
  function serial(fn) { const next = chain.then(fn); chain = next.catch(() => {}); return next; }
  async function current() { return (await chrome.storage.local.get(KEY))[KEY]; }
  function session(message) {
    if (message?.type !== 'auth.session' || typeof message.token !== 'string' ||
        !/^[\x21-\x7e]{1,4096}$/.test(message.token) || typeof message.expiresAt !== 'string' ||
        !Number.isFinite(Date.parse(message.expiresAt)) || Date.parse(message.expiresAt) <= Date.now()) return null;
    const id = message.sessionId ?? message.id;
    if (id != null && (typeof id !== 'string' || !/^[\w-]{1,200}$/.test(id))) return null;
    return { token: message.token, expiresAt: new Date(message.expiresAt).toISOString(), ...(id ? { id } : {}) };
  }
  function clear(account) {
    return serial(async () => { if ((await current())?.token === account?.token) await chrome.storage.local.remove(KEY); });
  }
  async function authorized() {
    const account = await current();
    if (!account) throw new Error('login');
    if (!session({ ...account, type: 'auth.session' })) { await clear(account); throw new Error('login'); }
    if (!await chrome.permissions.contains({ origins: [ai.CLOUD_PERMISSION] })) throw new Error('permission');
    return account;
  }
  async function request(path, account, controller, body, method = 'GET') {
    const res = await fetch(ai.CLOUD_ORIGIN + '/api/v1/' + path, {
      method, headers: { Authorization: `Bearer ${account.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal,
    });
    if (res.status === 401) { await clear(account); return { error: 'login' }; }
    let data = null;
    if (res.status !== 204) {
      try { data = await readJson(res, controller); }
      catch (e) {
        // HTTP failures may be HTML; keep successful-body validation and aborts strict.
        if (res.ok || e.message !== 'format' || controller.signal.aborted) throw e;
      }
    }
    if ((await current())?.token !== account.token) return { error: 'login' };
    if (!res.ok) return { error: ai.cloudError(res.status, data), usage: ai.usage(data), resetsAt: resetDate(data) };
    return { data };
  }
  function resetDate(data) {
    const value = data?.resetsAt ?? data?.usage?.resetsAt;
    return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  }
  function safeError(e, controller) {
    return { error: ['login', 'permission', 'format', 'input'].includes(e.message) ? e.message : controller.signal.aborted ? 'timeout' : 'network' };
  }
  async function readUsage(account, controller) {
    try { return await request('usage', account, controller); }
    catch (e) {
      if ((await current())?.token !== account.token) return { error: 'login' };
      return safeError(e, controller);
    }
  }
  async function generate(message, settings, controller) {
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const account = await authorized();
      const test = message.type === 'xh-ai-test', about = message.type === 'xh-ai-about';
      let samples = [];
      if (!test && !about && settings.aiExamples !== false) {
        const h = await chrome.storage.local.get(['xh:sent', 'xh:mine']);
        samples = ai.examples(h['xh:sent'], h['xh:mine']);
      }
      const result = await request(test ? 'usage' : 'ai/x-draft', account, controller,
        test ? undefined : about ? ai.cloudAboutBody(message.input) : ai.cloudBody(message.input, samples, ai.prefs(settings)), test ? 'GET' : 'POST');
      if (result.error === 'quota' && !result.resetsAt) {
        const quota = await readUsage(account, controller);
        if (quota.error === 'login') return quota;
        if (!quota.error) result.usage = ai.usage(quota.data);
        result.resetsAt = result.usage?.resetsAt || null;
      }
      if (result.error) return result;
      if (about) {
        const text = ai.cloudAbout(result.data);
        if (text.includes(account.token)) throw new Error('format');
        return { about: text, usage: ai.usage(result.data) };
      }
      const candidates = test ? [] : ai.cloudCandidates(result.data);
      if (candidates.some(s => s.includes(account.token))) throw new Error('format');
      return { candidates, usage: ai.usage(result.data) };
    } catch (e) { return safeError(e, controller); }
    finally { clearTimeout(timer); }
  }
  async function status(refresh) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
    try {
      const account = await authorized();
      if (!refresh) return { connected: true };
      const me = await request('me', account, controller);
      if (me.error) return { connected: me.error !== 'login', ...me };
      if (typeof me.data?.email !== 'string' || me.data.email.length > 320) throw new Error('format');
      const entitlements = await request('entitlements', account, controller);
      if (entitlements.error) return { connected: entitlements.error !== 'login', ...entitlements };
      if (typeof entitlements.data?.tier !== 'string' || entitlements.data.tier.length > 50) throw new Error('format');
      const quota = await readUsage(account, controller);
      if (quota.error === 'login') return quota;
      return { connected: true, email: me.data.email, tier: entitlements.data.tier,
        usage: quota.error ? null : ai.usage(quota.data), ...(quota.error ? { usageError: quota.error } : {}) };
    } catch (e) {
      const error = safeError(e, controller), account = await current();
      return { connected: error.error !== 'login' && !!session({ ...account, type: 'auth.session' }), ...error };
    }
    finally { clearTimeout(timer); }
  }
  async function logout() {
    const account = await current();
    if (!account) return {};
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
    let revoked = false;
    try {
      await authorized();
      if (account.id) {
        const r = await request('extension-sessions/' + encodeURIComponent(account.id), account, controller, undefined, 'DELETE');
        revoked = !r.error || r.error === 'login';
      }
    } catch { /* Local sign-out still completes if remote revocation is unavailable. */ }
    finally { clearTimeout(timer); await clear(account); }
    return { warning: revoked ? null : 'revoke' };
  }
  chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
    if (!ai.CLOUD_ENABLED || sender.origin !== ai.CLOUD_ORIGIN) { reply({ success: false }); return; }
    const value = session(message);
    if (!value) { reply({ success: false }); return; }
    serial(async () => {
      if (!await chrome.permissions.contains({ origins: [ai.CLOUD_PERMISSION] })) return { success: false };
      await chrome.storage.local.set({ [KEY]: value });
      return { success: true };
    }).then(reply, () => reply({ success: false }));
    return true;
  });
  globalThis.XH.account = { generate, status, logout };
})();
