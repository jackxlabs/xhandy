const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

class El {
  constructor(tag, doc, attrs = {}) {
    this.tag = tag; this.doc = doc; this.attrs = { ...attrs };
    this.className = ''; this.children = []; this.parentElement = null;
    this.isConnected = true; this.hidden = false; this.disabled = false; this.readOnly = false;
    this.type = ''; this.value = ''; this.checked = false; this.textContent = ''; this.innerText = '';
    this._open = false; this._listeners = new Map();
    this.style = {}; this.dataset = {}; this.title = '';
    const cls = new Set(); this.classList = { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) };
  }
  after(node) { const p = this.parentElement; if (node.parentElement) node.remove(); node.parentElement = p; p.children.splice(p.children.indexOf(this) + 1, 0, node); }
  get previousElementSibling() { const c = this.parentElement?.children || []; return c[c.indexOf(this) - 1] || null; }
  getBoundingClientRect() { return { left: 0, right: 0, top: 0, bottom: 0 }; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  append(...nodes) { for (const n of nodes) { if (n.parentElement) n.remove(); n.parentElement = this; this.children.push(n); } }
  appendChild(node) { this.append(node); return node; }
  replaceChildren(...nodes) { for (const c of this.children) c.parentElement = null; this.children = []; this.append(...nodes); }
  remove() { if (this.parentElement) { this.parentElement.children = this.parentElement.children.filter(c => c !== this); this.parentElement = null; } }
  contains(node) { for (let p = node; p; p = p.parentElement) if (p === this) return true; return false; }
  compareDocumentPosition(other) {
    if (this === other) return 0;
    if (this.contains(other)) return 4 | 16;
    if (other.contains(this)) return 2 | 8;
    const order = [];
    const walk = n => { order.push(n); for (const c of n.children) walk(c); };
    walk(this.doc || this);
    const i = order.indexOf(this), j = order.indexOf(other);
    if (i === -1 || j === -1) return 1;
    return i < j ? 4 : 2;
  }
  get isConnected() { for (let p = this; p; p = p.parentElement) if (p.tag === '#document') return true; return false; }
  set isConnected(_) {}
  matches(sel) {
    if (sel === 'button' || sel === 'a' || sel === 'form' || sel === 'nav') return this.tag === sel;
    if (sel === ':popover-open') return this._open;
    if (sel === '[data-testid^="tweetTextarea_"]') return (this.attrs['data-testid'] || '').startsWith('tweetTextarea_');
    if (sel === '[data-testid^="tweetTextarea_"][contenteditable="true"]') return (this.attrs['data-testid'] || '').startsWith('tweetTextarea_') && this.attrs.contenteditable === 'true';
    if (sel === 'textarea[aria-multiline="true"][aria-autocomplete="list"]') {
      return this.tag === 'textarea' && this.attrs['aria-multiline'] === 'true' && this.attrs['aria-autocomplete'] === 'list';
    }
    if (sel === 'button[data-slot="xds-button"]') return this.tag === 'button' && this.attrs['data-slot'] === 'xds-button';
    if (sel === '[role="dialog"]') return this.attrs.role === 'dialog';
    if (sel === '[role="menu"]') return this.attrs.role === 'menu';
    if (sel === 'article[data-testid="tweet"]') return this.tag === 'article' && this.attrs['data-testid'] === 'tweet';
    if (sel === '[data-testid="reply"]') return this.attrs['data-testid'] === 'reply';
    if (sel === 'input, textarea, [contenteditable="true"], [role="textbox"]') {
      return ['input', 'textarea'].includes(this.tag) || this.attrs.contenteditable === 'true' || this.attrs.role === 'textbox';
    }
    return false;
  }
  closest(sel) { for (let p = this; p; p = p.parentElement) if (p.matches(sel)) return p; return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = n => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } };
    walk(this); return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  showPopover() { this._open = true; }
  hidePopover() { const was = this._open; this._open = false; if (was) this.dispatch('toggle', { newState: 'closed' }); }
  focus() { this.doc.activeElement = this; }
  getClientRects() { return [{}]; }
  addEventListener(type, fn) { if (!this._listeners.has(type)) this._listeners.set(type, []); this._listeners.get(type).push(fn); }
  removeEventListener(type, fn) { this._listeners.set(type, (this._listeners.get(type) || []).filter(f => f !== fn)); }
  dispatch(type, ev = {}) {
    let stopped = false;
    const event = { target: this, isTrusted: true, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() { stopped = true; }, ...ev };
    for (const fn of [...(this._listeners.get(type) || [])]) { fn(event); if (stopped) break; }
    return event;
  }
}

// Stand-ins for XH.posts.of / XH.posts.find (src/lib/posts.js), which this fake DOM's selectors can't run.
const POST = 'article[data-testid="tweet"]';
const fakePosts = doc => ({ postOf: el => el?.closest?.(POST) || null, findPosts: () => doc.querySelectorAll(POST) });

function createDoc() {
  const byId = new Map();
  const doc = new El('#document', null);
  doc.doc = doc; doc.activeElement = null;
  doc.createElement = tag => new El(tag, doc);
  doc.getElementById = id => byId.get(id) || null;
  doc.register = (id, tag = 'input', type = '') => { const el = new El(tag, doc); el.id = id; el.type = type; byId.set(id, el); return el; };
  doc.dispatchEvent = event => doc.dispatch(event.type, event);
  return doc;
}

function loadScripts(ctx, files, { cloudEnabled, origin } = {}) {
  for (const f of files) {
    let source = fs.readFileSync(f, 'utf8');
    if (f === 'src/lib/ai.js') {
      if (typeof cloudEnabled === 'boolean') source = source.replace(/const CLOUD_ENABLED = (true|false);/, `const CLOUD_ENABLED = ${cloudEnabled};`);
      if (origin) source = source.replace("const CLOUD_ORIGIN = 'https://xhandy.app';", `const CLOUD_ORIGIN = ${JSON.stringify(origin)};`);
    }
    vm.runInContext(source, ctx);
  }
}

test('ai-options updates dropdowns on xh-lang-changed, clears key on provider switch, and saves in safe order', async () => {
  const doc = createDoc();
  for (const [id, tag, type] of [
    ['aiSource', 'fieldset'], ['aiSourceCloud', 'input', 'radio'], ['aiSourceOwn', 'input', 'radio'],
    ['aiCloudBox', 'div'], ['aiCloudSignedOut', 'div'], ['aiCloudSignedIn', 'div'],
    ['aiCloudSignedInBefore', 'span'], ['aiCloudSignedInAfter', 'span'], ['aiCloudAccount', 'a'], ['aiCloudLogin', 'button'],
    ['aiOwnFields', 'div'],
    ['aiProvider', 'select'], ['aiBase', 'input'], ['aiModel', 'input'], ['aiLanguage', 'select'],
    ['aiCustomLanguage', 'input'], ['aiTone', 'select'], ['aiExamples', 'input', 'checkbox'],
    ['aiEnabled', 'input', 'checkbox'], ['aiKey', 'input'], ['aiStatus', 'p'],
    ['aiSave', 'button'], ['aiTest', 'button'],
    ['aiAbout', 'textarea'], ['aiAvoid', 'textarea'], ['aiExtra', 'textarea'], ['aiAboutCount', 'span'], ['aiAvoidCount', 'span'],
    ['aiExtraCount', 'span'], ['aiAboutStatus', 'p'], ['aiAboutRestore', 'button'], ['aiAvoidRestore', 'button'], ['aiPrefsStatus', 'p'],
  ]) doc.register(id, tag, type);
  Object.assign(doc.getElementById('aiAbout'), { maxLength: 600 }); Object.assign(doc.getElementById('aiAvoid'), { maxLength: 800 }); Object.assign(doc.getElementById('aiExtra'), { maxLength: 500 });

  const trace = [];
  const storageListeners = [];
  const state = {
    settings: {
      aiProvider: 'openrouter', aiBase: 'https://openrouter.ai/api/v1', aiModel: 'google/gemini-3.1-flash-lite',
      aiLanguage: 'same', aiCustomLanguage: '', aiTone: 'friendly', aiExamples: true, aiEnabled: false,
      aiAbout: '', aiAboutCustom: false,
    },
    relMeta: { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, bio: null, t: 0 } },
  };
  let storedKey = { base: state.settings.aiBase, key: 'old-key' };
  const ctx = vm.createContext({
    URL, document: doc, navigator: { language: 'en-US' }, setTimeout, clearTimeout,
    chrome: {
      permissions: { request: async opts => { trace.push(['perm', opts.origins[0]]); return true; } },
      storage: {
        local: {
          get: async () => ({ 'xh:aiKey': storedKey }),
          set: async obj => { trace.push(['setKey', obj['xh:aiKey'].base]); storedKey = obj['xh:aiKey']; },
        },
        onChanged: { addListener: fn => storageListeners.push(fn) },
      },
      runtime: { sendMessage: async () => ({ candidates: [] }) },
    },
  });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js'], { cloudEnabled: true });
  ctx.XH.store = {
    get: async () => ({ settings: { ...state.settings }, relMeta: { ...state.relMeta, me: { ...state.relMeta.me } } }),
    update: async (_parts, fn) => { fn(state); trace.push(['update', state.settings.aiEnabled]); },
  };
  loadScripts(ctx, ['src/options/ai-options.js']);
  await new Promise(r => setImmediate(r));

  assert.equal(doc.getElementById('aiTone').children[0].textContent, 'Friendly');
  ctx.XH.setLang('zh');
  doc.dispatch('xh-lang-changed');
  assert.equal(doc.getElementById('aiTone').children[0].textContent, '友好');
  assert.equal(doc.getElementById('aiLanguage').children[0].textContent, '跟原帖相同');
  assert.equal(doc.getElementById('aiProvider').children.at(-1).textContent, '自定义');

  // How drafts sound: the built-in Avoid list follows the interface language until the user edits it.
  assert.equal(doc.getElementById('aiAvoid').value, ctx.XH.locales.zh.ai_avoid_default);
  assert.equal(doc.getElementById('aiAvoidCount').textContent, `${ctx.XH.locales.zh.ai_avoid_default.length}/800`);
  doc.getElementById('aiAvoid').value = '话题标签';
  doc.getElementById('aiAvoid').dispatch('input'); doc.getElementById('aiAvoid').dispatch('change');
  await new Promise(r => setImmediate(r));
  assert.deepEqual([state.settings.aiAvoidCustom, state.settings.aiAvoid], [true, '话题标签']);
  ctx.XH.setLang('en'); doc.dispatch('xh-lang-changed');
  assert.equal(doc.getElementById('aiAvoid').value, '话题标签', 'an edited list is never replaced');
  doc.getElementById('aiAvoidRestore').dispatch('click');
  await new Promise(r => setImmediate(r));
  assert.deepEqual([state.settings.aiAvoidCustom, state.settings.aiAvoid], [false, '']);
  assert.equal(doc.getElementById('aiAvoid').value, ctx.XH.locales.en.ai_avoid_default);
  doc.getElementById('aiAbout').value = 'Solar installer.'; doc.getElementById('aiAbout').dispatch('change');
  await new Promise(r => setImmediate(r));
  assert.equal(state.settings.aiAbout, 'Solar installer.');
  assert.equal(state.settings.aiAboutCustom, true);
  assert.equal(doc.getElementById('aiAboutStatus').hidden, true);
  assert.equal(doc.getElementById('aiAboutRestore').hidden, true, 'restore stays hidden when no X bio is known');
  assert.equal(doc.getElementById('aiAboutCount').textContent, '0/600', 'counter updates on input, not on change');
  doc.getElementById('aiAbout').dispatch('input');
  assert.equal(doc.getElementById('aiAboutCount').textContent, '16/600');
  doc.getElementById('aiAbout').dispatch('change'); // saves now and drops the pending typed save
  await new Promise(r => setImmediate(r));

  // About me bio states, live chrome.storage.onChanged updates, focus guard, and restore button.
  const fireStorage = async (changes) => {
    for (const fn of storageListeners) await fn(changes, 'local');
    await new Promise(r => setImmediate(r));
  };
  // 1. Unknown bio (not custom)
  state.settings.aiAbout = ''; state.settings.aiAboutCustom = false; state.relMeta.me.bio = null;
  await fireStorage({ 'xh:settings': {}, 'xh:relMeta': {} });
  assert.equal(doc.getElementById('aiAboutStatus').hidden, false);
  assert.equal(doc.getElementById('aiAboutStatus').textContent, ctx.XH.locales.en.ai_about_bio_unknown);
  assert.equal(doc.getElementById('aiAboutRestore').hidden, true);
  // 2. Known empty bio (not custom)
  state.relMeta.me.bio = '';
  await fireStorage({ 'xh:relMeta': {} });
  assert.equal(doc.getElementById('aiAboutStatus').hidden, false);
  assert.equal(doc.getElementById('aiAboutStatus').textContent, ctx.XH.locales.en.ai_about_bio_empty);
  assert.equal(doc.getElementById('aiAboutRestore').hidden, true);
  // 3. Known non-empty bio arrives via storage while box is unfocused -> fills box and shows ai_about_from_bio
  state.relMeta.me.bio = 'Building solar tools.'; state.settings.aiAbout = 'Building solar tools.';
  await fireStorage({ 'xh:relMeta': {}, 'xh:settings': {} });
  assert.equal(doc.getElementById('aiAbout').value, 'Building solar tools.');
  assert.equal(doc.getElementById('aiAboutStatus').hidden, false);
  assert.equal(doc.getElementById('aiAboutStatus').textContent, ctx.XH.locales.en.ai_about_from_bio);
  assert.equal(doc.getElementById('aiAboutRestore').hidden, true);
  // Language switch re-translates the status line.
  ctx.XH.setLang('zh'); doc.dispatch('xh-lang-changed');
  assert.equal(doc.getElementById('aiAboutStatus').textContent, ctx.XH.locales.zh.ai_about_from_bio);
  ctx.XH.setLang('en'); doc.dispatch('xh-lang-changed');
  // 4. Focus guard: storage update does not overwrite active typing in #aiAbout.
  doc.getElementById('aiAbout').focus();
  doc.getElementById('aiAbout').value = 'Typing in progress...';
  state.relMeta.me.bio = 'Newer X bio.'; state.settings.aiAbout = 'Newer X bio.';
  await fireStorage({ 'xh:relMeta': {}, 'xh:settings': {} });
  assert.equal(doc.getElementById('aiAbout').value, 'Typing in progress...', 'focused box is not overwritten');
  doc.activeElement = null;
  // 5. Typing makes it custom, hides status line, shows restore button; clicking restore brings X bio back.
  doc.getElementById('aiAbout').dispatch('input');
  assert.equal(doc.getElementById('aiAboutStatus').hidden, true);
  assert.equal(doc.getElementById('aiAboutRestore').hidden, false);
  doc.getElementById('aiAbout').dispatch('change');
  await new Promise(r => setImmediate(r));
  assert.deepEqual([state.settings.aiAboutCustom, state.settings.aiAbout], [true, 'Typing in progress...']);
  doc.getElementById('aiAboutRestore').dispatch('click');
  await new Promise(r => setImmediate(r));
  assert.deepEqual([state.settings.aiAboutCustom, state.settings.aiAbout], [false, 'Newer X bio.']);
  assert.equal(doc.getElementById('aiAbout').value, 'Newer X bio.');
  assert.equal(doc.getElementById('aiAboutStatus').hidden, false);
  assert.equal(doc.getElementById('aiAboutStatus').textContent, ctx.XH.locales.en.ai_about_from_bio);
  assert.equal(doc.getElementById('aiAboutRestore').hidden, true);

  ctx.XH.setLang('zh'); doc.dispatch('xh-lang-changed');
  trace.length = 0;

  // Switching provider clears key and turns AI off.
  doc.getElementById('aiEnabled').checked = true;
  doc.getElementById('aiProvider').value = 'openai';
  doc.getElementById('aiProvider').dispatch('change');
  assert.equal(doc.getElementById('aiKey').value, '');
  assert.equal(doc.getElementById('aiEnabled').checked, false);

  // Saving requests permission first, turns AI off, writes key, then enables AI.
  doc.getElementById('aiKey').value = 'new-secret';
  doc.getElementById('aiEnabled').checked = true;
  doc.getElementById('aiSave').dispatch('click');
  await new Promise(r => setImmediate(r));
  assert.deepEqual(trace, [
    ['perm', 'https://api.openai.com/*'],
    ['update', false],
    ['setKey', 'https://api.openai.com/v1'],
    ['update', true],
  ]);
  // Cloud configuration needs a session and must preserve the independent own-provider key.
  doc.getElementById('aiSourceCloud').checked = true; doc.getElementById('aiSourceCloud').dispatch('change');
  assert.equal(doc.getElementById('aiOwnFields').hidden, true);
  assert.equal(doc.getElementById('aiCloudBox').hidden, false);
  assert.equal(doc.getElementById('aiKey').disabled, true);
  doc.getElementById('aiEnabled').checked = true; trace.length = 0;
  doc.getElementById('aiSave').dispatch('click'); await new Promise(r => setImmediate(r));
  assert.equal(doc.getElementById('aiStatus').textContent, ctx.XH.t('ai_error_login'));
  assert.equal(storedKey.key, 'new-secret');
  ctx.chrome.runtime.sendMessage = async () => ({ connected: true }); trace.length = 0;
  doc.getElementById('aiSave').dispatch('click'); await new Promise(r => setImmediate(r));
  assert.deepEqual(trace, [['perm', 'https://xhandy.app/*'], ['update', false], ['update', true]]);
  assert.equal(state.settings.aiProvider, 'cloud');
  assert.equal(storedKey.key, 'new-secret'); assert.equal(state.settings.aiConfigured, true);
  state.settings.aiConfigured = false;
  doc.getElementById('aiSourceOwn').checked = true; doc.getElementById('aiSourceOwn').dispatch('change');
  assert.equal(doc.getElementById('aiProvider').value, 'openai', 'switching back to own restores previous preset');
  doc.getElementById('aiProvider').value = 'custom'; doc.getElementById('aiProvider').dispatch('change');
  trace.length = 0;
  doc.getElementById('aiSave').dispatch('click'); await new Promise(r => setImmediate(r));
  assert.equal(state.settings.aiEnabled, false); assert.equal(state.settings.aiConfigured, true);
  assert.deepEqual(trace, [['update', false]]);
  assert.equal(storedKey.key, 'new-secret');
});

// The first element under root (inclusive) with this class, or null.
function find(root, cls) {
  if ((root.className || '').split(' ').includes(cls)) return root;
  for (const c of root.children) { const hit = find(c, cls); if (hit) return hit; }
  return null;
}
const layoutStub = { getComputedStyle: () => ({ display: 'block', flexDirection: 'row', gridTemplateColumns: 'none', direction: 'ltr' }) };

test('ai-composer mounts one button outside SEL.textarea, keeps tone, language and rewrites in the panel, guards Alt+R/Esc, and cancels on close', async () => {
  const doc = createDoc();
  const tweet = new El('article', doc, { 'data-testid': 'tweet' });
  const replyBtn = new El('button', doc, { 'data-testid': 'reply' });
  tweet.append(replyBtn);
  const dialog = new El('div', doc, { role: 'dialog' });
  const labelWrap = new El('div', doc, { 'data-testid': 'tweetTextarea_0_label' });
  const richWrap = new El('div', doc, { 'data-testid': 'tweetTextarea_0RichTextInputContainer' });
  const box = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true', role: 'textbox' });
  richWrap.append(box); labelWrap.append(richWrap); dialog.append(labelWrap);
  doc.append(tweet, dialog);

  const sentMessages = [];
  let resolveGenerate;
  const settings = { aiEnabled: true, aiLanguage: 'same', aiTone: 'friendly', aiCustomLanguage: '', aiButton: true };
  const ctx = vm.createContext({
    URL, ...layoutStub,
    document: doc, location: { href: 'https://x.com/home', pathname: '/home' },
    window: { getSelection: () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} }) },
    chrome: {
      runtime: {
        sendMessage: msg => {
          sentMessages.push(msg);
          if (msg.type === 'xh-ai-generate') return new Promise(r => { resolveGenerate = r; });
          return Promise.resolve({});
        },
      },
    },
  });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js']);
  ctx.XH.setLang('en');

  const SEL = {
    editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]',
    dialog: '[role="dialog"]',
    reply: '[data-testid="reply"]',
    textarea: '[data-testid^="tweetTextarea_"]',
  };
  const composer = ctx.XH.createAiComposer({ ...fakePosts(doc),
    selectors: SEL,
    state: () => ({ settings }),
    context: a => (a === tweet ? { id: '1', handle: 'alice', name: 'Alice', parent: 'Original post' } : null),
    checkDup() {},
  });
  composer.refresh();
  assert.equal(find(doc, 'xh-ai-draft'), null, 'no button in dialog before reply');
  doc.dispatch('click', { target: replyBtn });

  // 1) One button, in a row of its own after the editor's wrappers (outside every SEL.textarea), and no panel until opened.
  const chip = find(doc, 'xh-ai-draft'), row = find(doc, 'xh-ai-row');
  assert.ok(chip && row, 'button mounted');
  assert.equal(chip.parentElement, row); assert.equal(row.parentElement, dialog); assert.equal(row.previousElementSibling, labelWrap);
  assert.equal(chip.closest(SEL.textarea), null);
  assert.equal(chip.textContent, 'AI draft'); assert.equal(chip.getAttribute('aria-label'), 'AI draft (Alt+G)');
  assert.equal(find(doc, 'xh-ai-panel'), null, 'the panel is only in the page while open');
  assert.equal(doc.children.filter(c => c !== tweet && c !== dialog).length, 0);

  // 2) Non-Element target does not throw, and Alt+R does not wipe replyContext.
  assert.doesNotThrow(() => doc.dispatch('keydown', { key: 'r', target: {} }));
  doc.dispatch('click', { target: replyBtn });
  doc.dispatch('keydown', { key: 'r', altKey: true, target: dialog });

  // 3) The button opens the panel (outside SEL.textarea) and drafts with preserved context; tone and language are in its header.
  let secondEscFired = false;
  doc.addEventListener('keydown', e => { if (e.key === 'Escape') secondEscFired = true; });
  chip.dispatch('click');
  const panel = find(doc, 'xh-ai-panel');
  assert.ok(panel && panel._open, 'panel open'); assert.equal(panel.closest(SEL.textarea), null);
  assert.equal(chip.getAttribute('aria-expanded'), 'true');
  assert.equal(sentMessages[0].type, 'xh-ai-generate');
  assert.equal(sentMessages[0].input.parent, 'Original post');
  assert.equal(sentMessages[0].input.tone, 'friendly');
  const [tone, language] = find(panel, 'xh-ai-selects').children;
  assert.equal(tone.getAttribute('aria-label'), 'Tone'); assert.equal(language.getAttribute('aria-label'), 'Output language');
  assert.ok(!language.children.some(o => o.value === 'custom'), 'no custom language without one set');
  assert.equal(find(panel, 'xh-ai-rewrites').hidden, true, 'no rewrites for an empty box');
  assert.equal(find(panel, 'xh-ai-close').textContent, 'Close');

  // While in-flight, another Alt+G opens panel with busy status instead of silent no-op.
  panel._open = false;
  doc.dispatch('keydown', { altKey: true, code: 'KeyG', target: box });
  assert.equal(panel._open, true);
  assert.equal(panel.children[2].textContent, ctx.XH.t('ai_error_busy'));

  // Pressing Escape closes popover, blocks later Escape listeners, sends xh-ai-cancel and takes the panel out of the page.
  doc.dispatch('keydown', { key: 'Escape', target: box });
  assert.equal(panel._open, false);
  assert.equal(secondEscFired, false);
  assert.equal(sentMessages.at(-1).type, 'xh-ai-cancel');
  assert.equal(panel.parentElement, null);
  assert.equal(chip.getAttribute('aria-expanded'), 'false');
  resolveGenerate({ error: 'timeout' });
  await new Promise(r => setImmediate(r));

  // 4) A custom language shows once set; text in the box shows the rewrite buttons, which send their action.
  settings.aiCustomLanguage = 'Spanish';
  composer.refresh();
  box.innerText = 'My draft'; box.dispatch('input');
  const asked = sentMessages.length;
  chip.dispatch('click');
  assert.equal(sentMessages.length, asked, 'with text in the box the button only opens the panel');
  assert.equal(panel._open, true); assert.equal(panel.children[2].textContent, ctx.XH.t('ai_pick'));
  assert.equal(find(panel, 'xh-ai-regenerate').textContent, 'Draft a reply');
  assert.ok(find(panel, 'xh-ai-selects').children[1].children.some(o => o.value === 'custom'));
  const rewrites = find(panel, 'xh-ai-rewrites');
  assert.equal(rewrites.hidden, false);
  assert.equal(doc.activeElement, rewrites.children[0]);
  assert.deepEqual(rewrites.children.map(b => b.dataset.action), ['polish', 'shorten', 'translate', 'casual']);
  // A tone picked in the panel is used for the next request and stays when the panel is rebuilt.
  const pickedTone = find(panel, 'xh-ai-selects').children[0];
  pickedTone.value = 'humorous'; pickedTone.dispatch('change');
  rewrites.children[1].dispatch('click');
  assert.equal(sentMessages.at(-1).input.action, 'shorten'); assert.equal(sentMessages.at(-1).input.tone, 'humorous');
  resolveGenerate({ candidates: ['A', 'B', 'C'] }); await new Promise(r => setImmediate(r));
  assert.equal(find(panel, 'xh-ai-regenerate').textContent, 'Regenerate');
  find(panel, 'xh-ai-regenerate').dispatch('click');
  assert.equal(sentMessages.at(-1).input.action, 'shorten', 'regenerate repeats the last action');
  resolveGenerate({ candidates: ['A', 'B', 'C'] }); await new Promise(r => setImmediate(r));
  ctx.XH.setLang('zh'); composer.refresh();
  assert.equal(find(panel, 'xh-ai-selects').children[0].value, 'humorous');
  assert.equal(chip.textContent, 'AI 草稿');

  // 5) The setting off takes the button out; Alt+G still drafts, and the panel leaves the page again on close.
  settings.aiButton = false; composer.refresh();
  assert.equal(find(doc, 'xh-ai-draft'), null); assert.equal(find(doc, 'xh-ai-row'), null);
  box.innerText = ''; doc.activeElement = box;
  const before = sentMessages.length;
  doc.dispatch('keydown', { altKey: true, code: 'KeyG', target: box });
  assert.equal(sentMessages.length, before + 1); assert.equal(sentMessages.at(-1).input.action, 'reply');
  assert.equal(panel._open, true);
  resolveGenerate({ candidates: ['A', 'B', 'C'] }); await new Promise(r => setImmediate(r));
  doc.dispatch('keydown', { key: 'Escape', target: box });
  assert.equal(panel.parentElement, null);
  assert.equal(find(doc, 'xh-ai-draft'), null);
  settings.aiButton = true; composer.refresh();
  assert.ok(find(doc, 'xh-ai-draft'));
});

test('ai-composer puts the button in X\'s composer toolbar, after the icons, found from the file input', async () => {
  const doc = createDoc();
  const tweet = new El('article', doc, { 'data-testid': 'tweet' });
  const replyBtn = new El('button', doc, { 'data-testid': 'reply' });
  tweet.append(replyBtn);
  const dialog = new El('div', doc, { role: 'dialog' });
  const rowEl = new El('div', doc), label = new El('div', doc, { 'data-testid': 'tweetTextarea_0_label' });
  const box = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true' });
  label.append(box); rowEl.append(new El('div', doc), label);
  const toolbar = new El('div', doc), icons = new El('nav', doc), photo = new El('div', doc), file = new El('input', doc, { type: 'file' });
  const send = new El('button', doc, { 'data-testid': 'tweetButton' }), sendWrap = new El('div', doc);
  photo.append(file); icons.append(photo); sendWrap.append(send); toolbar.append(icons, sendWrap);
  dialog.append(rowEl, toolbar); doc.append(tweet, dialog);
  // This fake DOM's matches() knows only a few selectors; teach it the two the toolbar search uses.
  const matches = El.prototype.matches;
  El.prototype.matches = function (sel) {
    if (sel === 'input[type="file"]') return this.tag === 'input' && this.attrs.type === 'file';
    if (sel === '[data-testid="tweetButton"]') return this.attrs['data-testid'] === 'tweetButton';
    return matches.call(this, sel);
  };
  try {
    const ctx = vm.createContext({ URL, ...layoutStub, document: doc, location: { href: 'https://x.com/home', pathname: '/home' },
      window: { getSelection: () => ({ rangeCount: 0 }) }, chrome: { runtime: { sendMessage: async () => ({}) } } });
    loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js']);
    ctx.XH.setLang('en');
    const composer = ctx.XH.createAiComposer({ ...fakePosts(doc), state: () => ({ settings: { aiEnabled: true, aiLanguage: 'same', aiTone: 'friendly' } }),
      selectors: { editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]', textarea: '[data-testid^="tweetTextarea_"]', dialog: '[role="dialog"]', reply: '[data-testid="reply"]', send: '[data-testid="tweetButton"]' },
      context: a => (a === tweet ? { id: '1', parent: 'post' } : null), checkDup() {} });
    doc.dispatch('click', { target: replyBtn });
    composer.refresh();
    const chip = find(doc, 'xh-ai-draft');
    assert.equal(chip.parentElement, toolbar); assert.equal(chip.previousElementSibling, icons);
    assert.ok(chip.classList.contains('xh-ai-tool'));
    assert.equal(find(doc, 'xh-ai-row'), null);
    assert.ok(!rowEl.children.includes(chip), 'never on the editor row');
    composer.refresh();
    assert.deepEqual(toolbar.children, [icons, chip, sendWrap], 'refresh keeps it in place');
  } finally { El.prototype.matches = matches; }
});

test('ai-composer clips oversized original posts to <=10000 chars with ellipsis before sending', async () => {
  const doc = createDoc();
  const tweet = new El('article', doc, { 'data-testid': 'tweet' });
  const replyBtn = new El('button', doc, { 'data-testid': 'reply' });
  tweet.append(replyBtn);
  const dialog = new El('div', doc, { role: 'dialog' });
  const box = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true', role: 'textbox' });
  dialog.append(box);
  doc.append(tweet, dialog);

  const sent = [];
  const longParent = '🔥'.repeat(6000); // 12000 UTF-16 code units
  const settings = { aiEnabled: true, aiLanguage: 'same', aiTone: 'friendly', aiCustomLanguage: '' };
  const ctx = vm.createContext({
    URL, ...layoutStub,
    document: doc, location: { href: 'https://x.com/home', pathname: '/home' },
    window: { getSelection: () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} }) },
    chrome: { runtime: { sendMessage: async msg => { sent.push(msg); return { candidates: ['A', 'B', 'C'] }; } } },
  });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js']);
  ctx.XH.setLang('en');

  const composer = ctx.XH.createAiComposer({ ...fakePosts(doc),
    selectors: {
        editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]',
      dialog: '[role="dialog"]',
      reply: '[data-testid="reply"]',
      textarea: '[data-testid^="tweetTextarea_"]',
    },
    state: () => ({ settings }),
    context: a => (a === tweet ? { id: '2', handle: 'bob', name: 'Bob', parent: longParent } : null),
    checkDup() {},
  });
  composer.refresh();
  doc.dispatch('click', { target: replyBtn });
  find(doc, 'xh-ai-draft').dispatch('click');
  await new Promise(r => setImmediate(r));

  assert.equal(sent.length, 1);
  assert.ok(sent[0].input.parent.length <= 10000);
  assert.ok(sent[0].input.parent.endsWith('…'));
  assert.doesNotThrow(() => ctx.XH.ai.input(sent[0].input));
});

test('AI off: no button and Alt+G does nothing, even before AI was ever set up; quota and login failures have actionable controls', async () => {
  const doc = createDoc(), dialog = new El('div', doc, { role: 'dialog' });
  const box = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true' });
  const tweet = new El('article', doc, { 'data-testid': 'tweet' });
  const replyBtn = new El('button', doc, { 'data-testid': 'reply' });
  tweet.append(replyBtn);
  dialog.append(tweet, box); doc.append(dialog);
  const settings = { aiEnabled: false, aiConfigured: false, aiLanguage: 'English', aiTone: 'friendly' };
  const messages = [];
  let response = { error: 'quota', resetsAt: '2099-01-01T12:00:00Z' };
  const ctx = vm.createContext({ URL, ...layoutStub, document: doc, location: { href: 'https://x.com/home', pathname: '/home' },
    window: { getSelection: () => ({ rangeCount: 0 }) }, chrome: { runtime: { sendMessage: async msg => { messages.push(msg); return response; } } } });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js'], { cloudEnabled: true });
  ctx.XH.setLang('en');
  const composer = ctx.XH.createAiComposer({ ...fakePosts(doc), selectors: { editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]', textarea: '[data-testid^="tweetTextarea_"]', dialog: '[role="dialog"]', reply: '[data-testid="reply"]' },
    state: () => ({ settings }), context: () => ({ parent: 'topic' }), checkDup() {} });
  doc.dispatch('click', { target: replyBtn });
  composer.refresh();
  assert.equal(find(doc, 'xh-ai-draft'), null, 'no AI button while AI is off, also before it was ever set up');
  let prevented = false;
  doc.activeElement = box;
  doc.dispatch('keydown', { altKey: true, code: 'KeyG', target: box, preventDefault() { prevented = true; } });
  assert.equal(prevented, false, 'Alt+G is left to the page while AI is off');
  assert.equal(find(doc, 'xh-ai-panel'), null);
  assert.equal(messages.length, 0);
  settings.aiEnabled = true; settings.aiConfigured = true;
  doc.dispatch('click', { target: replyBtn });
  composer.refresh();
  const chip = find(doc, 'xh-ai-draft');
  assert.ok(chip, 'the button appears once AI is on');
  chip.dispatch('click');
  const panel = find(doc, 'xh-ai-panel'), status = panel.children[2], results = panel.children[3], remaining = find(panel, 'xh-ai-remaining');
  chip.dispatch('click'); await new Promise(r => setImmediate(r));
  assert.match(status.textContent, /2099/);
  assert.equal(results.children[0].href, 'https://xhandy.app/en/pricing');
  assert.equal(box.innerText, '');
  response = { error: 'login' };
  chip.dispatch('click'); await new Promise(r => setImmediate(r));
  assert.match(status.textContent, /sign in/);
  results.children[0].dispatch('click'); assert.equal(messages.at(-1).type, 'xh-account-options');
  response = { error: 'cloud_unavailable' };
  chip.dispatch('click'); await new Promise(r => setImmediate(r));
  assert.equal(status.textContent, ctx.XH.t('ai_error_cloud_unavailable'));
  results.children[0].dispatch('click'); assert.equal(messages.at(-1).type, 'xh-ai-options');
  for (const used of [1, 31]) {
    response = { candidates: ['A', 'B', 'C'], usage: { used, limit: 30 } };
    chip.dispatch('click'); await new Promise(r => setImmediate(r));
    assert.equal(remaining.textContent, ctx.XH.t('ai_remaining', { n: Math.max(0, 30 - used) }));
    assert.equal(box.innerText, '');
  }
  response = { error: 'cloud_unavailable' };
  chip.dispatch('click'); await new Promise(r => setImmediate(r));
  assert.equal(remaining.textContent, '');
  settings.aiEnabled = false; composer.refresh();
  assert.equal(find(doc, 'xh-ai-draft'), null);
});

test('account login requests permission before opening localized URL; denial opens no tab', async () => {
  const doc = createDoc(), trace = [];
  for (const id of ['accountLogin', 'accountLogout', 'accountRefresh', 'accountUpgrade', 'accountManage', 'accountStatus', 'accountChooseAi', 'sec-account']) doc.register(id);
  doc.getElementById('sec-account').hidden = true;
  let granted = false, reply = { error: 'login' }, changed;
  const ctx = vm.createContext({ URL, document: doc, CustomEvent: class { constructor(type) { this.type = type; } },
    chrome: { permissions: { request: async p => { trace.push(['permission', p.origins[0]]); return granted; } },
      runtime: { id: 'fixture-id', sendMessage: async () => reply }, tabs: { create: async p => trace.push(['tab', p.url]) },
      storage: { onChanged: { addListener: f => changed = f } } } });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js'], { cloudEnabled: true }); ctx.XH.setLang('zh');
  loadScripts(ctx, ['src/options/account-options.js']); await new Promise(r => setImmediate(r));
  doc.getElementById('accountLogin').dispatch('click'); await new Promise(r => setImmediate(r));
  assert.deepEqual(trace, [['permission', 'https://xhandy.app/*']]);
  assert.equal(doc.getElementById('accountStatus').textContent, ctx.XH.t('ai_error_permission'));
  granted = true; trace.length = 0;
  doc.getElementById('accountLogin').dispatch('click'); await new Promise(r => setImmediate(r));
  assert.deepEqual(trace, [['permission', 'https://xhandy.app/*'], ['tab', 'https://xhandy.app/zh/login?client=extension&extension_id=fixture-id']]);
  reply = { connected: true, email: 'fixture@example.test', tier: 'free', usage: { used: 3, limit: 30, resetsAt: '2099-01-01' } };
  changed({ 'xh:account': {} }, 'local'); await new Promise(r => setImmediate(r));
  assert.match(doc.getElementById('accountStatus').textContent, /3 \/ 30/);
  assert.equal(doc.getElementById('accountUpgrade').hidden, false);
  assert.equal(doc.getElementById('accountLogin').hidden, true);
});

function accountUi(sendMessage, origin) {
  const doc = createDoc();
  for (const id of ['accountLogin', 'accountLogout', 'accountRefresh', 'accountUpgrade', 'accountManage', 'accountStatus', 'accountChooseAi', 'sec-account']) doc.register(id);
  let changed;
  const permissions = [], tabs = [];
  const ctx = vm.createContext({ URL, document: doc, CustomEvent: class { constructor(type) { this.type = type; } },
    chrome: { runtime: { id: 'fixture', sendMessage },
      permissions: { request: async p => { permissions.push(p.origins[0]); return true; } },
      tabs: { create: async p => tabs.push(p.url) }, storage: { onChanged: { addListener: f => changed = f } } } });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js'], { cloudEnabled: true, origin });
  ctx.XH.setLang('en'); loadScripts(ctx, ['src/options/account-options.js']);
  return { doc, ctx, permissions, tabs, changed: value => changed({ 'xh:account': value }, 'local') };
}
const settle = () => new Promise(r => setImmediate(r));

test('logout notice survives storage events before and after reply and subsequent UI refreshes', async () => {
  for (const warning of [null, 'revoke']) for (const timing of ['before', 'after']) {
    let connected = true, resolveLogout;
    const ui = accountUi(msg => msg.type === 'xh-account-logout' ? new Promise(r => resolveLogout = r)
      : Promise.resolve(connected ? { connected: true } : { error: 'login' }));
    await settle(); ui.doc.getElementById('accountLogout').dispatch('click'); connected = false;
    if (timing === 'before') { ui.changed({ oldValue: { token: 'fixture' } }); await settle(); }
    resolveLogout({ warning }); await settle();
    if (timing === 'after') { ui.changed({ oldValue: { token: 'fixture' } }); await settle(); }
    for (const event of ['xh-section-changed', 'xh-options-loaded', 'xh-lang-changed']) { ui.doc.dispatch(event); await settle(); }
    assert.equal(ui.doc.getElementById('accountStatus').textContent, ui.ctx.XH.t(warning ? 'account_revoke_warning' : 'account_logged_out'));
    assert.equal(ui.doc.getElementById('accountManage').hidden, !warning);
    assert.equal(ui.doc.getElementById('accountManage').href, 'https://xhandy.app/en/account');
    assert.equal(ui.doc.getElementById('accountLogin').hidden, false);
    assert.equal(ui.doc.getElementById('accountLogout').hidden, true);
    connected = true; ui.changed({ newValue: { token: 'new-fixture' } }); await settle();
    assert.equal(ui.doc.getElementById('accountStatus').textContent, ui.ctx.XH.t('account_connected'));
  }
});

test('connected account errors retain retry and logout controls and localized failure message', async () => {
  for (const error of ['network', 'timeout', 'cloud_unavailable', 'rate', 'permission']) {
    const messages = [], ui = accountUi(async msg => { messages.push(msg); return { connected: true, error }; });
    await settle();
    assert.equal(ui.doc.getElementById('accountStatus').textContent, ui.ctx.XH.t('ai_error_' + error));
    for (const id of ['accountRefresh', 'accountLogout', 'accountManage']) assert.equal(ui.doc.getElementById(id).hidden, false);
    assert.equal(ui.doc.getElementById('accountLogin').hidden, true);
    ui.doc.getElementById('accountRefresh').dispatch('click'); await settle();
    assert.equal(messages.at(-1).refresh, true);
  }
});

test('local cloud login permission omits port but login URL preserves it', async () => {
  const ui = accountUi(async () => ({ error: 'login' }), 'http://127.0.0.1:45678'); await settle();
  // A user who never signed in sees no "sign in again" line and no "choose Xhandy Cloud" link yet.
  assert.equal(ui.doc.getElementById('accountStatus').textContent, '');
  assert.equal(ui.doc.getElementById('accountChooseAi').hidden, true);
  ui.doc.getElementById('accountLogin').dispatch('click'); await settle();
  assert.deepEqual(ui.permissions, ['http://127.0.0.1/*']);
  assert.equal(ui.tabs[0], 'http://127.0.0.1:45678/en/login?client=extension&extension_id=fixture');
});

test('privacy summaries match the shipped account and cloud state in both languages', () => {
  const ctx = vm.createContext({}); loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js']);
  const cloudOn = /const CLOUD_ENABLED = true;/.test(fs.readFileSync(require('node:path').join(__dirname, '..', 'src/lib/ai.js'), 'utf8'));
  assert.equal(cloudOn, true, 'shipped build enables Xhandy Cloud');
  for (const lang of ['en', 'zh']) {
    ctx.XH.setLang(lang);
    // With the account off, the summaries must not promise a sign-in that the build does not have;
    // with it on, every summary must disclose xhandy.app.
    for (const key of ['opt_intro', 'pop_data']) {
      if (cloudOn) assert.match(ctx.XH.t(key), /xhandy\.app/);
      else assert.doesNotMatch(ctx.XH.t(key), /xhandy\.app/);
    }
    if (cloudOn) {
      for (const prefix of ['pop_data_out_', 'pop_data_in_']) {
        const text = ctx.XH.t(prefix + 'before') + ctx.XH.t(prefix + 'link') + ctx.XH.t(prefix + 'after');
        assert.match(text, /xhandy\.app/);
      }
    }
    for (const key of ['opt_data_disclosure', 'ai_notice']) {
      if (cloudOn) assert.match(ctx.XH.t(key), /xhandy\.app/);
      else assert.doesNotMatch(ctx.XH.t(key), /xhandy\.app|Xhandy Cloud|Xhandy 云端/);
    }
  }
});

test('late pre-logout status cannot replace the notice; a newer login wins over pending logout', async () => {
  let connected = true, deferStatus = false, resolveStatus, resolveLogout;
  const ui = accountUi(msg => {
    if (msg.type === 'xh-account-logout') return new Promise(r => resolveLogout = r);
    if (deferStatus) { deferStatus = false; return new Promise(r => resolveStatus = r); }
    return Promise.resolve(connected ? { connected: true } : { error: 'login' });
  });
  await settle(); deferStatus = true;
  ui.doc.getElementById('accountRefresh').dispatch('click');
  ui.doc.getElementById('accountLogout').dispatch('click'); connected = false;
  resolveLogout({ warning: 'revoke' }); await settle();
  resolveStatus({ connected: true, email: 'old@example.test', tier: 'free' }); await settle();
  assert.equal(ui.doc.getElementById('accountStatus').textContent, ui.ctx.XH.t('account_revoke_warning'));
  connected = true; ui.changed({ newValue: { token: 'second' } }); await settle();
  ui.doc.getElementById('accountLogout').dispatch('click');
  ui.changed({ newValue: { token: 'third' } }); await settle();
  resolveLogout({ warning: 'revoke' }); await settle();
  assert.equal(ui.doc.getElementById('accountStatus').textContent, ui.ctx.XH.t('account_connected'));
  assert.equal(ui.doc.getElementById('accountLogout').hidden, false);
});

test('ai-composer on modern <form><textarea>: mounts below row, inserts via execCommand, falls back to copy with selection', async () => {
  const doc = createDoc();
  const tweet = new El('article', doc, { 'data-testid': 'tweet' });
  const replyLink = new El('a', doc, { href: '/compose/post?in_reply_to=111' });
  tweet.append(replyLink);

  const dialog = new El('div', doc, { role: 'dialog' }); dialog.tagName = 'DIV';
  const form = new El('form', doc); form.tagName = 'FORM';
  const cmpRow = new El('div', doc); cmpRow.tagName = 'DIV'; cmpRow._flex = true;
  const av = new El('div', doc); av.tagName = 'DIV';
  const editWrap = new El('div', doc); editWrap.tagName = 'DIV';
  const ta = new El('textarea', doc, { 'aria-multiline': 'true', 'aria-autocomplete': 'list' });
  ta.tagName = 'TEXTAREA';
  ta.selectionStart = 0; ta.selectionEnd = 0;
  ta.setSelectionRange = (s, e) => { ta.selectionStart = s; ta.selectionEnd = e; };
  ta.select = () => { ta.selectionStart = 0; ta.selectionEnd = ta.value.length; };
  editWrap.append(ta);
  const sendBtn = new El('button', doc, { 'data-slot': 'xds-button' }); sendBtn.tagName = 'BUTTON';
  cmpRow.append(av, editWrap, sendBtn);
  form.append(cmpRow);
  dialog.append(form);
  doc.append(tweet, dialog);

  const origCreate = doc.createElement;
  doc.createElement = tag => {
    const el = origCreate(tag);
    el.tagName = tag.toUpperCase();
    el.selectionStart = 0; el.selectionEnd = 0;
    el.select = () => { el.selectionStart = 0; el.selectionEnd = el.value.length; };
    return el;
  };
  let execOk = true;
  const execCalls = [];
  doc.execCommand = (cmd, _ui, val) => {
    execCalls.push([cmd, val]);
    if (cmd === 'copy') return true;
    if (cmd !== 'insertText' || !execOk) return false;
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + val + ta.value.slice(e);
    ta.selectionStart = ta.selectionEnd = s + val.length;
    return true;
  };

  let syntheticEvents = 0;
  for (const type of ['input', 'paste', 'click']) {
    ta.addEventListener(type, e => { if (!e.isTrusted) syntheticEvents++; });
  }
  const origMatches = El.prototype.matches;
  El.prototype.matches = function (sel) {
    if (sel === 'form textarea[aria-multiline="true"][aria-autocomplete="list"]') {
      return this.tag === 'textarea' && this.attrs['aria-multiline'] === 'true' && this.attrs['aria-autocomplete'] === 'list' && !!this.closest('form');
    }
    if (sel === 'form') return this.tag === 'form';
    if (sel === 'a[href^="/compose/post?in_reply_to="]') return this.tag === 'a' && (this.attrs.href || '').startsWith('/compose/post?in_reply_to=');
    if (sel === 'button[data-slot="xds-button"]') return this.tag === 'button' && this.attrs['data-slot'] === 'xds-button';
    return origMatches.call(this, sel);
  };
  try {
    const sentMessages = [];
    const dupChecked = [];
    const copied = [];
    const settings = { aiEnabled: true, aiLanguage: 'same', aiTone: 'friendly', aiCustomLanguage: '', aiButton: true };
    const ctx = vm.createContext({
      URL,
      getComputedStyle: el => ({ display: el._flex ? 'flex' : 'block', flexDirection: 'row', gridTemplateColumns: 'none', direction: 'ltr' }),
      navigator: { platform: 'Linux', clipboard: { writeText: async text => { copied.push(text); } } },
      document: doc, location: { href: 'https://x.com/home', pathname: '/home' },
      window: { getSelection: () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} }) },
      setTimeout: fn => { fn(); return 0; }, clearTimeout() {},
      chrome: {
        runtime: {
          sendMessage: async msg => {
            sentMessages.push(msg);
            if (msg.type === 'xh-ai-generate') return { candidates: ['Draft one.', 'Draft two.', 'Draft three.'] };
            return {};
          },
        },
      },
    });
    loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js']);
    ctx.XH.setLang('en');

    const SEL = {
      editor: 'form textarea[aria-multiline="true"][aria-autocomplete="list"]',
      textarea: 'form textarea[aria-multiline="true"][aria-autocomplete="list"]',
      dialog: '[role="dialog"]',
      reply: 'a[href^="/compose/post?in_reply_to="]',
      send: 'button[data-slot="xds-button"]',
    };
    const composer = ctx.XH.createAiComposer({
      postOf: el => el?.closest?.('article[data-testid="tweet"]') || null,
      findPosts: () => doc.querySelectorAll('article[data-testid="tweet"]'),
      selectors: SEL,
      state: () => ({ settings }),
      context: a => (a === tweet ? { id: '111', handle: 'alice', name: 'Alice', parent: 'Original post', lang: 'en' } : null),
      checkDup: text => dupChecked.push(text),
    });
    doc.dispatch('click', { target: replyLink });
    composer.refresh();

    // 1) Row sits below the flex row cmpRow (not inside editWrap beside avatar).
    const chip = find(doc, 'xh-ai-draft'), row = find(doc, 'xh-ai-row');
    assert.ok(chip && row);
    assert.equal(row.parentElement, form);
    assert.equal(row.previousElementSibling, cmpRow);

    // 2) Reply draft inserts at caret in textarea via execCommand('insertText'), reads value not innerText.
    ta.innerText = 'WRONG_INNERTEXT';
    ta.value = 'Hi ';
    ta.focus();
    ta.setSelectionRange(3, 3);
    ta.dispatch('input');
    doc.dispatch('click', { target: replyLink });
    // Opening with text opens the panel without generating.
    chip.dispatch('click');
    assert.equal(sentMessages.length, 0);
    const panel = find(doc, 'xh-ai-panel');
    assert.equal(find(panel, 'xh-ai-rewrites').hidden, false);
    // Click "Draft a reply" (regenerate button) to generate reply candidates.
    find(panel, 'xh-ai-regenerate').dispatch('click');
    await settle();
    assert.equal(sentMessages.at(-1).input.text, 'Hi ');
    find(panel, 'xh-ai-results').children[0].dispatch('click');
    assert.equal(ta.value, 'Hi Draft one.');
    assert.equal(dupChecked.at(-1), 'Hi Draft one.');
    assert.deepEqual(execCalls.at(-1), ['insertText', 'Draft one.']);

    // 3) Rewrite replaces the entire textarea value.
    chip.dispatch('click');
    find(panel, 'xh-ai-rewrites').children[0].dispatch('click');
    await settle();
    assert.equal(sentMessages.at(-1).input.action, 'polish');
    find(panel, 'xh-ai-results').children[1].dispatch('click');
    assert.equal(ta.value, 'Draft two.');
    assert.equal(dupChecked.at(-1), 'Draft two.');

    // 4) When execCommand('insertText') returns false, keeps selection and falls back to copied/Ctrl+V.
    execOk = false;
    chip.dispatch('click');
    find(panel, 'xh-ai-rewrites').children[0].dispatch('click');
    await settle();
    find(panel, 'xh-ai-results').children[2].dispatch('click');
    await settle();
    assert.equal(ta.value, 'Draft two.', 'textarea unchanged until user pastes');
    assert.equal(ta.selectionStart, 0);
    assert.equal(ta.selectionEnd, 'Draft two.'.length);
    assert.equal(copied.at(-1), 'Draft three.');
    assert.ok(find(panel, 'xh-ai-note'));
    // Trusted user paste closes panel and runs checkDup on textarea.value.
    ta.value = 'Draft three.';
    ta.dispatch('paste', { isTrusted: true });
    assert.equal(panel._open, false);
    assert.equal(dupChecked.at(-1), 'Draft three.');
    assert.equal(syntheticEvents, 0, 'never dispatches synthetic input, paste or click');
  } finally {
    El.prototype.matches = origMatches;
  }
});

test('ai-composer Draft.js (contenteditable) keeps original lineBelow and .find send-button choice', () => {
  // 1) Old lineBelow stops at outerOf(box) when its immediate parent is display:block, even if a grandparent is display:flex.
  const doc = createDoc();
  const outerFlex = new El('div', doc); outerFlex._flex = true;
  const blockCol = new El('div', doc);
  const labelWrap = new El('div', doc, { 'data-testid': 'tweetTextarea_0_label' });
  const box = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true' });
  labelWrap.append(box);
  // Two matching send buttons: Draft.js sendNear must pick the FIRST one (.find), not the last (.at(-1)).
  const firstSend = new El('button', doc, { 'data-testid': 'tweetButton' });
  const secondSend = new El('button', doc, { 'data-testid': 'tweetButton' });
  firstSend.getBoundingClientRect = () => ({ left: 200, right: 260, top: 0, bottom: 30, width: 60 });
  secondSend.getBoundingClientRect = () => ({ left: 400, right: 460, top: 0, bottom: 30, width: 60 });
  blockCol.append(labelWrap, firstSend, secondSend);
  outerFlex.append(blockCol);
  doc.append(outerFlex);

  const origMatches = El.prototype.matches;
  El.prototype.matches = function (sel) {
    if (sel === '[data-testid="tweetButton"]') return this.attrs['data-testid'] === 'tweetButton';
    if (sel === 'input[type="file"]') return this.tag === 'input' && this.attrs.type === 'file';
    return origMatches.call(this, sel);
  };
  try {
    const ctx = vm.createContext({
      URL,
      getComputedStyle: el => ({ display: el._flex ? 'flex' : 'block', flexDirection: 'row', gridTemplateColumns: 'none', direction: 'ltr' }),
      document: doc, location: { href: 'https://x.com/alice/status/111', pathname: '/alice/status/111' },
      window: { getSelection: () => ({ rangeCount: 0 }) },
      chrome: { runtime: { sendMessage: async () => ({}) } },
    });
    loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js']);
    ctx.XH.setLang('en');

    const composer = ctx.XH.createAiComposer({
      ...fakePosts(doc),
      selectors: {
        editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]',
        textarea: '[data-testid^="tweetTextarea_"]',
        dialog: '[role="dialog"]',
        send: '[data-testid="tweetButton"]',
      },
      state: () => ({ settings: { aiEnabled: true, aiLanguage: 'same', aiTone: 'friendly', aiButton: true } }),
      context: () => null,
      checkDup() {},
    });
    composer.refresh();

    const row = find(doc, 'xh-ai-row');
    assert.ok(row);
    // Must stay inside blockCol right after labelWrap (never climb past display:block to outerFlex).
    assert.equal(row.parentElement, blockCol);
    assert.equal(row.previousElementSibling, labelWrap);

    // Verify sendNear aligned paddingInlineEnd against firstSend (left=200 -> 500-200+8 = 308px), not secondSend (left=400 -> 108px).
    row.getBoundingClientRect = () => ({ left: 0, right: 500, top: 0, bottom: 30, width: 500 });
    find(doc, 'xh-ai-draft').getBoundingClientRect = () => ({ left: 0, right: 80, top: 0, bottom: 30, width: 80 });
    composer.refresh();
    assert.equal(row.style.paddingInlineEnd, '308px');

    // 2) Old toolbarSlot also uses .find (picks the row containing file and the first send button).
    const doc2 = createDoc();
    const tweet2 = new El('article', doc2, { 'data-testid': 'tweet' });
    const replyBtn2 = new El('button', doc2, { 'data-testid': 'reply' });
    tweet2.append(replyBtn2);
    const dlg = new El('div', doc2, { role: 'dialog' });
    const box2 = new El('div', doc2, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true' });
    const innerRow = new El('div', doc2);
    const icons = new El('nav', doc2);
    const file = new El('input', doc2, { type: 'file' });
    const sendA = new El('button', doc2, { 'data-testid': 'tweetButton' });
    const sendB = new El('button', doc2, { 'data-testid': 'tweetButton' });
    icons.append(file);
    innerRow.append(icons, sendA);
    const outerTools = new El('div', doc2);
    outerTools.append(innerRow, sendB);
    dlg.append(box2, outerTools);
    doc2.append(tweet2, dlg);

    const ctx2 = vm.createContext({
      URL, ...layoutStub, document: doc2, location: { href: 'https://x.com/home', pathname: '/home' },
      window: { getSelection: () => ({ rangeCount: 0 }) },
      chrome: { runtime: { sendMessage: async () => ({}) } },
    });
    loadScripts(ctx2, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js']);
    ctx2.XH.setLang('en');
    const c2 = ctx2.XH.createAiComposer({
      ...fakePosts(doc2),
      selectors: {
        editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]',
        textarea: '[data-testid^="tweetTextarea_"]',
        dialog: '[role="dialog"]',
        reply: '[data-testid="reply"]',
        send: '[data-testid="tweetButton"]',
      },
      state: () => ({ settings: { aiEnabled: true, aiLanguage: 'same', aiTone: 'friendly', aiButton: true } }),
      context: a => (a === tweet2 ? { id: '1', parent: 'post' } : null),
      checkDup() {},
    });
    doc2.dispatch('click', { target: replyBtn2 });
    c2.refresh();
    const chip2 = find(doc2, 'xh-ai-draft');
    assert.equal(chip2.parentElement, innerRow, 'toolbarSlot picked innerRow via first send button (.find)');
    assert.equal(chip2.previousElementSibling, icons);
  } finally {
    El.prototype.matches = origMatches;
  }
});

test('ai-composer isReplyComposer: only reply dialogs and status-page inline boxes get the button and Alt+G', async () => {
  const doc = createDoc();
  const tweet = new El('article', doc, { 'data-testid': 'tweet' });
  const replyBtn = new El('button', doc, { 'data-testid': 'reply' });
  tweet.append(replyBtn);
  // Home composer (not in a dialog, on /home).
  const homeWrap = new El('div', doc);
  const homeBox = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true', role: 'textbox' });
  homeWrap.append(homeBox);
  // Quote / new-post dialog (in a dialog, with a quoted tweet card inside, opened without a reply click).
  const quoteDialog = new El('div', doc, { role: 'dialog' });
  const quotedTweet = new El('article', doc, { 'data-testid': 'tweet' });
  const quoteBox = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true', role: 'textbox' });
  quoteDialog.append(quotedTweet, quoteBox);
  doc.append(tweet, homeWrap, quoteDialog);

  const sent = [];
  const location = { href: 'https://x.com/home', pathname: '/home' };
  const settings = { aiEnabled: true, aiLanguage: 'same', aiTone: 'friendly', aiCustomLanguage: '', aiButton: true };
  const ctx = vm.createContext({
    URL, ...layoutStub, document: doc, location,
    window: { getSelection: () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} }) },
    chrome: { runtime: { sendMessage: async msg => { sent.push(msg); return { candidates: ['A', 'B', 'C'] }; } } },
  });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js']);
  ctx.XH.setLang('en');

  const composer = ctx.XH.createAiComposer({
    ...fakePosts(doc),
    selectors: {
      editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]',
      textarea: '[data-testid^="tweetTextarea_"]',
      dialog: '[role="dialog"]',
      reply: '[data-testid="reply"]',
    },
    state: () => ({ settings }),
    context: a => (a === tweet || a === quotedTweet ? { id: '111', handle: 'alice', name: 'Alice', parent: 'Original post' } : null),
    checkDup() {},
  });

  const altG = (target) => {
    let prevented = false;
    doc.activeElement = target;
    doc.dispatch('keydown', { altKey: true, code: 'KeyG', target, preventDefault() { prevented = true; } });
    return prevented;
  };
  const generates = () => sent.filter(m => m.type === 'xh-ai-generate').length;

  composer.refresh();
  // Neither the home composer nor the quote dialog gets a button.
  assert.equal(find(homeWrap, 'xh-ai-draft'), null, 'no button in home composer');
  assert.equal(find(quoteDialog, 'xh-ai-draft'), null, 'no button in quote dialog even with quoted post card');
  assert.equal(altG(homeBox), false, 'Alt+G does not preventDefault in home composer');
  assert.equal(altG(quoteBox), false, 'Alt+G does not preventDefault in quote dialog');
  assert.equal(generates(), 0);
  assert.equal(find(doc, 'xh-ai-panel'), null);

  // Replace quoteDialog with a reply dialog opened via a reply click.
  quoteDialog.remove();
  composer.refresh();
  const replyDialog = new El('div', doc, { role: 'dialog' });
  const replyBox = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true', role: 'textbox' });
  replyDialog.append(replyBox);
  doc.append(replyDialog);
  composer.refresh();
  assert.equal(find(replyDialog, 'xh-ai-draft'), null, 'dialog has no button before reply click');

  doc.dispatch('click', { target: replyBtn });
  assert.ok(find(replyDialog, 'xh-ai-draft'), 'button appears in reply dialog after reply click');
  assert.equal(find(homeWrap, 'xh-ai-draft'), null, 'home composer still has no button');

  // Alt+G with focus in home composer still does nothing even while a reply dialog is visible.
  assert.equal(altG(homeBox), false, 'Alt+G in home composer does not hijack to reply dialog');
  assert.equal(generates(), 0);

  // Alt+G in reply dialog calls preventDefault and opens the panel.
  assert.equal(altG(replyBox), true);
  assert.equal(generates(), 1);
  const panel = find(doc, 'xh-ai-panel');
  assert.ok(panel && panel._open);

  // Navigating to /compose/post (as X does when Reply opens) keeps the button on a reply dialog.
  location.href = 'https://x.com/compose/post';
  location.pathname = '/compose/post';
  composer.refresh();
  assert.ok(find(replyDialog, 'xh-ai-draft'), 'reply dialog keeps button after route change to /compose/post');

  // On a status page, a non-dialog composer (inline reply box) gets the button and Alt+G.
  replyDialog.remove();
  location.href = 'https://x.com/alice/status/111';
  location.pathname = '/alice/status/111';
  composer.refresh();
  assert.ok(find(homeWrap, 'xh-ai-draft'), 'inline reply on status page gets the button');
  assert.equal(altG(homeBox), true, 'Alt+G works on status-page inline reply');
  assert.equal(generates(), 2);
  const inlinePanel = find(doc, 'xh-ai-panel');
  assert.ok(inlinePanel && inlinePanel._open);

  // Leaving the status page stops the inline box from being a reply composer: removes button, closes panel and cancels in-flight request.
  location.href = 'https://x.com/explore';
  location.pathname = '/explore';
  composer.refresh();
  assert.equal(find(homeWrap, 'xh-ai-draft'), null, 'button removed after leaving status page');
  assert.equal(inlinePanel._open, false, 'open panel closed when composer stops being a reply composer');
  assert.equal(sent.at(-1).type, 'xh-ai-cancel');
  assert.equal(altG(homeBox), false, 'Alt+G no longer acts after leaving status page');
});

test('ai-composer replyIntent: survives route change at mount, cancelled by quote click, and honours in_reply_to', async () => {
  const doc = createDoc();
  const tweet = new El('article', doc, { 'data-testid': 'tweet' });
  const replyBtn = new El('button', doc, { 'data-testid': 'reply' });
  const quoteBtn = new El('button', doc);
  tweet.append(replyBtn, quoteBtn);
  doc.append(tweet);

  let now = 100000;
  class FakeDate extends Date { static now() { return now; } }
  const sent = [];
  const location = { href: 'https://x.com/home', pathname: '/home', search: '' };
  const setUrl = (pathname, search = '') => {
    location.pathname = pathname;
    location.search = search;
    location.href = `https://x.com${pathname}${search}`;
  };
  const settings = { aiEnabled: true, aiLanguage: 'same', aiTone: 'friendly', aiCustomLanguage: '', aiButton: true };
  const ctx = vm.createContext({
    URL, URLSearchParams, Date: FakeDate, ...layoutStub, document: doc, location,
    window: { getSelection: () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} }) },
    chrome: { runtime: { sendMessage: async msg => { sent.push(msg); return { candidates: ['A', 'B', 'C'] }; } } },
  });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js']);
  ctx.XH.setLang('en');

  const composer = ctx.XH.createAiComposer({
    ...fakePosts(doc),
    selectors: {
      editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]',
      textarea: '[data-testid^="tweetTextarea_"]',
      dialog: '[role="dialog"]',
      reply: '[data-testid="reply"]',
    },
    state: () => ({ settings }),
    context: a => (a?.attrs?.['data-testid'] === 'tweet' ? { id: '111', handle: 'alice', name: 'Alice', parent: 'Original post' } : null),
    checkDup() {},
  });

  const makeDialog = (withParent = false) => {
    const dlg = new El('div', doc, { role: 'dialog' });
    if (withParent) dlg.append(new El('article', doc, { 'data-testid': 'tweet' }));
    const box = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true', role: 'textbox' });
    dlg.append(box);
    doc.append(dlg);
    return { dlg, box };
  };
  const altG = target => {
    let prevented = false;
    doc.activeElement = target;
    doc.dispatch('keydown', { altKey: true, code: 'KeyG', target, preventDefault() { prevented = true; } });
    return prevented;
  };

  // 1) Reply click then route change to /compose/post then dialog mounts -> treated as reply and drafts with dialog parent.
  doc.dispatch('click', { target: replyBtn });
  now += 50;
  setUrl('/compose/post');
  const d1 = makeDialog(true);
  composer.refresh();
  assert.ok(find(d1.dlg, 'xh-ai-draft'), 'reply click followed by route change and mount shows button');
  assert.equal(altG(d1.box), true, 'Alt+G works in reply dialog mounted after route change');
  assert.equal(sent.at(-1).type, 'xh-ai-generate');
  assert.equal(sent.at(-1).input.parent, 'Original post');
  await settle();
  // Clicking our own UI does not cancel pending reply intent.
  const chip1 = find(d1.dlg, 'xh-ai-draft');
  doc.dispatch('click', { target: replyBtn });
  doc.dispatch('click', { target: chip1 });
  d1.dlg.remove();
  composer.refresh();
  const d1b = makeDialog(false);
  composer.refresh();
  assert.ok(find(d1b.dlg, 'xh-ai-draft'), 'click inside own UI preserves pending reply intent');
  d1b.dlg.remove();
  composer.refresh();

  // 2) r key then route change to /compose/post then dialog mounts -> treated as reply.
  setUrl('/home');
  now += 6000;
  doc.dispatch('keydown', { key: 'r', target: tweet });
  now += 50;
  setUrl('/compose/post');
  const d2 = makeDialog(false);
  composer.refresh();
  assert.ok(find(d2.dlg, 'xh-ai-draft'), 'r shortcut followed by route change and mount shows button');
  d2.dlg.remove();
  composer.refresh();

  // 3) Quote click right after a reply click (< 5 s, even same ms) cancels pending reply intent -> not reply.
  setUrl('/home');
  doc.dispatch('click', { target: replyBtn });
  doc.dispatch('click', { target: quoteBtn });
  setUrl('/compose/post');
  const d3 = makeDialog(true);
  composer.refresh();
  assert.equal(find(d3.dlg, 'xh-ai-draft'), null, 'quote click after reply click gets no button');
  assert.equal(altG(d3.box), false, 'Alt+G does not act in quote dialog');
  d3.dlg.remove();
  composer.refresh();

  // 4) Reply click older than 5 s does not mark a newly mounted dialog as a reply.
  setUrl('/home');
  doc.dispatch('click', { target: replyBtn });
  now += 5000;
  setUrl('/compose/post');
  const d4 = makeDialog(false);
  composer.refresh();
  assert.equal(find(d4.dlg, 'xh-ai-draft'), null, 'reply intent expires after 5 s');
  d4.dlg.remove();
  composer.refresh();

  // 5) in_reply_to in the address marks a dialog as a reply even without a prior reply click.
  now += 10000;
  setUrl('/compose/post', '?in_reply_to=111');
  const d5 = makeDialog(true);
  composer.refresh();
  assert.ok(find(d5.dlg, 'xh-ai-draft'), 'in_reply_to in address shows button');
  assert.equal(altG(d5.box), true, 'Alt+G works when in_reply_to is in address');
  await settle();
  // Dropping in_reply_to without replyIntent removes the button.
  setUrl('/compose/post', '');
  composer.refresh();
  assert.equal(find(d5.dlg, 'xh-ai-draft'), null, 'button removed when in_reply_to leaves address without replyIntent');
  d5.dlg.remove();
  composer.refresh();

  // 6) A click inside the reply dialog before its editor mounts (on the parent preview) keeps the reply intent.
  now += 10000;
  setUrl('/home');
  doc.dispatch('click', { target: replyBtn });
  setUrl('/compose/post');
  const d6 = new El('div', doc, { role: 'dialog' });
  const preview = new El('article', doc, { 'data-testid': 'tweet' });
  d6.append(preview);
  doc.append(d6);
  doc.dispatch('click', { target: preview });
  now += 300;
  const box6 = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true', role: 'textbox' });
  d6.append(box6);
  composer.refresh();
  assert.ok(find(d6, 'xh-ai-draft'), 'click inside the dialog before the editor mounts keeps the button');
  d6.remove();
  composer.refresh();

  // 7) n (X's new-post shortcut) after a reply click: the dialog it opens is not a reply.
  now += 10000;
  setUrl('/home');
  doc.dispatch('click', { target: replyBtn });
  doc.dispatch('keydown', { key: 'n', target: tweet });
  setUrl('/compose/post');
  const d7 = makeDialog(false);
  composer.refresh();
  assert.equal(find(d7.dlg, 'xh-ai-draft'), null, 'n after a reply click opens a composer with no button');
  d7.dlg.remove();
  composer.refresh();

  // 8) A composer outside any dialog (the home composer behind an open reply dialog) is not a reply, even with in_reply_to.
  now += 10000;
  setUrl('/compose/post', '?in_reply_to=111');
  const page = new El('div', doc);
  const box8 = new El('div', doc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true', role: 'textbox' });
  page.append(box8);
  doc.append(page);
  composer.refresh();
  assert.equal(find(page, 'xh-ai-draft'), null, 'a composer outside the dialog stays without the button while in_reply_to is in the address');
  page.remove();
  composer.refresh();
});

async function runCloudSwitchTest(cloudOverride) {
  const expectedCloud = cloudOverride === undefined ? true : cloudOverride;
  // 1) Options page with src/lib/ai.js, options.js, ai-options.js and account-options.js.
  const doc = createDoc();
  doc.documentElement = new El('html', doc);
  const nav = {};
  for (const name of ['general', 'account', 'ai']) {
    const btn = new El('button', doc);
    btn.classList.add('opt-nav-item');
    btn.dataset.section = name;
    if (name === 'account') btn.hidden = true;
    doc.append(btn);
    nav[name] = btn;
    const sec = doc.register('sec-' + name, 'section');
    sec.classList.add('opt-section');
    sec.hidden = name !== 'general';
    doc.append(sec);
  }
  for (const [id, tag, type] of [
    ['lang', 'select'], ['keySearch', 'input'], ['keyAddBtn', 'button'], ['export', 'button'], ['import-btn', 'button'], ['import', 'input'],
    ['accountLogin', 'button'], ['accountLogout', 'button'], ['accountRefresh', 'button'], ['accountUpgrade', 'a'], ['accountManage', 'a'], ['accountStatus', 'p'], ['accountChooseAi', 'p'],
    ['aiSource', 'fieldset'], ['aiSourceCloud', 'input', 'radio'], ['aiSourceOwn', 'input', 'radio'],
    ['aiCloudBox', 'div'], ['aiCloudSignedOut', 'div'], ['aiCloudSignedIn', 'div'],
    ['aiCloudSignedInBefore', 'span'], ['aiCloudSignedInAfter', 'span'], ['aiCloudAccount', 'a'], ['aiCloudLogin', 'button'],
    ['aiOwnFields', 'div'],
    ['aiProvider', 'select'], ['aiBase', 'input'], ['aiModel', 'input'], ['aiLanguage', 'select'],
    ['aiCustomLanguage', 'input'], ['aiTone', 'select'], ['aiExamples', 'input', 'checkbox'],
    ['aiEnabled', 'input', 'checkbox'], ['aiKey', 'input'], ['aiStatus', 'p'], ['aiSave', 'button'], ['aiTest', 'button'],
    ['aiAbout', 'textarea'], ['aiAvoid', 'textarea'], ['aiExtra', 'textarea'],
    ['aiAboutCount', 'span'], ['aiAvoidCount', 'span'], ['aiExtraCount', 'span'],
    ['aiAboutStatus', 'p'], ['aiAboutRestore', 'button'], ['aiAvoidRestore', 'button'], ['aiPrefsStatus', 'p'],
  ]) doc.register(id, tag, type);
  doc.getElementById('sec-account').append(doc.getElementById('accountLogin'));
  Object.assign(doc.getElementById('aiAbout'), { maxLength: 600 });
  Object.assign(doc.getElementById('aiAvoid'), { maxLength: 800 });
  Object.assign(doc.getElementById('aiExtra'), { maxLength: 500 });

  const messages = [];
  const ss = { 'xh:opt_section': 'account' };
  const location = { hash: '#account' };
  const win = new El('#window', doc);
  class FakeEvent { constructor(type, opts = {}) { this.type = type; this.detail = opts.detail; } }
  const state = {
    settings: {
      lang: 'en', aiProvider: 'cloud', aiBase: 'https://xhandy.app', aiModel: '',
      aiLanguage: 'same', aiCustomLanguage: '', aiTone: 'friendly', aiExamples: true, aiEnabled: true,
      aiAbout: '', aiAboutCustom: false,
    },
    relMeta: { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, bio: null, t: 0 } },
  };
  const origMatches = El.prototype.matches;
  El.prototype.matches = function (sel) {
    if (sel === '.opt-nav-item[data-section="account"]') return this.classList.contains('opt-nav-item') && this.dataset.section === 'account';
    if (sel === '.opt-nav-item') return this.classList.contains('opt-nav-item');
    if (sel === '.opt-section') return this.classList.contains('opt-section');
    if (sel === '[data-i18n]') return 'data-i18n' in this.attrs;
    if (sel === '[data-i18n-ph]') return 'data-i18n-ph' in this.attrs;
    if (sel === 'title[data-i18n]') return this.tag === 'title' && 'data-i18n' in this.attrs;
    return origMatches.call(this, sel);
  };
  try {
    const ctx = vm.createContext({
      URL, document: doc, window: win, location, navigator: { language: 'en-US' },
      Event: FakeEvent, CustomEvent: FakeEvent, setTimeout, clearTimeout,
      sessionStorage: { getItem: k => ss[k] ?? null, setItem: (k, v) => { ss[k] = String(v); } },
      chrome: {
        storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } },
        runtime: { id: 'fixture-id', sendMessage: async msg => { messages.push(msg); return {}; } },
      },
    });
    const loadOpts = cloudOverride === undefined ? undefined : { cloudEnabled: cloudOverride };
    loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js'], loadOpts);
    assert.equal(ctx.XH.ai.CLOUD_ENABLED, expectedCloud);
    ctx.XH.store = {
      SETTING_RANGES: {}, isHandle: () => true, dayKey: () => '2026-11-27', onChange() {},
      get: async () => ({ settings: { ...state.settings }, keys: {}, notes: {}, people: {}, rel: {}, relMeta: { ...state.relMeta, me: { ...state.relMeta.me } } }),
      update: async (_parts, fn) => { fn(state); },
    };
    loadScripts(ctx, ['src/options/options.js', 'src/options/ai-options.js', 'src/options/account-options.js']);
    for (let i = 0; i < 5; i++) await settle();

    const providerValues = () => doc.getElementById('aiProvider').children.map(o => o.value);
    if (expectedCloud) {
      assert.equal(nav.account.hidden, false, 'Account nav item is visible');
      assert.equal(doc.getElementById('sec-account').hidden, false, '#sec-account opens on #account hash');
      assert.equal(doc.getElementById('sec-general').hidden, true);
      assert.equal(nav.account.getAttribute('aria-current'), 'true');
      nav.ai.dispatch('click');
      assert.equal(doc.getElementById('sec-ai').hidden, false);
      location.hash = '#sec-account'; win.dispatch('hashchange');
      assert.equal(doc.getElementById('sec-account').hidden, false);
      nav.ai.dispatch('click');
      location.hash = '#accountLogin'; win.dispatch('hashchange');
      assert.equal(doc.getElementById('sec-account').hidden, false);

      assert.ok(messages.some(m => m.type === 'xh-account-status'), 'account status is requested');
      assert.equal(doc.getElementById('accountUpgrade').href, 'https://xhandy.app/en/pricing');
      assert.equal(doc.getElementById('accountManage').href, 'https://xhandy.app/en/account');
      assert.equal(doc.getElementById('aiSource').hidden, false, 'AI source radio group is visible');
      assert.equal(doc.getElementById('aiSourceCloud').checked, true, 'stored cloud provider is selected via radio');
      assert.equal(doc.getElementById('aiSourceOwn').checked, false);
      assert.equal(doc.getElementById('aiCloudBox').hidden, false);
      assert.equal(doc.getElementById('aiOwnFields').hidden, true);
      assert.ok(!providerValues().includes('cloud'), 'own-provider dropdown omits cloud (en)');
      assert.equal(doc.getElementById('aiEnabled').checked, true);
      ctx.XH.setLang('zh'); doc.dispatch('xh-lang-changed');
      assert.ok(!providerValues().includes('cloud'), 'own-provider dropdown omits cloud (zh)');
      assert.equal(doc.getElementById('aiSourceCloud').checked, true);
      assert.equal(doc.getElementById('aiCloudAccount').textContent, '账号');
      assert.equal(doc.getElementById('aiCloudSignedInBefore').textContent, '已登录。用量和套餐见「');
    } else {
      assert.equal(nav.account.hidden, true, 'Account nav item stays hidden');
      assert.equal(doc.getElementById('sec-account').hidden, true, '#sec-account stays hidden even with #account hash');
      assert.equal(doc.getElementById('sec-general').hidden, false, '#account falls back to default section');
      assert.equal(nav.general.getAttribute('aria-current'), 'true');
      // Hash pointing at #sec-account or a child inside #sec-account also falls back to general.
      nav.ai.dispatch('click');
      assert.equal(doc.getElementById('sec-ai').hidden, false);
      location.hash = '#sec-account'; win.dispatch('hashchange');
      assert.equal(doc.getElementById('sec-account').hidden, true);
      assert.equal(doc.getElementById('sec-general').hidden, false);
      nav.ai.dispatch('click');
      location.hash = '#accountLogin'; win.dispatch('hashchange');
      assert.equal(doc.getElementById('sec-account').hidden, true);
      assert.equal(doc.getElementById('sec-general').hidden, false);

      assert.equal(messages.length, 0, 'account-options and ai-options make no status requests');
      assert.equal(doc.getElementById('accountUpgrade').href, undefined);
      assert.equal(doc.getElementById('accountManage').href, undefined);
      assert.equal(doc.getElementById('aiSource').hidden, true, 'AI source radio group is hidden when CLOUD_ENABLED is false');
      assert.equal(doc.getElementById('aiCloudBox').hidden, true);
      assert.equal(doc.getElementById('aiOwnFields').hidden, false, 'select-only UI stays visible');
      assert.ok(!providerValues().includes('cloud'), 'no cloud option in AI provider dropdown (en)');
      assert.notEqual(doc.getElementById('aiProvider').value, 'cloud', 'stored cloud provider falls back cleanly');
      assert.equal(doc.getElementById('aiProvider').value, 'openrouter');
      assert.equal(doc.getElementById('aiEnabled').checked, false);
      ctx.XH.setLang('zh'); doc.dispatch('xh-lang-changed');
      assert.ok(!providerValues().includes('cloud'), 'no cloud option in AI provider dropdown (zh)');
      assert.equal(messages.length, 0);
    }
    // options.html CSS must honour [hidden] on .opt-nav-item despite display: flex.
    assert.match(fs.readFileSync('src/options/options.html', 'utf8'), /\.opt-nav-item\[hidden\]\s*\{[^}]*display:\s*none\s*!important/);
  } finally {
    El.prototype.matches = origMatches;
  }

  // 2) Composer with src/lib/ai.js.
  const cDoc = createDoc(), dialog = new El('div', cDoc, { role: 'dialog' });
  const box = new El('div', cDoc, { 'data-testid': 'tweetTextarea_0', contenteditable: 'true' });
  const tweet = new El('article', cDoc, { 'data-testid': 'tweet' });
  const replyBtn = new El('button', cDoc, { 'data-testid': 'reply' });
  tweet.append(replyBtn); dialog.append(tweet, box); cDoc.append(dialog);
  const cSettings = { aiEnabled: false, aiConfigured: false, aiLanguage: 'English', aiTone: 'friendly' };
  const cMessages = [];
  let response = { error: 'config' };
  const cCtx = vm.createContext({
    URL, ...layoutStub, document: cDoc, location: { href: 'https://x.com/home', pathname: '/home' },
    window: { getSelection: () => ({ rangeCount: 0 }) },
    chrome: { runtime: { sendMessage: async msg => { cMessages.push(msg); return response; } } },
  });
  const cLoadOpts = cloudOverride === undefined ? undefined : { cloudEnabled: cloudOverride };
  loadScripts(cCtx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js', 'src/lib/ai-composer.js'], cLoadOpts);
  cCtx.XH.setLang('en');
  const composer = cCtx.XH.createAiComposer({
    ...fakePosts(cDoc),
    selectors: { editor: '[data-testid^="tweetTextarea_"][contenteditable="true"]', textarea: '[data-testid^="tweetTextarea_"]', dialog: '[role="dialog"]', reply: '[data-testid="reply"]' },
    state: () => ({ settings: cSettings }), context: () => ({ parent: 'topic' }), checkDup() {},
  });
  cDoc.dispatch('click', { target: replyBtn });
  composer.refresh();
  assert.equal(find(cDoc, 'xh-ai-draft'), null, 'AI off (never set up): no button on X');
  assert.equal(cMessages.length, 0);

  cSettings.aiEnabled = true; cSettings.aiConfigured = true;
  cCtx.XH.setLang('en');
  cDoc.dispatch('click', { target: replyBtn });
  composer.refresh();
  const chip = find(cDoc, 'xh-ai-draft');
  assert.ok(chip, 'the button appears once AI is on');
  chip.dispatch('click'); await settle();
  const panel = find(cDoc, 'xh-ai-panel'), results = panel.children[3];
  for (const code of ['config', 'key']) {
    response = { error: code };
    chip.dispatch('click'); await settle();
    if (expectedCloud) {
      assert.equal(results.children.length, 2, `${code}: cloud login and Open settings buttons`);
      assert.equal(results.children[0].textContent, cCtx.XH.t('ai_cloud_login'));
      assert.equal(results.children[1].textContent, cCtx.XH.t('ai_settings'));
    } else {
      assert.equal(results.children.length, 1, `${code}: only Open settings button`);
      assert.equal(results.children[0].textContent, cCtx.XH.t('ai_settings'));
    }
  }
  response = { error: 'login' };
  chip.dispatch('click'); await settle();
  if (expectedCloud) {
    assert.equal(results.children.length, 1, 'login error shows cloud login button');
    assert.equal(results.children[0].textContent, cCtx.XH.t('ai_cloud_login'));
  } else {
    assert.equal(results.children.length, 0, 'login error shows no cloud login button');
  }
  response = { error: 'quota', resetsAt: '2099-01-01T12:00:00Z' };
  chip.dispatch('click'); await settle();
  if (expectedCloud) {
    assert.equal(results.children.length, 1, 'quota error shows pricing link');
    assert.equal(results.children[0].href, 'https://xhandy.app/en/pricing');
  } else {
    assert.equal(results.children.length, 0, 'quota error shows no pricing link');
  }
}

test('shipped build (CLOUD_ENABLED = true): options shows Account and cloud provider, and composer offers cloud actions on errors', async () => {
  await runCloudSwitchTest(undefined);
});

test('CLOUD_ENABLED = false switch: options hides Account and cloud provider, skips account requests, and composer offers own-key only', async () => {
  await runCloudSwitchTest(false);
});

test('ai-options radio group: first-time preselects cloud, hides/shows rows, reuses login flow, tracks xh-account-changed, restores own preset', async () => {
  const doc = createDoc();
  const accountNav = new El('button', doc);
  accountNav.classList.add('opt-nav-item');
  accountNav.dataset.section = 'account';
  let navClicks = 0;
  accountNav.addEventListener('click', () => { navClicks++; });
  doc.append(accountNav);
  for (const [id, tag, type] of [
    ['sec-account', 'section'], ['accountLogin', 'button'], ['accountLogout', 'button'], ['accountRefresh', 'button'],
    ['accountUpgrade', 'a'], ['accountManage', 'a'], ['accountStatus', 'p'], ['accountChooseAi', 'p'],
    ['aiSource', 'fieldset'], ['aiSourceCloud', 'input', 'radio'], ['aiSourceOwn', 'input', 'radio'],
    ['aiCloudBox', 'div'], ['aiCloudSignedOut', 'div'], ['aiCloudSignedIn', 'div'],
    ['aiCloudSignedInBefore', 'span'], ['aiCloudSignedInAfter', 'span'], ['aiCloudAccount', 'a'], ['aiCloudLogin', 'button'],
    ['aiOwnFields', 'div'],
    ['aiProvider', 'select'], ['aiBase', 'input'], ['aiModel', 'input'], ['aiLanguage', 'select'],
    ['aiCustomLanguage', 'input'], ['aiTone', 'select'], ['aiExamples', 'input', 'checkbox'],
    ['aiEnabled', 'input', 'checkbox'], ['aiKey', 'input'], ['aiStatus', 'p'], ['aiSave', 'button'], ['aiTest', 'button'],
    ['aiAbout', 'textarea'], ['aiAvoid', 'textarea'], ['aiExtra', 'textarea'],
    ['aiAboutCount', 'span'], ['aiAvoidCount', 'span'], ['aiExtraCount', 'span'],
    ['aiAboutStatus', 'p'], ['aiAboutRestore', 'button'], ['aiAvoidRestore', 'button'], ['aiPrefsStatus', 'p'],
  ]) doc.register(id, tag, type);
  doc.getElementById('sec-account').hidden = true;
  doc.getElementById('aiCloudAccount').setAttribute('href', '#account');
  Object.assign(doc.getElementById('aiAbout'), { maxLength: 600 });
  Object.assign(doc.getElementById('aiAvoid'), { maxLength: 800 });
  Object.assign(doc.getElementById('aiExtra'), { maxLength: 500 });

  const state = {
    settings: {
      aiProvider: 'openrouter', aiBase: 'https://openrouter.ai/api/v1', aiModel: 'google/gemini-3.1-flash-lite',
      aiLanguage: 'same', aiCustomLanguage: '', aiTone: 'friendly', aiExamples: true, aiEnabled: false, aiConfigured: false,
      aiAbout: '', aiAboutCustom: false,
    },
    relMeta: { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, bio: null, t: 0 } },
  };
  let connected = false, granted = true, writes = 0, statusCalls = 0;
  const storageChanged = [], trace = [];
  const origMatches = El.prototype.matches;
  El.prototype.matches = function (sel) {
    if (sel === '.opt-nav-item[data-section="account"]') return this.classList.contains('opt-nav-item') && this.dataset.section === 'account';
    return origMatches.call(this, sel);
  };
  try {
    const ctx = vm.createContext({
      URL, document: doc, navigator: { language: 'en-US' }, setTimeout, clearTimeout,
      CustomEvent: class { constructor(type) { this.type = type; } },
      chrome: {
        permissions: { request: async p => { trace.push(['perm', p.origins[0]]); return granted; } },
        tabs: { create: async p => { trace.push(['tab', p.url]); } },
        storage: {
          local: { get: async () => ({}), set: async () => {} },
          onChanged: { addListener: fn => storageChanged.push(fn) },
        },
        runtime: {
          id: 'ext-radio-test',
          sendMessage: async msg => {
            if (msg.type === 'xh-account-status') { statusCalls++; return connected ? { connected: true } : { error: 'login' }; }
            return {};
          },
        },
      },
    });
    loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js'], { cloudEnabled: true });
    ctx.XH.setLang('en');
    ctx.XH.store = {
      get: async () => ({ settings: { ...state.settings }, relMeta: { ...state.relMeta, me: { ...state.relMeta.me } } }),
      update: async (_parts, fn) => { writes++; fn(state); },
    };
    loadScripts(ctx, ['src/options/ai-options.js', 'src/options/account-options.js']);
    await settle();

    // 1. First-time user (aiConfigured=false, no saved key) preselects Xhandy Cloud without saving or enabling AI.
    assert.equal(doc.getElementById('aiSource').hidden, false);
    assert.equal(doc.getElementById('aiSourceCloud').checked, true);
    assert.equal(doc.getElementById('aiSourceOwn').checked, false);
    assert.equal(doc.getElementById('aiOwnFields').hidden, true);
    assert.equal(doc.getElementById('aiCloudBox').hidden, false);
    assert.equal(doc.getElementById('aiCloudSignedOut').hidden, false);
    assert.equal(doc.getElementById('aiCloudSignedIn').hidden, true);
    assert.equal(doc.getElementById('aiEnabled').checked, false);
    assert.equal(writes, 0, 'preselection never writes to storage');
    assert.ok(!doc.getElementById('aiProvider').children.some(o => o.value === 'cloud'), 'select omits cloud');

    // 2. Clicking Sign in in the AI section reuses account-options login flow (permission + localized URL).
    granted = false;
    doc.getElementById('aiCloudLogin').dispatch('click'); await settle();
    assert.deepEqual(trace, [['perm', 'https://xhandy.app/*']]);
    assert.equal(doc.getElementById('aiStatus').textContent, ctx.XH.t('ai_error_permission'));
    granted = true; trace.length = 0;
    doc.getElementById('aiCloudLogin').dispatch('click'); await settle();
    assert.deepEqual(trace, [
      ['perm', 'https://xhandy.app/*'],
      ['tab', 'https://xhandy.app/en/login?client=extension&extension_id=ext-radio-test'],
    ]);
    assert.equal(doc.getElementById('aiStatus').textContent, ctx.XH.t('account_login_opened'));

    // 3. Account storage change dispatches xh-account-changed -> switches block to signed-in with Account link.
    connected = true;
    for (const fn of storageChanged) fn({ 'xh:account': { newValue: { token: 'tok', expiresAt: '2099-01-01T00:00:00Z' } } }, 'local');
    await settle();
    assert.equal(doc.getElementById('aiCloudSignedOut').hidden, true);
    assert.equal(doc.getElementById('aiCloudSignedIn').hidden, false);
    assert.equal(doc.getElementById('aiCloudAccount').getAttribute('href'), '#account');
    assert.equal(doc.getElementById('aiStatus').textContent, '', 'login-opened notice clears after sign-in');
    doc.getElementById('aiCloudAccount').dispatch('click');
    assert.equal(navClicks, 1, 'Account link opens the Account section');

    // 4. Switching to own provider shows the provider fields, makes no status requests, and restores chosen preset across toggles.
    const callsBeforeSwitch = statusCalls;
    doc.getElementById('aiSourceOwn').checked = true; doc.getElementById('aiSourceOwn').dispatch('change');
    assert.equal(doc.getElementById('aiOwnFields').hidden, false);
    assert.equal(doc.getElementById('aiCloudBox').hidden, true);
    assert.equal(doc.getElementById('aiProvider').value, 'openrouter');
    assert.equal(doc.getElementById('aiEnabled').checked, false);
    doc.getElementById('aiProvider').value = 'anthropic'; doc.getElementById('aiProvider').dispatch('change');
    assert.equal(doc.getElementById('aiModel').value, ctx.XH.ai.PRESETS.anthropic.model);
    doc.getElementById('aiSourceCloud').checked = true; doc.getElementById('aiSourceCloud').dispatch('change');
    assert.equal(doc.getElementById('aiOwnFields').hidden, true);
    assert.equal(doc.getElementById('aiCloudBox').hidden, false);
    doc.getElementById('aiSourceOwn').checked = true; doc.getElementById('aiSourceOwn').dispatch('change');
    assert.equal(doc.getElementById('aiOwnFields').hidden, false);
    assert.equal(doc.getElementById('aiProvider').value, 'anthropic', 'restores previously chosen own preset');
    assert.equal(doc.getElementById('aiModel').value, ctx.XH.ai.PRESETS.anthropic.model);
    assert.equal(statusCalls, callsBeforeSwitch, 'switching radios never calls xh-account-status');

    // 5. Signing out updates the cloud status block back to signed-out without reload.
    connected = false;
    for (const fn of storageChanged) fn({ 'xh:account': { oldValue: { token: 'tok' } } }, 'local');
    await settle();
    assert.equal(doc.getElementById('aiCloudSignedOut').hidden, false);
    assert.equal(doc.getElementById('aiCloudSignedIn').hidden, true);
  } finally {
    El.prototype.matches = origMatches;
  }
});

for (const [label, settings, key, back] of [
  ['configured Ollama user with an empty saved key stays on own provider', { aiProvider: 'ollama', aiBase: 'http://localhost:11434/v1', aiModel: 'llama3.2', aiEnabled: true, aiConfigured: true }, { base: 'http://localhost:11434/v1', key: '' }, 'aiSourceOwn'],
  ['signed-in cloud user with AI on keeps AI on after looking at the other option', { aiProvider: 'cloud', aiBase: 'https://xhandy.app', aiModel: '', aiEnabled: true, aiConfigured: true }, undefined, 'aiSourceCloud'],
]) test(`ai-options radio group: ${label}`, async () => {
  const doc = createDoc();
  for (const [id, tag, type] of [
    ['sec-account', 'section'], ['accountLogin', 'button'], ['accountLogout', 'button'], ['accountRefresh', 'button'],
    ['accountUpgrade', 'a'], ['accountManage', 'a'], ['accountStatus', 'p'], ['accountChooseAi', 'p'],
    ['aiSource', 'fieldset'], ['aiSourceCloud', 'input', 'radio'], ['aiSourceOwn', 'input', 'radio'],
    ['aiCloudBox', 'div'], ['aiCloudSignedOut', 'div'], ['aiCloudSignedIn', 'div'],
    ['aiCloudSignedInBefore', 'span'], ['aiCloudSignedInAfter', 'span'], ['aiCloudAccount', 'a'], ['aiCloudLogin', 'button'],
    ['aiOwnFields', 'div'],
    ['aiProvider', 'select'], ['aiBase', 'input'], ['aiModel', 'input'], ['aiLanguage', 'select'],
    ['aiCustomLanguage', 'input'], ['aiTone', 'select'], ['aiExamples', 'input', 'checkbox'],
    ['aiEnabled', 'input', 'checkbox'], ['aiKey', 'input'], ['aiStatus', 'p'], ['aiSave', 'button'], ['aiTest', 'button'],
    ['aiAbout', 'textarea'], ['aiAvoid', 'textarea'], ['aiExtra', 'textarea'],
    ['aiAboutCount', 'span'], ['aiAvoidCount', 'span'], ['aiExtraCount', 'span'],
    ['aiAboutStatus', 'p'], ['aiAboutRestore', 'button'], ['aiAvoidRestore', 'button'], ['aiPrefsStatus', 'p'],
  ]) doc.register(id, tag, type);
  Object.assign(doc.getElementById('aiAbout'), { maxLength: 600 });
  Object.assign(doc.getElementById('aiAvoid'), { maxLength: 800 });
  Object.assign(doc.getElementById('aiExtra'), { maxLength: 500 });
  const state = {
    settings: { aiLanguage: 'same', aiCustomLanguage: '', aiTone: 'friendly', aiExamples: true, aiAbout: '', aiAboutCustom: false, ...settings },
    relMeta: { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, bio: null, t: 0 } },
  };
  let writes = 0;
  const ctx = vm.createContext({
    URL, document: doc, navigator: { language: 'en-US' }, setTimeout, clearTimeout,
    CustomEvent: class { constructor(type) { this.type = type; } },
    chrome: {
      permissions: { request: async () => true },
      tabs: { create: async () => {} },
      storage: { local: { get: async () => (key ? { 'xh:aiKey': key } : {}), set: async () => {} }, onChanged: { addListener() {} } },
      runtime: { id: 'ext-radio-test', sendMessage: async msg => (msg.type === 'xh-account-status' ? { connected: true } : {}) },
    },
  });
  loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/ai.js'], { cloudEnabled: true });
  ctx.XH.setLang('en');
  ctx.XH.store = {
    get: async () => ({ settings: { ...state.settings }, relMeta: { ...state.relMeta, me: { ...state.relMeta.me } } }),
    update: async (_parts, fn) => { writes++; fn(state); },
  };
  loadScripts(ctx, ['src/options/ai-options.js', 'src/options/account-options.js']);
  await settle();
  const other = back === 'aiSourceOwn' ? 'aiSourceCloud' : 'aiSourceOwn';
  assert.equal(doc.getElementById(back).checked, true, 'shows the saved source');
  assert.equal(doc.getElementById(other).checked, false);
  assert.equal(doc.getElementById('aiCloudBox').hidden, back !== 'aiSourceCloud');
  assert.equal(doc.getElementById('aiOwnFields').hidden, back === 'aiSourceCloud');
  assert.equal(doc.getElementById('aiEnabled').checked, true);
  doc.getElementById(other).checked = true; doc.getElementById(other).dispatch('change');
  assert.equal(doc.getElementById('aiEnabled').checked, false, 'a different source turns AI off in the form');
  doc.getElementById(back).checked = true; doc.getElementById(back).dispatch('change');
  assert.equal(doc.getElementById('aiEnabled').checked, true, 'coming back to the saved source restores the saved switch');
  assert.equal(writes, 0);
});

test('popup privacy line: links to #ai when signed out, #account when signed in, plain pop_data when CLOUD_ENABLED = false, no network', async () => {
  const futureExpiry = new Date(Date.now() + 86400000).toISOString();
  const pastExpiry = new Date(Date.now() - 86400000).toISOString();
  const textOf = el => (el.children.length ? el.children.map(textOf).join('') : el.textContent);

  async function openPopup({ settings = {}, account, cloudEnabled = true } = {}) {
    const doc = createDoc();
    doc.documentElement = new El('html', doc);
    doc.createTextNode = text => {
      const n = new El('#text', doc);
      n.nodeType = 3;
      n.nodeValue = String(text);
      n.textContent = String(text);
      return n;
    };
    const popData = doc.register('pop-data', 'span');
    popData.setAttribute('data-i18n', 'pop_data');
    doc.append(popData);

    const data = { 'xh:v': 6, 'xh:settings': { ...settings } };
    if (account !== undefined) data['xh:account'] = account;
    const createdTabs = [];
    const origMatches = El.prototype.matches;
    El.prototype.matches = function (sel) {
      if (sel === '[data-i18n]') return 'data-i18n' in this.attrs;
      return origMatches.call(this, sel);
    };
    try {
      const ctx = vm.createContext({
        URL, document: doc, navigator: { language: 'en-US' },
        fetch: () => { throw new Error('popup must never make a network request'); },
        chrome: {
          runtime: {
            getURL: p => 'chrome-extension://ext-pop/' + p,
            sendMessage: () => { throw new Error('popup must read account locally without messaging background'); },
          },
          tabs: {
            query: async () => [],
            create: async opts => { createdTabs.push(opts.url); },
          },
          storage: {
            local: {
              get: async keys => {
                const list = keys == null ? Object.keys(data) : [].concat(keys);
                return Object.fromEntries(list.filter(k => k in data).map(k => [k, structuredClone(data[k])]));
              },
              set: async obj => {
                for (const [k, v] of Object.entries(obj)) data[k] = structuredClone(v);
              },
              remove: async keys => {
                for (const k of [].concat(keys)) delete data[k];
              },
            },
            onChanged: { addListener() {} },
          },
        },
      });
      loadScripts(ctx, ['src/locales/en.js', 'src/locales/zh.js', 'src/lib/i18n.js', 'src/lib/store.js', 'src/lib/ai.js', 'src/popup/popup.js'], { cloudEnabled });
      for (let i = 0; i < 5; i++) await settle();
      return { doc, ctx, data, createdTabs, popData };
    } finally {
      El.prototype.matches = origMatches;
    }
  }

  // 1. Signed out (en & zh, AI off or on) -> three DOM nodes (text, <a>, text), link opens options #ai.
  const outEn = await openPopup({ settings: { lang: 'en', aiEnabled: false } });
  assert.deepEqual(outEn.popData.children.map(n => n.tag), ['#text', 'a', '#text']);
  assert.equal(textOf(outEn.popData), 'Offline by default. Optional: sign in to xhandy.app for 30 free cloud AI drafts a month. Enabled AI uses only the provider you choose or Xhandy Cloud.');
  const outEnLink = outEn.popData.querySelector('a');
  assert.equal(outEnLink.textContent, 'sign in to xhandy.app');
  assert.equal(outEnLink.href, 'chrome-extension://ext-pop/src/options/options.html#ai');
  outEnLink.dispatch('click');
  assert.deepEqual(outEn.createdTabs, ['chrome-extension://ext-pop/src/options/options.html#ai']);

  const outZh = await openPopup({ settings: { lang: 'zh', aiEnabled: true } });
  assert.deepEqual(outZh.popData.children.map(n => n.tag), ['#text', 'a', '#text']);
  assert.equal(textOf(outZh.popData), '默认不联网。可选：登录 xhandy.app，每月免费 30 次云端 AI 草稿。开启 AI 后只使用你选的服务商或 Xhandy 云端。');
  const outZhLink = outZh.popData.querySelector('a');
  assert.equal(outZhLink.textContent, '登录 xhandy.app');
  assert.equal(outZhLink.href, 'chrome-extension://ext-pop/src/options/options.html#ai');
  outZhLink.dispatch('click');
  assert.deepEqual(outZh.createdTabs, ['chrome-extension://ext-pop/src/options/options.html#ai']);

  // 2. Valid local xh:account session -> signed-in text with link to options #account (en & zh).
  const inEn = await openPopup({ settings: { lang: 'en', aiEnabled: false }, account: { token: 'valid-token', expiresAt: futureExpiry, id: 's1' } });
  assert.deepEqual(inEn.popData.children.map(n => n.tag), ['#text', 'a', '#text']);
  assert.equal(textOf(inEn.popData), 'Offline by default. Signed in to xhandy.app. Enabled AI uses only the provider you choose or Xhandy Cloud.');
  const inEnLink = inEn.popData.querySelector('a');
  assert.equal(inEnLink.textContent, 'xhandy.app');
  assert.equal(inEnLink.href, 'chrome-extension://ext-pop/src/options/options.html#account');
  inEnLink.dispatch('click');
  assert.deepEqual(inEn.createdTabs, ['chrome-extension://ext-pop/src/options/options.html#account']);

  const inZh = await openPopup({ settings: { lang: 'zh', aiEnabled: true }, account: { token: 'valid-token', expiresAt: futureExpiry, id: 's1' } });
  assert.deepEqual(inZh.popData.children.map(n => n.tag), ['#text', 'a', '#text']);
  assert.equal(textOf(inZh.popData), '默认不联网。已登录 xhandy.app。开启 AI 后只使用你选的服务商或 Xhandy 云端。');
  const inZhLink = inZh.popData.querySelector('a');
  assert.equal(inZhLink.textContent, 'xhandy.app');
  assert.equal(inZhLink.href, 'chrome-extension://ext-pop/src/options/options.html#account');
  inZhLink.dispatch('click');
  assert.deepEqual(inZh.createdTabs, ['chrome-extension://ext-pop/src/options/options.html#account']);

  // 3. Expired local xh:account session -> treated as signed out (#ai link).
  const expired = await openPopup({ settings: { lang: 'en', aiEnabled: false }, account: { token: 'old-token', expiresAt: pastExpiry, id: 's1' } });
  const expiredLink = expired.popData.querySelector('a');
  assert.equal(expiredLink.textContent, 'sign in to xhandy.app');
  assert.equal(expiredLink.href, 'chrome-extension://ext-pop/src/options/options.html#ai');

  // 4. CLOUD_ENABLED = false -> plain old pop_data text with no link (en & zh).
  const offEn = await openPopup({ settings: { lang: 'en', aiEnabled: false }, cloudEnabled: false });
  assert.equal(offEn.popData.querySelectorAll('a').length, 0);
  assert.equal(textOf(offEn.popData), 'Offline by default; optional account uses xhandy.app and enabled AI uses only the provider you choose or Xhandy Cloud.');

  const offZh = await openPopup({ settings: { lang: 'zh', aiEnabled: false }, cloudEnabled: false });
  assert.equal(offZh.popData.querySelectorAll('a').length, 0);
  assert.equal(textOf(offZh.popData), '默认不联网；可选账号连接 xhandy.app，开启 AI 后只使用你选的服务商或 Xhandy 云端。');
});
