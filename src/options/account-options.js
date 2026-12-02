(function () {
  const XH = globalThis.XH, ai = XH.ai, $ = id => document.getElementById(id);
  if (!ai?.CLOUD_ENABLED) return;
  let generation = 0, busy = false, logoutNotice = null, loginGeneration = 0;
  const message = type => chrome.runtime.sendMessage({ type });
  function links() {
    $('accountUpgrade').href = ai.cloudUrl('pricing', XH.lang);
    $('accountManage').href = ai.cloudUrl('account', XH.lang);
  }
  async function load(refresh = false) {
    const version = ++generation;
    links();
    try {
      const result = await chrome.runtime.sendMessage({ type: 'xh-account-status', refresh });
      if (version !== generation) return;
      const connected = result.connected === true;
      $('accountLogin').hidden = connected;
      $('accountLogout').hidden = !connected; $('accountRefresh').hidden = !connected;
      $('accountUpgrade').hidden = result.tier !== 'free'; $('accountManage').hidden = !connected;
      $('accountChooseAi').hidden = !connected;
      // Never signed in (or signed out): no status line; "sign in again" would read like an error to a new user.
      $('accountStatus').textContent = result.error && result.error !== 'login' ? XH.t('ai_error_' + result.error) : connected ? XH.t('account_connected') : '';
      if (result.email) {
        $('accountStatus').textContent = `${result.email} · ${result.tier} · ` + (result.usage
          ? XH.t('account_usage', { used: result.usage.used, limit: result.usage.limit, date: new Date(result.usage.resetsAt).toLocaleDateString(XH.lang === 'zh' ? 'zh-CN' : 'en-US') })
          : XH.t('account_usage_unavailable'));
      }
      if (!connected && logoutNotice) {
        $('accountStatus').textContent = XH.t(logoutNotice);
        $('accountManage').hidden = logoutNotice !== 'account_revoke_warning';
      }
    } catch { if (version === generation) $('accountStatus').textContent = XH.t('ai_error_network'); }
  }
  async function startLogin(statusEl = $('accountStatus'), triggerBtn = $('accountLogin')) {
    if (busy) return;
    logoutNotice = null; generation++;
    busy = true;
    const btns = [...new Set([$('accountLogin'), triggerBtn].filter(Boolean))];
    for (const b of btns) b.disabled = true;
    try {
      // Request permission in the click gesture, before any other async operation.
      if (!await chrome.permissions.request({ origins: [ai.CLOUD_PERMISSION] })) {
        if (statusEl) statusEl.textContent = XH.t('ai_error_permission');
        return;
      }
      await chrome.tabs.create({ url: ai.cloudUrl('login', XH.lang) + '?client=extension&extension_id=' + encodeURIComponent(chrome.runtime.id) });
      if (statusEl) statusEl.textContent = XH.t('account_login_opened');
    } catch { if (statusEl) statusEl.textContent = XH.t('ai_error_network'); }
    finally { busy = false; for (const b of btns) b.disabled = false; }
  }
  XH.startCloudLogin = startLogin;
  $('accountLogin').addEventListener('click', () => startLogin());
  $('accountRefresh').addEventListener('click', () => load(true));
  $('accountLogout').addEventListener('click', async () => {
    if (busy) return;
    busy = true; $('accountLogout').disabled = true;
    generation++;
    const loginVersion = loginGeneration;
    try {
      const result = await message('xh-account-logout');
      if (loginVersion !== loginGeneration) return;
      logoutNotice = result.warning ? 'account_revoke_warning' : result.error ? 'ai_error_network' : 'account_logged_out';
      await load(false);
    } catch { $('accountStatus').textContent = XH.t('ai_error_network'); }
    finally { busy = false; $('accountLogout').disabled = false; }
  });
  const refreshIfVisible = () => { if (!$('sec-account').hidden) load(true); };
  document.addEventListener('xh-section-changed', refreshIfVisible);
  document.addEventListener('xh-options-loaded', () => load(!$('sec-account').hidden));
  document.addEventListener('xh-lang-changed', refreshIfVisible);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes['xh:account']) {
      if (changes['xh:account'].newValue) { logoutNotice = null; loginGeneration++; }
      document.dispatchEvent(new CustomEvent('xh-account-changed'));
      load(!$('sec-account').hidden);
    }
  });
  load(!$('sec-account').hidden);
})();
