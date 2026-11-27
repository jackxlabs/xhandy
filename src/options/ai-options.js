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
    const providers = Object.keys(ai.PRESETS).filter(v => ai.CLOUD_ENABLED || v !== 'cloud');
    options('aiProvider', providers, v => v === 'cloud' ? XH.t('ai_cloud') : v === 'custom' ? XH.t('ai_lang_custom') : ai.PRESETS[v].name);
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
    syncSeq++;
    translate();
    const all = await XH.store.get();
    const s = all.settings;
    // When Xhandy Cloud is switched off, display the default own-key preset instead of a blank dropdown.
    const view = !ai.CLOUD_ENABLED && s.aiProvider === 'cloud'
      ? { ...s, aiProvider: 'openrouter', aiBase: ai.PRESETS.openrouter.base, aiModel: ai.PRESETS.openrouter.model, aiEnabled: false }
      : s;
    for (const key of fields) $(key)[$(key).type === 'checkbox' ? 'checked' : 'value'] = view[key];
    loadPrefs(s, all.relMeta?.me?.bio ?? null);
    currentBase = view.aiBase;
    const saved = (await chrome.storage.local.get('xh:aiKey'))['xh:aiKey'];
    $('aiKey').value = saved?.base === currentBase ? saved.key : '';
    dependencies();
    await cloudAvailability();
  }
  async function cloudAvailability() {
    if (!ai.CLOUD_ENABLED) return;
    const result = await chrome.runtime.sendMessage({ type: 'xh-account-status' }).catch(() => ({}));
    for (const option of $('aiProvider').children) if (option.value === 'cloud') option.disabled = !result?.connected;
  }
  if (ai.CLOUD_ENABLED) document.addEventListener('xh-account-changed', cloudAvailability);
  $('aiProvider').addEventListener('change', () => {
    const preset = ai.PRESETS[$('aiProvider').value];
    if (!preset) return;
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
  let aboutCustom = false, knownBio = null, avoidCustom = false, prefsStatusTimer = null, syncSeq = 0;
  const prefsTimers = {}; // one per box, so typing in the next box never drops the last one's save
  function counts() { for (const id of PREFS) $(id + 'Count').textContent = `${$(id).value.length}/${$(id).maxLength}`; }
  function renderAboutMeta() {
    const statusEl = $('aiAboutStatus'), restoreEl = $('aiAboutRestore');
    const hasBio = typeof knownBio === 'string' && knownBio.length > 0;
    if (aboutCustom) {
      if (statusEl) { statusEl.textContent = ''; statusEl.hidden = true; }
      if (restoreEl) restoreEl.hidden = !hasBio;
    } else {
      const key = knownBio === null ? 'ai_about_bio_unknown' : hasBio ? 'ai_about_from_bio' : 'ai_about_bio_empty';
      if (statusEl) { statusEl.textContent = XH.t(key); statusEl.hidden = false; }
      if (restoreEl) restoreEl.hidden = true;
    }
  }
  function showAbout(s, bio) {
    aboutCustom = s.aiAboutCustom === true;
    if (bio !== undefined) knownBio = typeof bio === 'string' ? bio : null;
    $('aiAbout').value = s.aiAbout ?? '';
    renderAboutMeta();
  }
  function showAvoid(s) {
    avoidCustom = s.aiAvoidCustom === true;
    $('aiAvoid').value = avoidCustom ? s.aiAvoid ?? '' : XH.t('ai_avoid_default');
  }
  function loadPrefs(s, bio) {
    for (const id of PREFS) { clearTimeout(prefsTimers[id]); prefsTimers[id] = null; }
    $('aiExtra').value = s.aiExtra ?? ''; showAbout(s, bio); showAvoid(s); counts();
  }
  async function savePrefs(patch) {
    await XH.store.update(['settings'], s => Object.assign(s.settings, patch));
    $('aiPrefsStatus').textContent = XH.t('opt_saved');
    clearTimeout(prefsStatusTimer); prefsStatusTimer = setTimeout(() => { $('aiPrefsStatus').textContent = ''; }, 1500);
  }
  // The first edit of About me or Avoid makes it the user's own; until then they follow the X bio / built-in list.
  const prefsPatch = id => (
    id === 'aiAvoid' ? { aiAvoid: $('aiAvoid').value, aiAvoidCustom: avoidCustom = true } :
    id === 'aiAbout' ? { aiAbout: $('aiAbout').value, aiAboutCustom: aboutCustom = true } :
    { [id]: $(id).value }
  );
  for (const id of PREFS) {
    $(id).addEventListener('input', () => {
      counts();
      if (id === 'aiAvoid') avoidCustom = true;
      if (id === 'aiAbout') { aboutCustom = true; renderAboutMeta(); }
      clearTimeout(prefsTimers[id]);
      prefsTimers[id] = setTimeout(() => { prefsTimers[id] = null; savePrefs(prefsPatch(id)); }, 500);
    });
    $(id).addEventListener('change', () => {
      clearTimeout(prefsTimers[id]); prefsTimers[id] = null;
      if (id === 'aiAbout') { aboutCustom = true; renderAboutMeta(); }
      savePrefs(prefsPatch(id));
    });
  }
  $('aiAboutRestore')?.addEventListener('click', async () => {
    if (typeof knownBio !== 'string' || !knownBio) return;
    clearTimeout(prefsTimers.aiAbout); prefsTimers.aiAbout = null;
    const bio = knownBio;
    await savePrefs({ aiAboutCustom: false, aiAbout: bio });
    syncSeq++;
    showAbout({ aiAboutCustom: false, aiAbout: bio }); counts();
  });
  $('aiAvoidRestore').addEventListener('click', async () => {
    clearTimeout(prefsTimers.aiAvoid); prefsTimers.aiAvoid = null;
    await savePrefs({ aiAvoidCustom: false, aiAvoid: '' });
    showAvoid({ aiAvoidCustom: false }); counts();
  });
  // Refresh About me and its status when x.com records a bio while settings is open, without overwriting active typing.
  chrome.storage?.onChanged?.addListener(async (changes, area) => {
    if (area !== 'local' || (!changes['xh:settings'] && !changes['xh:relMeta'])) return;
    const seq = ++syncSeq;
    const all = await XH.store.get();
    if (seq !== syncSeq) return;
    if (document.activeElement === $('aiAbout')) {
      knownBio = typeof all.relMeta?.me?.bio === 'string' ? all.relMeta.me.bio : null;
      if (!prefsTimers.aiAbout) aboutCustom = all.settings.aiAboutCustom === true;
      renderAboutMeta();
    } else {
      clearTimeout(prefsTimers.aiAbout); prefsTimers.aiAbout = null;
      showAbout(all.settings, all.relMeta?.me?.bio ?? null); counts();
    }
  });
  // Existing options load/import/reset drives this event after language and store refresh.
  document.addEventListener('xh-options-loaded', load);
  document.addEventListener('xh-lang-changed', () => { translate(); cloudAvailability(); renderAboutMeta(); if (!avoidCustom) { showAvoid({ aiAvoidCustom: false }); counts(); } });
  load();
})();
