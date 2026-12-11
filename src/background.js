importScripts('lib/ai.js', 'account.js', 'lib/store.js');
const ai = globalThis.XH.ai;
const active = new Map();
async function readJson(res, controller) {
  const MAX_BYTES = 100000;
  const lenHeader = res.headers?.get?.('content-length');
  if (lenHeader != null && Number(lenHeader) > MAX_BYTES) {
    controller.abort(); throw new Error('format');
  }
  let raw = '';
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const bytes = value instanceof Uint8Array ? value : new TextEncoder().encode(String(value));
        total += bytes.byteLength;
        if (total > MAX_BYTES) {
          await reader.cancel().catch(() => {});
          controller.abort();
          throw new Error('format');
        }
        raw += decoder.decode(bytes, { stream: true });
      }
      raw += decoder.decode();
    } finally { reader.releaseLock?.(); }
  } else {
    raw = await res.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BYTES) { throw new Error('format'); }
  }
  if (controller.signal.aborted) throw new Error('timeout');
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error('format'); }
  return data;
}

function allowed(sender) {
  if (sender.id !== chrome.runtime.id) return false;
  if (sender.url === chrome.runtime.getURL('src/options/options.html') || sender.url?.startsWith(chrome.runtime.getURL('src/options/options.html') + '#')) return 'options';
  try { const u = new URL(sender.url); return sender.tab && sender.frameId === 0 && u.protocol === 'https:' && ['x.com', 'twitter.com'].includes(u.hostname) ? 'content' : false; } catch { return false; }
}
async function generate(message, sender) {
  const caller = allowed(sender);
  if (!caller || (message.type === 'xh-ai-test' && caller !== 'options') || (message.type === 'xh-ai-about' && caller !== 'content')) return { error: 'sender' };
  const id = sender.tab?.id ?? 'options';
  if (active.has(id)) throw new Error('busy');
  const controller = new AbortController();
  active.set(id, controller);
  let timer;
  try {
    const stored = await chrome.storage.local.get(['xh:settings', 'xh:aiKey']);
    const s = stored['xh:settings'] || {};
    if (s.aiEnabled !== true) throw new Error('disabled');
    const test = message.type === 'xh-ai-test', about = message.type === 'xh-ai-about';
    if (s.aiProvider === 'cloud' && ai.CLOUD_ENABLED) return await XH.account.generate(message, s, controller);
    const c = ai.config(s), credential = stored['xh:aiKey'];
    const key = c.provider === 'ollama' ? '' : credential?.base === c.base && typeof credential.key === 'string' ? credential.key : '';
    if (c.provider !== 'ollama' && !key) throw new Error('key');
    if (!await chrome.permissions.contains({ origins: [c.permission] })) throw new Error('permission');
    let samples = [];
    if (!test && !about && s.aiExamples !== false) {
      const history = await chrome.storage.local.get(['xh:sent', 'xh:mine']);
      samples = ai.examples(history['xh:sent'], history['xh:mine']);
    }
    const p = test ? { system: 'Reply OK.', user: 'Connection test.' } : about ? ai.aboutPrompt(message.input) : ai.prompt(message.input, samples, ai.prefs(s));
    const req = ai.request(c, key, p, test);
    let candidates;
    // An unreadable answer (about 1 in 30 on small models) is asked for once more; other failures are not.
    for (let attempt = 0; !candidates; attempt++) {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), 30000);
      const res = await fetch(req.url, { ...req.init, signal: controller.signal });
      if (!res.ok) return { error: 'http', status: res.status };
      // Do not return provider errors: they can contain the request or credential.
      const data = await readJson(res, controller);
      try { candidates = about ? [ai.aboutResponse(c.provider, data)] : ai.response(c.provider, data, test); }
      catch { if (attempt || test || controller.signal.aborted) throw new Error('format'); }
    }
    if (key && candidates.some(text => text.includes(key))) throw new Error('format');
    return about ? { about: candidates[0] } : { candidates };
  } catch (err) {
    const safe = ['sender', 'busy', 'disabled', 'config', 'key', 'permission', 'input', 'format', 'timeout'];
    return { error: err.message === 'format' ? 'format' : controller.signal.aborted ? 'timeout' : safe.includes(err.message) ? err.message : 'network' };
  } finally { clearTimeout(timer); active.delete(id); }
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes['xh:settings'] || changes['xh:aiKey'] || changes['xh:account'])) {
    const before = changes['xh:settings']?.oldValue || {}, after = changes['xh:settings']?.newValue || {};
    if (changes['xh:account'] || changes['xh:aiKey'] || ['aiEnabled', 'aiBase', 'aiModel', 'aiProvider', 'aiExamples'].some(k => before[k] !== after[k])) {
      for (const c of active.values()) c.abort();
    }
  }
});
// Whole texts and article bodies of saved posts (xh:savedFull) are written here only, one write after another, so
// two X tabs, or a tab and an import, never write the whole key over each other.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message || !['xh-full-write', 'xh-full-import', 'xh-full-clear', 'xh-reset'].includes(message.type)) return;
  const store = globalThis.XH.store;
  const caller = allowed(sender);
  if (message.type === 'xh-full-write') {
    if (caller !== 'content' || !Array.isArray(message.batch)) { reply({ error: 'sender' }); return; }
    const batch = message.batch.slice(0, 500).filter((i) => Array.isArray(i) && store.isId(i[0]) && Number.isFinite(i[1]));
    store.updateSavedFull(batch, store.applyFullItem).then((kept) => reply({ ok: true, kept }), () => reply({ error: 'store' }));
    return true;
  }
  if (caller !== 'options') { reply({ error: 'sender' }); return; }
  const task = message.type === 'xh-full-import' ? store.importSavedFull(message.savedFull)
    : message.type === 'xh-full-clear' ? store.clearSaved() : store.reset();
  task.then(() => reply({ ok: true }), () => reply({ error: 'store' }));
  return true;
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message || !['xh-ai-generate', 'xh-ai-test', 'xh-ai-about', 'xh-ai-options', 'xh-ai-cancel', 'xh-account-status', 'xh-account-logout', 'xh-account-options'].includes(message.type)) return;
  if (!allowed(sender)) { reply({ error: 'sender' }); return; }
  if (message.type.startsWith('xh-account-')) {
    if (!ai.CLOUD_ENABLED) { reply({ error: 'disabled' }); return; }
    if (message.type === 'xh-account-options') { chrome.tabs.create({ url: chrome.runtime.getURL('src/options/options.html#account') }); reply({}); return; }
    if (allowed(sender) !== 'options') { reply({ error: 'sender' }); return; }
    const task = message.type === 'xh-account-logout' ? XH.account.logout() : XH.account.status(message.refresh === true);
    task.then(reply, () => reply({ error: 'network' })); return true;
  }
  if (message.type === 'xh-ai-options') { chrome.runtime.openOptionsPage(); reply({}); return; }
  if (message.type === 'xh-ai-cancel') { active.get(sender.tab?.id ?? 'options')?.abort(); reply({}); return; }
  generate(message, sender).then(reply, () => reply({ error: 'busy' }));
  return true;
});
