(async function () {
  const XH = globalThis.XH;
  const { store } = XH;
  const s = (await store.get()) || {};
  const account = XH.ai && XH.ai.CLOUD_ENABLED
    ? ((await chrome.storage.local.get("xh:account")) || {})["xh:account"]
    : null;
  if (s.settings) {
    XH.setLang(XH.resolveLang(s.settings.lang, navigator.language));
  }
  document.documentElement.lang = XH.lang === "zh" ? "zh-CN" : "en";
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = XH.t(el.getAttribute("data-i18n"));
  });

  // Header settings button
  const optsBtn = document.getElementById("opts");
  if (optsBtn) {
    optsBtn.replaceChildren(XH.icon("gear", 16));
    optsBtn.title = XH.t("pop_opts");
    optsBtn.setAttribute("aria-label", XH.t("pop_opts"));
    optsBtn.addEventListener("click", (e) => {
      e.preventDefault();
      chrome.runtime.openOptionsPage();
    });
  }

  // Where to send questions: the author's X account, a plain link the user opens (nothing is sent).
  const CONTACT_URL = "https://x.com/JackHuang47";
  function contactLink() {
    const a = document.createElement("a");
    a.href = CONTACT_URL;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "@JackHuang47";
    return a;
  }
  // A string with {link} in it, as text around the contact link.
  function withContact(el, key) {
    const [before, after] = XH.t(key, { link: "\u0000" }).split("\u0000");
    el.replaceChildren(before || "", contactLink(), after || "");
  }
  const contact = document.getElementById("contact");
  if (contact) withContact(contact, "pop_contact");

  // Footer lock icon and privacy line (with local-only sign-in or account link when cloud is enabled).
  const lockIcon = document.getElementById("lock-icon");
  if (lockIcon) {
    lockIcon.replaceChildren(XH.icon("lock", 13));
  }
  const popData = document.getElementById("pop-data");
  if (popData) {
    if (XH.ai && XH.ai.CLOUD_ENABLED) {
      const signedIn = Boolean(XH.ai.accountSession && XH.ai.accountSession(account));
      const prefix = signedIn ? "pop_data_in_" : "pop_data_out_";
      const targetUrl = chrome.runtime.getURL(signedIn ? "src/options/options.html#account" : "src/options/options.html#ai");
      const link = document.createElement("a");
      link.href = targetUrl;
      link.textContent = XH.t(prefix + "link");
      link.addEventListener("click", (e) => {
        if (chrome.tabs && typeof chrome.tabs.create === "function") {
          e.preventDefault();
          chrome.tabs.create({ url: targetUrl });
        }
      });
      popData.replaceChildren(
        document.createTextNode(XH.t(prefix + "before")),
        link,
        document.createTextNode(XH.t(prefix + "after"))
      );
    } else {
      popData.replaceChildren(document.createTextNode(XH.t("pop_data")));
    }
  }

  // Chevrons on entry rows
  const reviewChevron = document.getElementById("review-chevron");
  if (reviewChevron) {
    reviewChevron.replaceChildren(XH.icon("chevron", 14));
  }
  const keysChevron = document.getElementById("keys-chevron");
  if (keysChevron) {
    keysChevron.replaceChildren(XH.icon("chevron", 14));
  }
  const savedChevron = document.getElementById("saved-chevron");
  if (savedChevron) {
    savedChevron.replaceChildren(XH.icon("chevron", 14));
  }
  const hotChevron = document.getElementById("hot-chevron");
  if (hotChevron) {
    hotChevron.replaceChildren(XH.icon("chevron", 14));
  }
  const nfbChevron = document.getElementById("nfb-chevron");
  if (nfbChevron) {
    nfbChevron.replaceChildren(XH.icon("chevron", 14));
  }

  // 1. Today card
  const todayKey = store.dayKey();
  const todayDateEl = document.getElementById("today-date");
  if (todayDateEl) {
    todayDateEl.textContent = new Date().toLocaleDateString(XH.lang === "zh" ? "zh-CN" : "en", { month: "short", day: "numeric", weekday: "short" });
  }

  const todayData = {
    likes: 0,
    replies: 0,
    posts: 0,
    follows: 0,
    seconds: 0,
    ...((s.days && s.days[todayKey]) || {}),
  };

  const likesEl = document.getElementById("today-likes");
  if (likesEl) likesEl.textContent = String(todayData.likes || 0);

  const repliesEl = document.getElementById("today-replies");
  if (repliesEl) repliesEl.textContent = String(todayData.replies || 0);

  const postsEl = document.getElementById("today-posts");
  if (postsEl) postsEl.textContent = String(todayData.posts || 0);

  const followsEl = document.getElementById("today-follows");
  if (followsEl) followsEl.textContent = String(todayData.follows || 0);

  const timeEl = document.getElementById("today-time");
  if (timeEl) {
    if (s.settings && s.settings.countTime === false) {
      timeEl.textContent = "–";
    } else {
      const sec = todayData.seconds || 0;
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      timeEl.textContent = `${h}:${String(m).padStart(2, "0")}`;
    }
  }

  const paceEl = document.getElementById("today-pace");
  if (paceEl) {
    const pace = s.settings && s.settings.countTime === false ? null : store.replyPace(todayData.seconds, todayData.replies);
    if (pace !== null) {
      paceEl.textContent = XH.t("pop_pace", { n: pace });
      paceEl.hidden = false;
    } else {
      paceEl.textContent = "";
      paceEl.hidden = true;
    }
  }

  // 2. Seven-day replies chart
  const chartBars = document.getElementById("chart-bars");
  const chartLabels = document.getElementById("chart-labels");
  const chartTotalEl = document.getElementById("chart-total");
  const chartAvgEl = document.getElementById("chart-avg");

  const days = [];
  let totalReplies = 0;
  let maxReplies = 0;

  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = store.dayKey(d);
    const count = (s.days && s.days[key] && s.days[key].replies) || 0;
    totalReplies += count;
    if (count > maxReplies) maxReplies = count;
    days.push({
      date: d,
      key,
      count,
      isToday: i === 0,
    });
  }

  if (chartTotalEl) chartTotalEl.textContent = String(totalReplies);
  if (chartAvgEl) {
    const avg = totalReplies / 7;
    chartAvgEl.textContent = avg === 0 ? "0" : avg % 1 === 0 ? String(avg) : avg.toFixed(1);
  }

  const maxVal = Math.max(maxReplies, 1);

  if (chartBars && chartLabels) {
    chartBars.replaceChildren();
    chartLabels.replaceChildren();

    const dayNamesEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const dayNamesZh = ["日", "一", "二", "三", "四", "五", "六"];
    const dayNames = XH.lang === "zh" ? dayNamesZh : dayNamesEn;

    for (const day of days) {
      const col = document.createElement("div");
      col.className = "chart-col" + (day.isToday ? " is-today" : "");
      col.title = `${day.key}: ${day.count} ${XH.t("hud_replies")}`;

      const barWrap = document.createElement("div");
      barWrap.className = "chart-bar-wrap";

      const bar = document.createElement("div");
      bar.className = "chart-bar" + (day.count > 0 ? " has-replies" : "");
      const pct = Math.max(day.count > 0 ? 8 : 4, Math.round((day.count / maxVal) * 100));
      bar.style.height = pct + "%";

      barWrap.appendChild(bar);
      col.appendChild(barWrap);
      chartBars.appendChild(col);

      const label = document.createElement("div");
      label.className = "chart-day-label" + (day.isToday ? " is-today" : "");
      label.textContent = dayNames[day.date.getDay()];
      chartLabels.appendChild(label);
    }
  }

  // 3. Entry rows
  const meHandle = (s.relMeta && s.relMeta.me && s.relMeta.me.handle) || null;
  const nfbRows = store.notFollowingBack(s.rel, meHandle);
  const nfbCount = nfbRows.length;

  const quietDays = (s.settings && s.settings.quietDays) || 14;
  const keyRows = store.quietKeys(s.keys, s.people, quietDays, Date.now());
  const quietCount = keyRows.filter((item) => item.isQuiet).length;

  const keysCountEl = document.getElementById("keys-count");
  if (keysCountEl) {
    keysCountEl.textContent = XH.t("key_quiet_count", { n: quietCount });
    if (quietCount > 0) keysCountEl.classList.add("has-count");
  }

  const nfbCountEl = document.getElementById("nfb-count");
  if (nfbCountEl) {
    nfbCountEl.textContent = String(nfbCount);
    if (nfbCount > 0) nfbCountEl.classList.add("has-count");
  }

  // Hide entries when their feature is off
  if (s.settings && s.settings.keyAccounts === false) {
    const keysEntry = document.getElementById("keys");
    if (keysEntry) keysEntry.hidden = true;
  }
  if (s.settings && s.settings.review === false) {
    const reviewEntry = document.getElementById("review");
    if (reviewEntry) reviewEntry.hidden = true;
  }

  const savedEntry = document.getElementById("saved");
  if (savedEntry) {
    if (s.settings && s.settings.savedPosts === false) savedEntry.hidden = true;
    const savedCountEl = document.getElementById("saved-count");
    if (savedCountEl) savedCountEl.textContent = String(Object.keys(s.saved || {}).length);
  }

  const hotEntry = document.getElementById("hot");
  if (hotEntry) {
    if (s.settings && s.settings.hotPosts === false) hotEntry.hidden = true;
    const hotCountEl = document.getElementById("hot-count");
    if (hotCountEl) hotCountEl.textContent = String(Object.keys(s.hot || {}).length);
  }

  // Click handlers: each row opens its panel in the active X tab.
  for (const mode of ["review", "keys", "saved", "hot", "nfb"]) {
    const row = document.getElementById(mode);
    if (!row) continue;
    row.addEventListener("click", async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab || !tab.id) throw new Error("No active tab");
        await chrome.tabs.sendMessage(tab.id, { type: "xh-panel", mode });
        window.close();
      } catch (_) {
        const msg = document.getElementById("nfb-msg");
        if (msg) {
          msg.textContent = XH.t("pop_open_x");
          msg.hidden = false;
        }
      }
    });
  }

  // Store rating line: after a few days of use, until the user opens the link or closes the line. Opening the
  // link is a plain new tab the user asked for; nothing is sent.
  const rate = document.getElementById("rate");
  if (rate && store.shouldAskRating(s.settings, s.days)) {
    const done = () => store.update(["settings"], (st) => { st.settings.rateAskDone = true; });
    const close = document.getElementById("rate-close");
    close.title = XH.t("pop_rate_close");
    close.setAttribute("aria-label", XH.t("pop_rate_close"));
    close.addEventListener("click", async () => {
      rate.hidden = true;
      await done();
    });
    document.getElementById("rate-link").addEventListener("click", () => {
      rate.hidden = true;
      done();
    });
    rate.hidden = false;
  }

  // 4. Can Xhandy still find posts on the X tab? Asked of that tab's content script; nothing leaves the browser.
  // When it can't, show a line and a structure-only report the user can copy and send themselves.
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const r = tab && tab.id ? await chrome.tabs.sendMessage(tab.id, { type: "xh-diag" }) : null;
    if (r && r.blind === true && typeof r.report === "string") {
      const box = document.getElementById("diag");
      withContact(document.getElementById("diag-text"), "diag_text");
      document.getElementById("diag-report").textContent = r.report;
      const copy = document.getElementById("diag-copy");
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(r.report);
          copy.textContent = XH.t("diag_copied");
        } catch (_) {
          // No clipboard here: open the report so it can be selected and copied by hand.
          box.querySelector("details").open = true;
        }
      });
      box.hidden = false;
    }
  } catch (_) {
    // Not an X tab, or its page has no Xhandy: nothing to check.
  }
})();