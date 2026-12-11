(async function () {
  const { store, LANGS } = globalThis.XH;
  const XH = globalThis.XH;
  const $ = (id) => document.getElementById(id);

  const NUMS = [
    "staleHours",
    "heatWarm",
    "heatHot",
    "dupThreshold",
    "dupWindow",
    "repeatShort",
    "dailyReplyGoal",
    "relStaleDays",
    "followLimit",
    "unfollowLimit",
    "followPace",
    "unfollowPace",
    "paceMinutes",
    "quietDays",
    "tintFull",
    "tintHalfLife",
  ];

  const CHECKS = [
    "showAge",
    "showHeat",
    "showSeen",
    "showInbound",
    "showTint",
    "showReplies",
    "showReplied",
    "showRel",
    "dupWarn",
    "followWarn",
    "hud",
    "countTime",
    "keyAccounts",
    "topPosts",
    "review",
    "savedPosts",
    "hotPosts",
    "localNotes",
    "aiButton",
  ];

  const SECTION_KEY = "xh:opt_section";
  const CLOUD_ENABLED = !!XH.ai?.CLOUD_ENABLED;
  const VALID_SECTIONS = ["general", "badges", "rel", "dup", "keys", "notes", ...(CLOUD_ENABLED ? ["account"] : []), "ai", "data"];

  const accountNav = document.querySelector('.opt-nav-item[data-section="account"]');
  if (accountNav) accountNav.hidden = !CLOUD_ENABLED;
  if (!CLOUD_ENABLED && $("sec-account")) $("sec-account").hidden = true;

  let lastRelMeta = null;
  let lastRelCount = 0;
  let allKeys = {};
  let allNotes = {};
  let allPeople = {};
  let keyQuery = "";
  let noteQuery = "";
  let noteFilterStatus = "";
  let savedTimer = null;
  const inputDebounceTimers = {};

  function getStoredSection() {
    try {
      const val = sessionStorage.getItem(SECTION_KEY);
      return VALID_SECTIONS.includes(val) ? val : "general";
    } catch (_) {
      return "general";
    }
  }

  function storeSection(name) {
    try {
      sessionStorage.setItem(SECTION_KEY, name);
    } catch (_) {}
  }

  function switchSection(secName) {
    if (!VALID_SECTIONS.includes(secName)) secName = "general";
    const targetId = "sec-" + secName;
    const targetEl = $(targetId);
    if (!targetEl) return;

    document.querySelectorAll(".opt-section").forEach((sec) => {
      sec.hidden = sec.id !== targetId;
    });

    document.querySelectorAll(".opt-nav-item").forEach((btn) => {
      const isCurrent = btn.dataset.section === secName;
      if (isCurrent) {
        btn.setAttribute("aria-current", "true");
        btn.classList.add("active");
      } else {
        btn.removeAttribute("aria-current");
        btn.classList.remove("active");
      }
    });

    storeSection(secName);
    document.dispatchEvent(new CustomEvent("xh-section-changed", { detail: secName }));
  }

  function checkHash() {
    const hash = (location.hash || "").replace(/^#/, "");
    if (!hash) return false;
    const secName = hash.replace(/^sec-/, "");
    if (VALID_SECTIONS.includes(secName)) {
      switchSection(secName);
      return true;
    }
    if (secName === "account" || $("sec-" + secName)) {
      switchSection("general");
      return true;
    }
    const target = document.getElementById(hash);
    if (target) {
      const parentSec = target.closest(".opt-section");
      if (parentSec) {
        const sName = parentSec.id.replace(/^sec-/, "");
        switchSection(VALID_SECTIONS.includes(sName) ? sName : "general");
        return true;
      }
    }
    return false;
  }

  document.querySelectorAll(".opt-nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sec = btn.dataset.section;
      if (sec) switchSection(sec);
    });
  });

  window.addEventListener("hashchange", checkHash);

  function applyI18n() {
    document.documentElement.lang = XH.lang === "zh" ? "zh-CN" : "en";
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = XH.t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
      el.placeholder = XH.t(el.getAttribute("data-i18n-ph"));
    });
    const titleEl = document.querySelector("title[data-i18n]");
    if (titleEl) {
      document.title = XH.t(titleEl.getAttribute("data-i18n"));
    }
  }

  function renderLangSelect(chosen) {
    const sel = $("lang");
    if (!sel) return;
    const currentVal = chosen !== undefined ? chosen : sel.value || "auto";
    sel.replaceChildren();

    const autoOpt = document.createElement("option");
    autoOpt.value = "auto";
    autoOpt.textContent = XH.t("opt_lang_auto");
    sel.appendChild(autoOpt);

    for (const lang of XH.LANGS) {
      const opt = document.createElement("option");
      opt.value = lang.code;
      opt.textContent = lang.name;
      sel.appendChild(opt);
    }
    sel.value = currentVal;
  }

  function renderRelStatus() {
    const relStatusEl = $("relStatus");
    if (!relStatusEl) return;
    const last = lastRelMeta && lastRelMeta.last;
    const mins = last ? Math.round((Date.now() - last) / 60000) : null;
    relStatusEl.textContent = last
      ? XH.t("opt_rel_known", { n: lastRelCount, mins })
      : XH.t("opt_rel_none");
  }

  function syncDisabled() {
    const showAge = $("showAge");
    const showHeat = $("showHeat");
    if (showAge && showHeat) {
      showHeat.disabled = !showAge.checked;
    }
    const showSeen = $("showSeen");
    const showInbound = $("showInbound");
    if (showSeen && showInbound) {
      showInbound.disabled = !showSeen.checked;
    }
    const showTint = $("showTint");
    const tintFull = $("tintFull");
    const tintHalfLife = $("tintHalfLife");
    if (showTint) {
      if (tintFull) tintFull.disabled = !showTint.checked;
      if (tintHalfLife) tintHalfLife.disabled = !showTint.checked;
    }
  }

  function updateSwitchAria(el) {
    if (el) {
      el.setAttribute("aria-checked", String(el.checked));
    }
  }

  function showSaved() {
    const statusEl = $("status");
    if (!statusEl) return;
    statusEl.textContent = XH.t("opt_saved");
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
      statusEl.textContent = "";
    }, 1500);
  }

  async function saveSetting(key, value) {
    let finalVal = value;
    if (store.SETTING_RANGES[key]) {
      if (typeof finalVal !== "number" || !Number.isFinite(finalVal)) return;
      finalVal = store.clampSetting(key, finalVal);
      const el = $(key);
      if (el && Number(el.value) !== finalVal) {
        el.value = finalVal;
      }
    }

    await store.update(["settings"], (s) => {
      s.settings[key] = finalVal;
    });

    showSaved();
  }

  function markFieldInvalid(key, el, invalid) {
    const errEl = $("err-" + key);
    if (invalid) {
      el.setAttribute("aria-invalid", "true");
      if (errEl) {
        errEl.hidden = false;
        el.setAttribute("aria-errormessage", "err-" + key);
      }
    } else {
      el.removeAttribute("aria-invalid");
      el.removeAttribute("aria-errormessage");
      if (errEl) errEl.hidden = true;
    }
  }

  async function handleNumberCommit(key, el) {
    if (inputDebounceTimers[key]) {
      clearTimeout(inputDebounceTimers[key]);
      inputDebounceTimers[key] = null;
    }
    const raw = el.value.trim();
    if (raw === "" || Number.isNaN(Number(raw))) {
      markFieldInvalid(key, el, true);
      return;
    }
    markFieldInvalid(key, el, false);
    await saveSetting(key, Number(raw));
  }

  function emptyRow(textKey) {
    const empty = document.createElement("div");
    empty.className = "key-empty";
    empty.textContent = XH.t(textKey);
    return empty;
  }

  // A row of the key accounts or notes list: link to the profile, one line of details, a remove button.
  function listRow(h, entry, metaText, removeText, onRemove) {
    const row = document.createElement("div");
    row.className = "key-row";
    row.dataset.handle = h;

    const info = document.createElement("div");
    info.className = "key-row-info";
    const link = document.createElement("a");
    const displayH = entry.h || h;
    link.href = "https://x.com/" + displayH;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "@" + displayH;
    const meta = document.createElement("span");
    meta.className = "key-row-meta";
    meta.textContent = metaText;
    info.append(link, meta);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "remove";
    removeBtn.dataset.handle = h;
    removeBtn.textContent = removeText;
    removeBtn.addEventListener("click", onRemove);

    row.append(info, removeBtn);
    return row;
  }

  function renderKeyAccountsList() {
    const listEl = $("keyList");
    if (!listEl) return;
    const now = Date.now();
    const rows = Object.entries(allKeys)
      .filter(([h]) => store.isHandle(h))
      .filter(([h, entry]) => !keyQuery || h.includes(keyQuery) || (entry.h || "").toLowerCase().includes(keyQuery))
      .sort(([a], [b]) => a.localeCompare(b));

    listEl.replaceChildren();
    if (!rows.length) {
      listEl.appendChild(emptyRow("opt_keys_empty"));
      return;
    }

    for (const [h, entry] of rows) {
      const p = allPeople[h];
      const youStr = p && p.last ? XH.ago(p.last, now) : XH.t("key_never");
      const themStr = p && p.in && p.in.last ? XH.ago(p.in.last, now) : XH.t("key_never");
      const inter = XH.t("key_both_last", { you: youStr, them: themStr });
      const addedDate = entry.t ? new Date(entry.t).toLocaleDateString() : "";
      const metaText = addedDate ? `${XH.t("opt_keys_added_date", { date: addedDate })} · ${inter}` : inter;
      listEl.appendChild(
        listRow(h, entry, metaText, XH.t("opt_key_remove"), async () => {
          await store.update(["keys"], (s) => {
            delete s.keys[h];
          });
          delete allKeys[h];
          renderKeyAccountsList();
        })
      );
    }
  }

  function renderNotesList() {
    const listEl = $("noteList");
    if (!listEl) return;
    const entries = Object.entries(allNotes).filter(([h]) => store.isHandle(h));

    listEl.replaceChildren();
    if (!entries.length) {
      listEl.appendChild(emptyRow("opt_notes_empty"));
      return;
    }

    const filtered = entries
      .filter(([h, entry]) => {
        if (noteFilterStatus && entry.s !== noteFilterStatus) return false;
        if (!noteQuery) return true;
        const q = noteQuery.replace(/^@/, "").toLowerCase();
        if (h.toLowerCase().includes(q) || (entry.h || "").toLowerCase().includes(q)) return true;
        if (Array.isArray(entry.tags) && entry.tags.some((t) => t.toLowerCase().includes(q))) return true;
        if (entry.text && entry.text.toLowerCase().includes(q)) return true;
        return false;
      })
      .sort(([, a], [, b]) => (b.u || b.t || 0) - (a.u || a.t || 0));

    if (!filtered.length) {
      listEl.appendChild(emptyRow("opt_notes_none"));
      return;
    }

    for (const [h, entry] of filtered) {
      const parts = [];
      if (entry.s) parts.push(XH.t("note_s_" + entry.s));
      if (Array.isArray(entry.tags) && entry.tags.length > 0) {
        parts.push(entry.tags.map((t) => "#" + t).join(" "));
      }
      if (entry.text) {
        const firstLine = entry.text.split("\n")[0].trim();
        const truncated = Array.from(firstLine).slice(0, 80).join("");
        if (truncated) parts.push(truncated);
      }
      const dateVal = entry.u || entry.t;
      if (dateVal) {
        const dateStr = new Date(dateVal).toLocaleDateString();
        parts.push(XH.t("opt_note_last_edited", { date: dateStr }));
      }
      listEl.appendChild(
        listRow(h, entry, parts.join(" · "), XH.t("opt_note_del"), async () => {
          await store.update(["notes"], (s) => {
            delete s.notes[h];
          });
          delete allNotes[h];
          renderNotesList();
        })
      );
    }
  }

  async function load() {
    const all = await store.get();
    const s = all.settings;

    XH.setLang(XH.resolveLang(s.lang, navigator.language));
    applyI18n();
    renderLangSelect(s.lang);
    renderSavedFullUsage();

    allKeys = all.keys || {};
    allNotes = all.notes || {};
    allPeople = all.people || {};
    renderKeyAccountsList();
    renderNotesList();

    for (const k of NUMS) {
      if ($(k)) {
        $(k).value = s[k];
        markFieldInvalid(k, $(k), false);
      }
    }
    for (const k of CHECKS) {
      if ($(k)) {
        $(k).checked = !!s[k];
        updateSwitchAria($(k));
      }
    }
    syncDisabled();

    lastRelCount = Object.keys(all.rel || {}).length;
    lastRelMeta = all.relMeta;
    renderRelStatus();

    document.dispatchEvent(new Event("xh-options-loaded"));
    if (!checkHash()) {
      switchSection(getStoredSection());
    }
  }

  $("lang").addEventListener("change", async (e) => {
    const lang = e.target.value;
    await saveSetting("lang", lang);
    XH.setLang(XH.resolveLang(lang, navigator.language));
    applyI18n();
    renderLangSelect(lang);
    renderKeyAccountsList();
    renderNotesList();
    renderRelStatus();
    document.dispatchEvent(new Event("xh-lang-changed"));
  });

  for (const k of CHECKS) {
    const el = $(k);
    if (!el) continue;
    el.addEventListener("change", async () => {
      syncDisabled();
      updateSwitchAria(el);
      await saveSetting(k, el.checked);
    });
  }

  for (const k of NUMS) {
    const el = $(k);
    if (!el) continue;

    el.addEventListener("input", () => {
      if (inputDebounceTimers[k]) {
        clearTimeout(inputDebounceTimers[k]);
        inputDebounceTimers[k] = null;
      }
      const raw = el.value.trim();
      if (raw === "" || Number.isNaN(Number(raw))) {
        markFieldInvalid(k, el, true);
        return;
      }
      markFieldInvalid(k, el, false);
      inputDebounceTimers[k] = setTimeout(() => {
        inputDebounceTimers[k] = null;
        handleNumberCommit(k, el);
      }, 600);
    });

    el.addEventListener("change", () => {
      handleNumberCommit(k, el);
    });
  }

  const hudResetBtn = $("hudReset");
  if (hudResetBtn) {
    hudResetBtn.addEventListener("click", async () => {
      await store.update(["settings"], (s) => {
        s.settings.hudRight = 16;
        s.settings.hudBottom = 16;
      });
      showSaved();
    });
  }

  $("keySearch").addEventListener("input", (e) => {
    keyQuery = e.target.value.trim().replace(/^@/, "").toLowerCase();
    renderKeyAccountsList();
  });

  if ($("noteSearch")) {
    $("noteSearch").addEventListener("input", (e) => {
      noteQuery = e.target.value.trim().toLowerCase();
      renderNotesList();
    });
  }

  if ($("noteFilter")) {
    $("noteFilter").addEventListener("change", (e) => {
      noteFilterStatus = e.target.value;
      renderNotesList();
    });
  }

  $("keyAddBtn").addEventListener("click", async () => {
    const rawVal = $("keyPaste").value;
    const lines = rawVal.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    let added = 0;
    let skipped = 0;
    const toAdd = [];
    for (const line of lines) {
      const h = line.replace(/^@/, "").trim();
      if (store.isHandle(h)) {
        toAdd.push(h);
      } else {
        skipped++;
      }
    }
    if (toAdd.length > 0) {
      const now = Date.now();
      await store.update(["keys"], (s) => {
        if (!s.keys) s.keys = {};
        for (const h of toAdd) {
          const lower = h.toLowerCase();
          if (!s.keys[lower]) {
            s.keys[lower] = { h, t: now };
            added++;
          }
        }
      });
      const data = await store.get();
      allKeys = data.keys || {};
      renderKeyAccountsList();
    }
    $("keyPaste").value = "";
    if (skipped > 0) {
      const key = skipped === 1 ? "opt_keys_skipped" : "opt_keys_skipped_plural";
      $("keyAddReport").textContent = XH.t(key, { n: skipped });
    } else if (added > 0) {
      $("keyAddReport").textContent = XH.t("opt_keys_added", { n: added });
    } else {
      $("keyAddReport").textContent = "";
    }
  });

  // Writes of the saved posts' whole texts run in the service worker, one after another (store.updateSavedFull).
  const worker = (message) => chrome.runtime.sendMessage(message).catch(() => null);

  // How much of the budget for whole texts and article bodies of saved posts is used.
  async function renderSavedFullUsage() {
    const out = $("savedFullUsage");
    if (!out) return;
    const full = await store.readSavedFull();
    let used = 0;
    let bodies = 0;
    for (const e of Object.values(full)) {
      used += store.fullSize(e);
      if (e.b) bodies++;
    }
    const n = (x) => x.toLocaleString(XH.lang === "zh" ? "zh-CN" : "en-US");
    out.textContent = XH.t("opt_saved_full_usage", { used: n(used), max: n(store.FULL_BUDGET), n: n(bodies) });
  }

  $("export").addEventListener("click", async () => {
    const data = await store.get();
    data.savedFull = await store.readSavedFull();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `xhandy-${store.dayKey()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  const MAX_IMPORT_BYTES = 50 * 1048576;
  $("import-btn").addEventListener("click", () => $("import").click());
  $("import").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    // An export holds at most a few MB; anything far bigger is not one, and parsing it would hang the page.
    if (file.size > MAX_IMPORT_BYTES) return alert(XH.t("opt_import_too_big", { mb: MAX_IMPORT_BYTES / 1048576 }));
    if (!confirm(XH.t("opt_import_confirm"))) return;
    try {
      const data = JSON.parse(await file.text());
      await store.replaceAll(data);
      // Whole texts go through the service worker, after any write an X tab sent there before this import.
      const r = await worker({ type: "xh-full-import", savedFull: data && data.savedFull });
      await load();
      if (!r || !r.ok) return alert(XH.t("opt_import_full_failed"));
      $("status").textContent = XH.t("opt_imported");
    } catch (err) {
      alert(XH.t("opt_invalid_file", { msg: err.message }));
    }
  });

  const clearBtn = $("clear") || $("reset");
  if (clearBtn) {
    clearBtn.addEventListener("click", async () => {
      if (!confirm(XH.t("opt_reset_confirm"))) return;
      // In the service worker, after whole-text writes X tabs sent there; also tells open X tabs to drop saves
      // still waiting. shortcut: if the worker does not answer, the page deletes by itself: deleting must not fail.
      const r = await worker({ type: "xh-reset" });
      if (!r || !r.ok) await store.reset();
      await load();
    });
  }

  // Empties the saved posts library only; the switch and everything else stay.
  const clearSavedBtn = $("clearSaved");
  if (clearSavedBtn) {
    clearSavedBtn.addEventListener("click", async () => {
      if (!confirm(XH.t("opt_clear_saved_confirm"))) return;
      // Whole texts too, in the service worker like Delete all data (same shortcut when it does not answer).
      const r = await worker({ type: "xh-full-clear" });
      if (!r || !r.ok) await store.clearSaved();
      renderSavedFullUsage();
    });
  }

  // Empties the hot posts only; the switch and everything else stay.
  const clearHotBtn = $("clearHot");
  if (clearHotBtn) {
    clearHotBtn.addEventListener("click", async () => {
      if (!confirm(XH.t("opt_clear_hot_confirm"))) return;
      await store.update(["hot", "settings"], (s) => {
        s.hot = {};
        s.settings.hotClearedAt = Date.now(); // open X tabs drop hot posts still waiting
      });
    });
  }

  store.onChange((all) => {
    if (all && all.notes) {
      allNotes = all.notes;
      renderNotesList();
    }
    if (all && all.keys) {
      allKeys = all.keys;
      renderKeyAccountsList();
    }
  });

  load();
})();