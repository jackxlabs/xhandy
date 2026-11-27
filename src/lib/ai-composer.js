(function () {
  const XH = (globalThis.XH = globalThis.XH || {});
  // Walking up from an editor never goes past these when looking for its composer's toolbar.
  const BOUNDARY = 'body, main, [role="main"], [role="dialog"], [data-testid="primaryColumn"]';
  const MODERN_TEXTAREA = 'textarea[aria-multiline="true"][aria-autocomplete="list"]';
  const MODERN_XDS_BTN = 'button[data-slot="xds-button"]';
  // Space between the button and X's send button, in the toolbar (content.css .xh-ai-tool) and in a row of its own.
  const TOOL_GAP = 8;

  function isVisible(el) {
    for (let p = el; p; p = p.parentElement) if (p.hidden) return false;
    if (typeof el.getClientRects === 'function' && !el.getClientRects().length) return false;
    if (typeof getComputedStyle === 'function') {
      const cs = getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    }
    return true;
  }

  function isAfter(a, b) {
    // 1 = DISCONNECTED, 4 = FOLLOWING, 16 = CONTAINED_BY (avoid Node global in non-browser tests).
    if (typeof a.compareDocumentPosition === 'function') {
      const pos = a.compareDocumentPosition(b);
      return !(pos & 1) && !!(pos & 4) && !(pos & 16);
    }
    return false;
  }

  // The send button of a modern <form><textarea> composer, or null.
  // Picks the last xds-button after the textarea (excluding aria-haspopup, nav, menus and foreign dialogs),
  // regardless of state; returns null if that button is disabled or hidden instead of falling back.
  function modernSendButton(form, textarea) {
    if (!form) return null;
    const editor = textarea || [...form.querySelectorAll(MODERN_TEXTAREA)].at(-1) || null;
    if (!editor || !form.contains(editor)) return null;
    const ownDialog = editor.closest('[role="dialog"]');
    let last = null;
    for (const b of form.querySelectorAll(MODERN_XDS_BTN)) {
      if (b.getAttribute('aria-haspopup') !== null) continue;
      if (!isAfter(editor, b)) continue;
      if (b.closest('nav') || b.closest('[role="menu"]')) continue;
      const dlg = b.closest('[role="dialog"]');
      if (dlg && dlg !== ownDialog) continue;
      last = b;
    }
    if (!last) return null;
    if (last.disabled || last.getAttribute('disabled') !== null || last.getAttribute('aria-disabled') === 'true') return null;
    return isVisible(last) ? last : null;
  }
  XH.modernSendButton = modernSendButton;
  // postOf(el) is the post an element is in, findPosts() every post on the page (XH.posts.of / XH.posts.find: they
  // work without X's data-testid="tweet" mark).
  XH.createAiComposer = function ({ selectors, state, context, checkDup, postOf, findPosts }) {
    const entries = new Map();
    let selectedContext = null, contextRoute = '', selectedAt = 0, activeEntry = null;
    let replyActionAt = 0, otherClickAt = 0;
    // Tone and output language picked in a panel stay for this page, until the defaults in settings change.
    const picked = { tone: null, language: null, defaults: '' };
    function button(label, action, cls = '') {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = cls;
      b.addEventListener('click', e => { if (e.isTrusted) { e.stopPropagation(); action(); } }); return b;
    }
    function link(label, url) { const a = document.createElement('a'); a.textContent = label; a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a; }
    function div(cls) { const d = document.createElement('div'); d.className = cls; return d; }
    // Nothing of AI shows on X until the user turns AI on in settings (Jack 2026-11-27: off by default means invisible).
    function showControls(s) { return !!s && s.aiEnabled === true; }
    function showButton(s) { return showControls(s) && s.aiButton !== false; }
    function hasPendingReplyIntent() {
      return replyActionAt > 0 && replyActionAt >= otherClickAt && Date.now() - replyActionAt < 5000;
    }
    function hasInReplyTo() {
      if (typeof URLSearchParams === 'function' && typeof location.search === 'string') {
        return new URLSearchParams(location.search).has('in_reply_to');
      }
      try { return new URL(location.href).searchParams.has('in_reply_to'); } catch { return false; }
    }
    function inOwnUi(target) {
      const node = target?.nodeType === 3 ? target.parentElement : target;
      if (!node || typeof node.closest !== 'function') return false;
      for (const entry of entries.values()) {
        if (entry.chip.contains(node) || entry.row.contains(node) || entry.panel.contains(node)) return true;
      }
      return !!node.closest('.xh-hud, .xh-panel, .xh-note, .xh-toast, .xh-about, .xh-badge');
    }
    // Drafts need a post to reply to, so only reply dialogs and a status page's inline reply box get them.
    function isReplyComposer(entry) {
      if (entry.box.closest(selectors.dialog)) return !!(entry.replyIntent || hasInReplyTo());
      // Not in_reply_to here: while a reply dialog is open the address has it and the home composer is still behind it.
      return /\/status\/\d+/.test(location.pathname);
    }
    function select(values, chosen, label, translate) {
      const el = document.createElement('select'); el.setAttribute('aria-label', label);
      for (const value of values) { const o = document.createElement('option'); o.value = value; o.textContent = translate(value); el.append(o); }
      el.value = chosen; return el;
    }
    function parentFor(box) {
      const dialog = box.closest(selectors.dialog);
      const articles = dialog ? findPosts().filter(p => dialog.contains(p)) : [];
      if (articles.length === 1) return context(articles[0]);
      if (articles.length > 1) return null;
      const entry = entries.get(box);
      if (entry?.replyContext && entry.contextRoute === location.href) return entry.replyContext;
      const match = location.pathname.match(/\/status\/(\d+)/);
      if (match) {
        const matches = findPosts().map(context).filter(c => c?.id === match[1]);
        if (matches.length === 1) return matches[0];
      }
      return null;
    }
    function cancel(entry) {
      entry.generation++; entry.pasteWait = false;
      if (entry.busy) Promise.resolve(chrome.runtime.sendMessage({ type: 'xh-ai-cancel' })).catch(() => {});
    }
    function close(entry) {
      cancel(entry);
      if (entry.panel.matches(':popover-open')) entry.panel.hidePopover();
    }
    function isTextarea(box) { return box?.tagName === 'TEXTAREA'; }
    function readText(box) { return isTextarea(box) ? box.value : box.innerText; }
    function outerOf(box) {
      let outer = box;
      for (let p = box.parentElement; p; p = p.parentElement) if (p.matches?.(selectors.textarea)) outer = p;
      return outer;
    }
    // X's composer is a Draft.js editor: its text sits in leaf spans marked data-text="true", an empty line is a
    // <br data-text="true">, and the content div holds data-contents="true".
    const LEAF = '[data-text="true"]';
    function isDraft(box) { return !!box.querySelector('[data-contents="true"]'); }
    function leafOf(node) { const el = node?.nodeType === 1 ? node : node?.parentElement; return el?.closest?.(LEAF) || null; }
    // Where a picked draft goes: the whole text for a rewrite, else the caret the user left, else the end. In a Draft
    // editor the range is put inside a text leaf where it can be, the only place Draft follows a native edit.
    function target(box, action, saved) {
      const range = document.createRange();
      if (action === 'reply' && saved && box.contains(saved.commonAncestorContainer)) return saved;
      const leaves = isDraft(box) ? [...box.querySelectorAll(LEAF)] : [];
      const last = leaves[leaves.length - 1];
      if (action !== 'reply' && leaves.length === 1 && last.tagName === 'SPAN') range.selectNodeContents(last);
      else if (action === 'reply' && last?.tagName === 'SPAN' && last.closest('[data-block="true"]') === [...box.querySelectorAll('[data-block="true"]')].pop()) {
        range.selectNodeContents(last); range.collapse(false);
      } else { range.selectNodeContents(box); if (action === 'reply') range.collapse(false); }
      return range;
    }
    // Draft.js follows a native edit only inside one existing text leaf and on one line. Typing into an empty line
    // replaces its <br>, an edit across lines removes nodes React still owns, and inserted line breaks split the line
    // under Draft: X's state then stays empty or stale while the box shows the text (placeholder still drawn, Reply
    // disabled), and React can throw.
    function nativeSafe(box, range, text) {
      if (!isDraft(box)) return true;
      if (/[\r\n]/.test(text)) return false;
      const leaf = leafOf(range.startContainer);
      return !!leaf && leaf.tagName === 'SPAN' && leaf === leafOf(range.endContainer);
    }
    function mac() { return /Mac|iPhone|iPad/.test(navigator.userAgentData?.platform || navigator.platform || ''); }
    function pasteKeys() { return mac() ? '⌘V' : 'Ctrl+V'; }
    function copyKeys() { return mac() ? '⌘C' : 'Ctrl+C'; }
    // The copy that predates the Clipboard API, for when that is missing or refused on the page: a hidden field of our
    // own in the panel, selected and copied during the user's click. It needs no permission and never touches X's editor.
    function legacyCopy(panel, text) {
      const field = document.createElement('textarea');
      field.className = 'xh-ai-copy'; field.value = text; field.readOnly = true; field.tabIndex = -1; field.setAttribute('aria-hidden', 'true');
      field.addEventListener('copy', e => e.stopPropagation()); // the copy event is ours, not X's
      panel.append(field);
      try {
        field.focus({ preventScroll: true }); field.select();
        // Only ever copy our field: if it is not in the page or did not take focus, the selection is still the editor's text.
        if (!field.isConnected || document.activeElement !== field || field.selectionEnd - field.selectionStart !== text.length) return false;
        return document.execCommand('copy');
      } catch { return false; } finally { field.remove(); }
    }
    function mountHost(box) { const outer = outerOf(box); return outer.parentElement || box.parentElement; }
    function sideBySide(el) {
      const cs = getComputedStyle(el);
      if (/flex/.test(cs.display)) return !cs.flexDirection.startsWith('column');
      if (/grid/.test(cs.display)) return cs.gridTemplateColumns.trim().split(/\s+/).length > 1;
      return false;
    }
    // The element in X's composer toolbar row (the photo, GIF, emoji icons) to put the button after, or null. Found from
    // X's media file input, not only from X's data-testid marks; the row is X's toolBar, else the box holding both the
    // file input and the send button. Never a row that holds the editor.
    function toolbarSlot(box) {
      for (let c = box.parentElement; c; c = c.parentElement) {
        if ([...c.querySelectorAll(selectors.editor)].some(e => e !== box)) return null; // reached another composer
        const file = [...c.querySelectorAll('input[type="file"]')].find(i => !box.contains(i));
        if (file) {
          let row = c.querySelector('[data-testid="toolBar"]');
          if (!row || row.contains(box) || !row.contains(file)) {
            row = null;
            const send = isTextarea(box)
              ? XH.modernSendButton(box.closest('form'), box)
              : selectors.send && [...c.querySelectorAll(selectors.send)].find(b => !box.contains(b));
            if (send) for (let p = file.parentElement; p && !p.contains(box); p = p.parentElement) if (p.contains(send)) { row = p; break; }
          }
          if (!row || !row.getClientRects().length) return null;
          let group = file;
          while (group.parentElement !== row) group = group.parentElement;
          return group;
        }
        if (c.matches(BOUNDARY)) return null;
      }
      return null;
    }
    // X's send button of this composer, when it is on screen.
    function sendNear(box) {
      if (isTextarea(box)) return XH.modernSendButton(box.closest('form'), box);
      if (!selectors.send) return null;
      for (let c = box.parentElement; c && c !== document.body; c = c.parentElement) {
        if ([...c.querySelectorAll(selectors.editor)].some(e => e !== box)) return null;
        const send = [...c.querySelectorAll(selectors.send)].find(b => !box.contains(b) && b.getClientRects().length);
        if (send) return send;
        if (c.matches(BOUNDARY)) return null;
      }
      return null;
    }
    // The element to put a row of our own after, so it sits below the editor and never beside it or the avatar.
    function lineBelow(box) {
      let a = outerOf(box);
      if (!isTextarea(box)) {
        // Draft.js composers: unchanged from 0.9.0.
        for (let p = a.parentElement; p && p !== document.body; a = p, p = p.parentElement) {
          if (!sideBySide(p) || p.matches(selectors.dialog)) return a;
        }
        return a;
      }
      // Modern <textarea> editors may sit inside a plain wrapper div inside the avatar+editor flex row; climb to
      // the outermost side-by-side row in this composer, stopping at its form or page boundary.
      for (let p = a.parentElement; p && p !== document.body && !p.matches(BOUNDARY) && !p.matches(selectors.dialog); p = p.parentElement) {
        if ([...p.querySelectorAll(selectors.editor)].some(e => e !== box)) break;
        if (sideBySide(p)) a = p;
        if (p.tagName === 'FORM') break;
      }
      return a;
    }
    function place(entry, on) {
      const { chip, row, box } = entry;
      if (!on) { chip.remove(); row.remove(); return; }
      const slot = toolbarSlot(box);
      if (slot) {
        row.remove();
        if (chip.parentElement !== slot.parentElement || chip.previousElementSibling !== slot) slot.after(chip);
        chip.classList.add('xh-ai-tool');
        return;
      }
      chip.classList.remove('xh-ai-tool');
      const below = lineBelow(box);
      if (row.parentElement !== below.parentElement || row.previousElementSibling !== below) below.after(row);
      if (chip.parentElement !== row) row.append(chip);
      // The row puts the button at its end (right in LTR). Where X's send button is on screen, the button ends just before
      // it, where the toolbar slot next to it will be: opening the box then moves the button only down.
      const send = sendNear(box), s = send?.getBoundingClientRect(), a = row.getBoundingClientRect();
      const rtl = getComputedStyle(row).direction === 'rtl';
      const room = Math.max(0, a.width - chip.getBoundingClientRect().width);
      const pad = Math.round(s ? Math.min(room, Math.max(0, rtl ? s.right + TOOL_GAP - a.left : a.right - s.left + TOOL_GAP)) : 0) + 'px';
      if (row.style.paddingInlineEnd !== pad) row.style.paddingInlineEnd = pad;
    }
    function mount(box) {
      const chip = button('', () => entry.open(), 'xh-ai-draft');
      chip.setAttribute('aria-keyshortcuts', 'Alt+G'); chip.setAttribute('aria-expanded', 'false');
      const row = div('xh-ai-row');
      const panel = div('xh-ai-panel'); panel.popover = 'auto';
      const head = div('xh-ai-head'), selects = div('xh-ai-selects'), rewrites = div('xh-ai-rewrites'), foot = div('xh-ai-foot');
      rewrites.setAttribute('role', 'group');
      const status = document.createElement('p'); status.setAttribute('role', 'status');
      const results = div('xh-ai-results');
      const remaining = document.createElement('p'); remaining.className = 'xh-ai-remaining';
      const inDialog = !!box.closest(selectors.dialog);
      const entry = { box, chip, row, panel, selects, rewrites, status, results, remaining, last: 'reply', generation: 0, picks: 0, range: null, sel: null, busy: false, signature: '',
        replyIntent: inDialog && hasPendingReplyIntent(),
        replyContext: inDialog && contextRoute === location.href && Date.now() - selectedAt < 5000 ? selectedContext : null, contextRoute };
      if (entry.replyContext) selectedContext = null;
      const capture = () => {
        if (isTextarea(box)) {
          if (document.activeElement === box && typeof box.selectionStart === 'number') {
            entry.sel = { start: box.selectionStart, end: box.selectionEnd };
          }
          return;
        }
        const selection = window.getSelection();
        if (selection.rangeCount && box.contains(selection.anchorNode) && box.contains(selection.focusNode)) entry.range = selection.getRangeAt(0).cloneRange();
      };
      chip.addEventListener('pointerdown', capture);
      box.addEventListener('keyup', capture); box.addEventListener('pointerup', capture);
      // Rewrites, tone, language and regenerate only make sense once AI is set up; rewrites only with text in the box.
      entry.sync = () => {
        const on = !!state()?.settings?.aiEnabled;
        selects.hidden = !on; entry.regenerate.hidden = !on;
        rewrites.hidden = !on || !readText(box).trim();
      };
      const onInput = () => {
        if (isTextarea(box) && typeof box.selectionStart === 'number') {
          entry.sel = { start: box.selectionStart, end: box.selectionEnd };
        }
        entry.sync();
      };
      box.addEventListener('input', onInput);
      // After a draft was copied for the user to paste: their paste closes the panel once the editor has taken it.
      const pasted = e => {
        if (!e.isTrusted || !entry.pasteWait) return;
        entry.pasteWait = false;
        setTimeout(() => { close(entry); entry.sync(); checkDup(readText(box)); }, 0);
      };
      box.addEventListener('paste', pasted);
      entry.cleanup = () => { box.removeEventListener('input', onInput); box.removeEventListener('paste', pasted); box.removeEventListener('keyup', capture); box.removeEventListener('pointerup', capture); close(entry); chip.remove(); row.remove(); panel.remove(); };
      entry.closeButton = button('', () => { close(entry); box.focus(); }, 'xh-ai-close');
      entry.regenerate = button('', () => entry.run(entry.last), 'xh-ai-regenerate');
      foot.append(entry.regenerate, remaining);
      head.append(selects, entry.closeButton);
      panel.append(head, rewrites, status, results, foot);
      // Nothing of ours stays in X's composer but the button: the panel is put in only while it is open.
      panel.addEventListener('toggle', () => {
        const open = panel.matches(':popover-open');
        chip.setAttribute('aria-expanded', String(open));
        if (!open) { cancel(entry); panel.remove(); }
      });
      function show() {
        // Keep the popover inside X's dialog subtree when present, but outside SEL.textarea containers.
        if (!panel.isConnected) mountHost(box).append(panel);
        if (!panel.matches(':popover-open')) panel.showPopover();
        chip.setAttribute('aria-expanded', 'true');
      }
      async function run(action) {
        if (entry.busy) {
          show();
          status.textContent = XH.t('ai_error_busy');
          return;
        }
        capture(); activeEntry = entry; entry.last = action; entry.pasteWait = false; entry.regenerate.textContent = XH.t('ai_regenerate');
        const initial = readText(box), route = location.href, parent = parentFor(box);
        results.replaceChildren(); remaining.textContent = "";
        show(); entry.sync();
        if (!state().settings.aiEnabled) {
          status.textContent = XH.t(XH.ai.CLOUD_ENABLED ? 'ai_setup' : 'ai_setup_key');
          if (XH.ai.CLOUD_ENABLED) results.append(button(XH.t('ai_cloud_login'), () => chrome.runtime.sendMessage({ type: 'xh-account-options' })));
          results.append(button(XH.t('ai_own_key'), () => chrome.runtime.sendMessage({ type: 'xh-ai-options' })));
          results.querySelector('button')?.focus(); return;
        }
        status.textContent = XH.t('ai_loading');
        if (action === 'reply' && !parent?.parent) { status.textContent = XH.t('ai_no_parent'); return; }
        if (action !== 'reply' && !initial.trim()) { status.textContent = XH.t('ai_no_text'); return; }
        let language = entry.language.value === 'custom' ? (state().settings.aiCustomLanguage || '').trim() : entry.language.value;
        // "Same as the post" is resolved here and named in the request, so the user's style examples can't pull the reply
        // into their language.
        if (action === 'reply' && language === 'same') language = XH.ai.postLanguage(parent?.lang, parent?.parent) || 'same';
        if (!language) {
          status.textContent = XH.t('ai_error_input');
          results.append(button(XH.t('ai_settings'), () => chrome.runtime.sendMessage({ type: 'xh-ai-options' })));
          return;
        }
        if (action === 'translate' && language === 'same') { status.textContent = XH.t('ai_target'); return; }
        const generation = ++entry.generation;
        entry.busy = true;
        try {
          const response = await chrome.runtime.sendMessage({ type: 'xh-ai-generate', input: {
            action, text: XH.ai.clip(initial, 10000, true), parent: XH.ai.clip(parent?.parent || '', 10000, true), name: XH.ai.clip(parent?.name || '', 200, true), handle: parent?.handle || '',
            language, tone: entry.tone.value,
          } });
          if (generation !== entry.generation || !box.isConnected || !state().settings.aiEnabled) return;
          if (response?.error || !response?.candidates) {
            const code = response?.error || 'network';
            status.textContent = XH.t('ai_error_' + code) + (response?.status ? ` (HTTP ${response.status})` : '');
            if (XH.ai.CLOUD_ENABLED && ['key', 'config'].includes(code)) results.append(button(XH.t('ai_cloud_login'), () => chrome.runtime.sendMessage({ type: 'xh-account-options' })));
            if (code === 'quota') {
              const reset = response.resetsAt || response.usage?.resetsAt;
              if (reset && Number.isFinite(Date.parse(reset))) status.textContent += ' ' + XH.t('ai_reset', { date: new Date(reset).toLocaleDateString(XH.lang === 'zh' ? 'zh-CN' : 'en-US') });
              if (XH.ai.CLOUD_ENABLED) results.append(link(XH.t('account_upgrade'), XH.ai.cloudUrl('pricing', XH.lang)));
            }
            if (XH.ai.CLOUD_ENABLED && code === 'login') results.append(button(XH.t('ai_cloud_login'), () => chrome.runtime.sendMessage({ type: 'xh-account-options' })));
            if (['disabled', 'key', 'config', 'permission', 'cloud_unavailable'].includes(code)) results.append(button(XH.t('ai_settings'), () => chrome.runtime.sendMessage({ type: 'xh-ai-options' })));
            return;
          }
          status.textContent = XH.t('ai_choose');
          if (response.usage) remaining.textContent = XH.t('ai_remaining', { n: Math.max(0, response.usage.limit - response.usage.used) });
          // What became of a pick is said right under the picked draft, where the user clicked, and that draft is marked.
          // If X re-rendered its composer around the panel during the pick, the panel is put back: the result is never lost.
          const tell = (candidate, message, field) => {
            show();
            results.querySelector('.xh-ai-note')?.remove();
            for (const c of results.querySelectorAll('.xh-ai-candidate')) if (c === candidate) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
            const note = div('xh-ai-note'), line = document.createElement('p');
            note.setAttribute('role', 'alert'); line.textContent = message; note.append(line);
            if (field) note.append(field);
            candidate.after(note);
          };
          // Neither copy worked: the draft is shown selected in a read-only field for the user's own Ctrl+C.
          const byHand = (candidate, text, error) => {
            const field = document.createElement('textarea');
            field.readOnly = true; field.value = text; field.rows = Math.min(6, text.split('\n').length + 1);
            field.setAttribute('aria-label', XH.t('ai_picked_text'));
            const keys = { copy: copyKeys(), paste: pasteKeys() };
            tell(candidate, error ? XH.t('ai_pick_error', { ...keys, error }) : XH.t('ai_copy_manual', keys), field);
            entry.pasteWait = true;
            field.focus(); field.select();
          };
          const pick = (candidate, text) => {
            // Still this pick of these drafts (another pick, a new request or a closed composer ends it).
            const n = ++entry.picks, live = () => n === entry.picks && candidate.parentElement === results && box.isConnected;
            let range = null;
            const fail = error => { if (live()) byHand(candidate, text, error?.name || String(error)); };
            const copyFallback = restoreSelection => {
              // Draft.js cannot follow this native edit (see nativeSafe), or execCommand returned false on a
              // textarea, so the user pastes. The text to replace stays selected and the caret stays in the editor.
              const copied = () => { if (live()) { entry.pasteWait = true; tell(candidate, XH.t('ai_copied', { keys: pasteKeys() })); } };
              const legacy = () => {
                if (!live()) return;
                show(); // the field goes in the panel, which must be in the page
                const ok = legacyCopy(panel, text);
                box.focus({ preventScroll: true });
                restoreSelection();
                if (ok) copied(); else byHand(candidate, text);
              };
              // Called right in the user's click (nothing awaited before it), while the page has focus and the click's
              // activation. The Clipboard API can be missing, or refused by the page or the browser: then the legacy copy.
              let writing = null;
              try { writing = navigator.clipboard?.writeText?.(text) || null; } catch { writing = null; }
              if (!writing) { legacy(); return; }
              writing.then(copied, legacy).catch(fail);
            };
            try {
              if (!box.isConnected || readText(box) !== initial || location.href !== route || JSON.stringify(parentFor(box)) !== JSON.stringify(parent) || !state().settings.aiEnabled) {
                status.textContent = XH.t('ai_stale'); results.replaceChildren(); return;
              }
              if (isTextarea(box)) {
                const len = box.value.length;
                const start = action !== 'reply' ? 0 : (entry.sel ? Math.min(entry.sel.start, len) : len);
                const end = action !== 'reply' ? len : (entry.sel ? Math.min(entry.sel.end, len) : len);
                box.focus();
                box.setSelectionRange(start, end);
                // Native edit: inserts at the selection, lets React/X see a real input event, and preserves undo.
                if (document.execCommand('insertText', false, text)) {
                  entry.sel = { start: box.selectionStart, end: box.selectionEnd };
                  checkDup(box.value); close(entry); return;
                }
                box.setSelectionRange(start, end);
                copyFallback(() => box.setSelectionRange(start, end));
                return;
              }
              box.focus();
              const selection = window.getSelection();
              range = target(box, action, entry.range);
              selection.removeAllRanges(); selection.addRange(range);
              // X's editor must observe a native edit; never assign its DOM or fake an input or paste event.
              if (nativeSafe(box, range, text)) {
                if (!document.execCommand('insertText', false, text)) { byHand(candidate, text); return; }
                checkDup(box.innerText); close(entry); return;
              }
              copyFallback(() => {
                const back = window.getSelection();
                back.removeAllRanges(); back.addRange(box.contains(range.commonAncestorContainer) ? range : target(box, action, null));
              });
            } catch (error) { fail(error); }
          };
          for (const text of response.candidates) {
            const candidate = button(`${text}\n${XH.t('ai_count', { n: XH.ai.count(text) })}`, () => pick(candidate, text), 'xh-ai-candidate');
            results.append(candidate);
          }
          results.querySelector('button')?.focus();
        } catch { status.textContent = XH.t('ai_error_network'); }
        finally { entry.busy = false; }
      }
      entry.run = run;
      // The button drafts a reply into an empty box; with text in the box it only opens the panel, so picking a rewrite
      // costs no draft request.
      entry.open = () => {
        if (entry.busy || !readText(box).trim() || !state().settings.aiEnabled) return run('reply');
        capture(); activeEntry = entry; entry.last = 'reply';
        results.replaceChildren(); remaining.textContent = ''; status.textContent = XH.t('ai_pick');
        entry.regenerate.textContent = XH.t('ai_draft_reply');
        show(); entry.sync(); rewrites.querySelector('button')?.focus();
      };
      entries.set(box, entry); return entry;
    }
    function render(entry, s) {
      close(entry);
      entry.chip.textContent = XH.t('ai_draft');
      entry.chip.title = XH.t('ai_draft_title'); entry.chip.setAttribute('aria-label', XH.t('ai_draft_title'));
      entry.panel.setAttribute('aria-label', XH.t('ai_candidates'));
      entry.closeButton.textContent = XH.t('ai_close'); entry.regenerate.textContent = XH.t('ai_regenerate');
      const langs = s.aiCustomLanguage?.trim() ? XH.ai.LANGUAGES : XH.ai.LANGUAGES.filter(v => v !== 'custom');
      const language = [picked.language, s.aiLanguage].find(v => langs.includes(v)) || 'same';
      entry.tone = select(XH.ai.TONES, XH.ai.TONES.includes(picked.tone) ? picked.tone : s.aiTone, XH.t('ai_tone'), v => XH.t('ai_tone_' + v));
      entry.language = select(langs, language, XH.t('ai_language'), XH.ai.languageLabel);
      // A pick applies to every composer on this page.
      for (const [key, el] of [['tone', entry.tone], ['language', entry.language]]) el.addEventListener('change', () => {
        picked[key] = el.value;
        for (const other of entries.values()) if (other[key] !== el && [...other[key].children].some(o => o.value === el.value)) other[key].value = el.value;
      });
      entry.selects.replaceChildren(entry.tone, entry.language);
      entry.rewrites.setAttribute('aria-label', XH.t('ai_rewrite'));
      entry.rewrites.replaceChildren(...XH.ai.ACTIONS.slice(1).map(action => {
        const b = button(XH.t('ai_action_' + action), () => entry.run(action), 'xh-ai-rewrite'); b.dataset.action = action; return b;
      }));
      entry.sync();
    }
    function refresh() {
      const s = state()?.settings;
      for (const [box, entry] of entries) if (!box.isConnected || !showControls(s)) { entry.cleanup(); entries.delete(box); }
      if (!showControls(s)) return;
      const defaults = JSON.stringify([s.aiTone, s.aiLanguage]);
      if (picked.defaults !== defaults) { picked.defaults = defaults; picked.tone = picked.language = null; }
      for (const box of document.querySelectorAll(selectors.editor)) {
        const entry = entries.get(box) || mount(box);
        if (box.closest(selectors.dialog) && box.getClientRects().length) {
          if (!entry.replyIntent && hasPendingReplyIntent()) entry.replyIntent = true;
          if (!entry.replyContext && selectedContext && contextRoute === location.href && Date.now() - selectedAt < 5000) {
            entry.replyContext = selectedContext; entry.contextRoute = contextRoute; selectedContext = null;
          }
        }
        const signature = JSON.stringify([XH.lang, s.aiLanguage, s.aiTone, s.aiCustomLanguage, s.aiEnabled, s.aiConfigured]);
        if (entry.signature !== signature) { entry.signature = signature; render(entry, s); }
        const reply = isReplyComposer(entry);
        place(entry, showButton(s) && reply);
        if (!reply && entry.panel.matches(':popover-open')) close(entry);
      }
    }
    function recordReplyAction(el) {
      selectedContext = context(postOf(el)); contextRoute = location.href; selectedAt = replyActionAt = Date.now();
      let updated = false;
      for (const entry of entries.values()) if (entry.box.isConnected && entry.box.closest(selectors.dialog) && entry.box.getClientRects().length) {
        entry.replyIntent = true;
        entry.replyContext = selectedContext; entry.contextRoute = contextRoute; selectedContext = null; updated = true;
      }
      if (updated) refresh();
    }
    document.addEventListener('click', e => {
      if (!e.isTrusted) return;
      const reply = selectors.reply ? e.target?.closest?.(selectors.reply) : null;
      if (reply) {
        recordReplyAction(reply);
      } else if (!inOwnUi(e.target) && !e.target?.closest?.(selectors.dialog)) {
        // A click inside the dialog (its parent post preview, before the editor mounts) keeps the reply intent.
        otherClickAt = Date.now();
        replyActionAt = 0;
      }
    }, true);
    document.addEventListener('keydown', e => {
      if (!e.isTrusted) return;
      if (e.key === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea, [contenteditable="true"], [role="textbox"]')) {
        recordReplyAction(e.target);
      }
      // n is X's new-post shortcut: a composer it opens is not a reply.
      if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea, [contenteditable="true"], [role="textbox"]')) replyActionAt = 0;
      if (e.key === 'Escape' && activeEntry?.panel.matches(':popover-open')) { e.stopImmediatePropagation(); close(activeEntry); activeEntry.box.focus(); }
      if (!e.altKey || e.code !== 'KeyG' || !showControls(state()?.settings)) return;
      refresh();
      const all = [...entries.values()];
      const focused = all.find(entry => [entry.box, entry.chip, entry.panel].some(el => el.contains(document.activeElement)));
      if (focused) {
        if (!isReplyComposer(focused)) return;
        e.preventDefault(); e.stopPropagation(); focused.run('reply');
        return;
      }
      const visible = all.filter(entry => isReplyComposer(entry) && entry.box.getClientRects().length);
      if (visible.length === 1) { e.preventDefault(); e.stopPropagation(); visible[0].run('reply'); }
    }, true);
    return { refresh };
  };
})();
