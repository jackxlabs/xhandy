(function () {
  const XH = globalThis.XH, ai = XH.ai, $ = id => document.getElementById(id);
  const fields = ['aiProvider', 'aiBase', 'aiModel', 'aiLanguage', 'aiCustomLanguage', 'aiTone', 'aiExamples', 'aiEnabled'];
  let currentBase = '', busy = false;
  const status = text => { $('aiStatus').textContent = text; };
  function options(id, values, label) {
    const select = $(id), value = select.value;
    select.replaceChildren(...values.map(v => { const o = document.createElement('option'); o.value = v; o.textContent = label(v); return o; }));
    select.value = value;
  }
  function translate() {
    options('aiProvider', Object.keys(ai.PRESETS), v => v === 'cloud' ? XH.t('ai_cloud') : v === 'custom' ? XH.t('ai_lang_custom') : ai.PRESETS[v].name);
    options('aiLanguage', ai.LANGUAGES, ai.languageLabel);
    options('aiTone', ai.TONES, v => XH.t('ai_tone_' + v));
  }
  function dependencies() {
    $('aiBase').readOnly = $('aiProvider').value !== 'custom';
    const cloud = $('aiProvider').value === 'cloud';
    $('aiKey').disabled = cloud || $('aiProvider').value === 'ollama';
    $('aiModel').disabled = cloud;
    $('aiBase').disabled = cloud;
    $('aiCustomLanguage').disabled = $('aiLanguage').value !== 'custom';
  }
  async function load() {
    translate();
    const s = (await XH.store.get()).settings;
    for (const key of fields) $(key)[$(key).type === 'checkbox' ? 'checked' : 'value'] = s[key];
    loadPrefs(s);
    currentBase = s.aiBase;
    const saved = (await chrome.storage.local.get('xh:aiKey'))['xh:aiKey'];
    $('aiKey').value = saved?.base === currentBase ? saved.key : '';
    dependencies();
    await cloudAvailability();
  }
  async function cloudAvailability() {
    const result = await chrome.runtime.sendMessage({ type: 'xh-account-status' }).catch(() => ({}));
    for (const option of $('aiProvider').children) if (option.value === 'cloud') option.disabled = !result?.connected;
  }
  document.addEventListener('xh-account-changed', cloudAvailability);
  $('aiProvider').addEventListener('change', () => {
    const preset = ai.PRESETS[$('aiProvider').value];
    $('aiBase').value = preset.base; $('aiModel').value = preset.model;
    $('aiKey').value = ''; $('aiEnabled').checked = false; dependencies();
  });
  $('aiBase').addEventListener('input', () => {
    if ($('aiBase').value !== currentBase) { $('aiKey').value = ''; $('aiEnabled').checked = false; }
  });
  $('aiLanguage').addEventListener('change', dependencies);
  $('aiSave').addEventListener('click', async () => {
    if (busy) return;
    busy = true; $('aiSave').disabled = true; $('aiTest').disabled = true;
    try {
      const patch = Object.fromEntries(fields.map(k => [k, $(k).type === 'checkbox' ? $(k).checked : $(k).value.trim()]));
      const c = ai.config(patch), key = $('aiKey').value.trim();
      if (patch.aiEnabled && !['ollama', 'cloud'].includes(c.provider) && !key) throw new Error('key');
      if (patch.aiLanguage === 'custom' && (!patch.aiCustomLanguage || patch.aiCustomLanguage.length > 80)) throw new Error('input');
      if (key.length > 4096 || /[\r\n]/.test(key)) throw new Error('key');
      // Must be called directly in this user gesture, before any storage await.
      if (patch.aiEnabled && !await chrome.permissions.request({ origins: [c.permission] })) throw new Error('permission');
      if (patch.aiEnabled && c.provider === 'cloud' && !(await chrome.runtime.sendMessage({ type: 'xh-account-status' }))?.connected) throw new Error('login');
      await XH.store.update(['settings'], s => { s.settings.aiEnabled = false; });
      if (c.provider !== 'cloud') await chrome.storage.local.set({ 'xh:aiKey': { base: c.base, key: c.provider === 'ollama' ? '' : key } });
      patch.aiBase = c.base; patch.aiConfigured = true;
      await XH.store.update(['settings'], s => Object.assign(s.settings, patch));
      currentBase = c.base; status(XH.t('ai_saved'));
    } catch (e) {
      // A malformed unsaved endpoint must never prevent turning the existing configuration off.
      if (!$('aiEnabled').checked) await XH.store.update(['settings'], s => { s.settings.aiEnabled = false; s.settings.aiConfigured = true; });
      status(XH.t('ai_error_' + (['key', 'permission', 'input', 'config', 'login'].includes(e.message) ? e.message : 'config'))); }
    finally { busy = false; $('aiSave').disabled = false; $('aiTest').disabled = false; }
  });
  $('aiTest').addEventListener('click', async () => {
    $('aiTest').disabled = true; status(XH.t('ai_loading'));
    try {
      const result = await chrome.runtime.sendMessage({ type: 'xh-ai-test' });
      status(result.error ? XH.t('ai_error_' + result.error) + (result.status ? ` (HTTP ${result.status})` : '') : XH.t('ai_success'));
    } catch { status(XH.t('ai_error_network')); }
    finally { $('aiTest').disabled = false; }
  });
  // How drafts sound: saved as you type, unlike the provider settings above, which wait for Apply.
  const PREFS = ['aiAbout', 'aiAvoid', 'aiExtra'];
  let avoidCustom = false, prefsStatusTimer = null;
  const prefsTimers = {}; // one per box, so typing in the next box never drops the last one's save
  function counts() { for (const id of PREFS) $(id + 'Count').textContent = `${$(id).value.length}/${$(id).maxLength}`; }
  function showAvoid(s) {
    avoidCustom = s.aiAvoidCustom === true;
    $('aiAvoid').value = avoidCustom ? s.aiAvoid ?? '' : XH.t('ai_avoid_default');
  }
  function loadPrefs(s) {
    for (const id of PREFS) clearTimeout(prefsTimers[id]);
    $('aiAbout').value = s.aiAbout ?? ''; $('aiExtra').value = s.aiExtra ?? ''; showAvoid(s); counts();
  }
  async function savePrefs(patch) {
    await XH.store.update(['settings'], s => Object.assign(s.settings, patch));
    $('aiPrefsStatus').textContent = XH.t('opt_saved');
    clearTimeout(prefsStatusTimer); prefsStatusTimer = setTimeout(() => { $('aiPrefsStatus').textContent = ''; }, 1500);
  }
  // The first edit of the Avoid box makes the list the user's own; until then the built-in list is used.
  const prefsPatch = id => (id === 'aiAvoid' ? { aiAvoid: $('aiAvoid').value, aiAvoidCustom: avoidCustom = true } : { [id]: $(id).value });
  for (const id of PREFS) {
    $(id).addEventListener('input', () => {
      counts(); if (id === 'aiAvoid') avoidCustom = true;
      clearTimeout(prefsTimers[id]); prefsTimers[id] = setTimeout(() => savePrefs(prefsPatch(id)), 500);
    });
    $(id).addEventListener('change', () => { clearTimeout(prefsTimers[id]); savePrefs(prefsPatch(id)); });
  }
  $('aiAvoidRestore').addEventListener('click', async () => {
    clearTimeout(prefsTimers.aiAvoid);
    await savePrefs({ aiAvoidCustom: false, aiAvoid: '' });
    showAvoid({ aiAvoidCustom: false }); counts();
  });
  // Existing options load/import/reset drives this event after language and store refresh.
  document.addEventListener('xh-options-loaded', load);
  document.addEventListener('xh-lang-changed', () => { translate(); cloudAvailability(); if (!avoidCustom) { showAvoid({ aiAvoidCustom: false }); counts(); } });
  load();
})();
