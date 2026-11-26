// Runs the AI draft prompt over a set of real posts and writes drafts plus mechanical checks, so a prompt change can be
// compared with the one before it on the same posts.
//
//   node scripts/prompt-eval.mjs <cases.json> <out.json> [--settings settings.json]
//   node scripts/prompt-eval.mjs --report <a.json> [b.json] > report.html
//
// cases.json: { cases: [{ id, action, text, parent, name, handle, language, tone, postLang }] } (the dataset holds
// other people's posts, so it lives outside this public repo). The model is any OpenAI-compatible endpoint:
// XH_EVAL_BASE (default the local relay http://127.0.0.1:4141/v1), XH_EVAL_MODEL (default the cloud model), and
// XH_EVAL_KEY only if the endpoint needs one. --settings is a settings object (aiAbout, aiAvoidCustom, aiAvoid, aiExtra), turned into prompt preferences by ai.prefs().
// shortcut: the checks are word lists and script counts, a first filter before a person reads the drafts, not a score.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
require('../src/lib/ai.js');
const ai = globalThis.XH.ai;
const args = process.argv.slice(2);

const PRAISE = /\b(great (post|point|take|thread|insight)|love this|so true|well said|spot on|couldn'?t agree more|totally agree|this is (huge|gold|amazing)|game[- ]changer|absolutely|100%)|说得(太)?好|太对了|深有同感|非常认同|完全同意|学到了|干货|太棒了|绝了|赞同|收藏了/i;
const AI_WORDS = /\b(delve|resonate|testament|landscape|realm|navigate|elevate|unlock|leverage|crucial|game-changing|seamless(ly)?|fascinating|in today'?s|it'?s worth noting|the real (question|issue))\b|赋能|值得一提|总的来说|不仅.{1,12}更|在当今|至关重要|深刻|无缝|不得不说|真正的问题/i;
const EMOJI = /\p{Extended_Pictographic}/gu;
const cjk = s => (s.match(/[\p{Script=Han}぀-ヿ\p{Script=Hangul}]/gu) || []).length;
const latin = s => (s.match(/\p{Script=Latin}/gu) || []).length;
function langOk(draft, want) {
  const c = cjk(draft), l = latin(draft);
  if (/english/i.test(want)) return c === 0 ? true : c * 4 < l;
  if (/中文|chinese/i.test(want)) return c > 0 && c * 2 >= l / 3;
  if (/japanese|日本語/i.test(want)) return /[぀-ヿ]/.test(draft);
  return null;
}
function bigrams(s) { const a = [...s.toLowerCase().replace(/\s+/g, '')], out = new Set(); for (let i = 1; i < a.length; i++) out.add(a[i - 1] + a[i]); return out; }
function jaccard(a, b) { const x = bigrams(a), y = bigrams(b); let n = 0; for (const g of x) if (y.has(g)) n++; return x.size + y.size - n ? n / (x.size + y.size - n) : 0; }
function copied(draft, source) {
  // Longest run of the source (in characters) that the draft repeats.
  const d = draft.toLowerCase(), s = source.toLowerCase();
  let best = 0;
  for (let i = 0; i < d.length; i++) for (let len = best + 1; i + len <= d.length && s.includes(d.slice(i, i + len)); len++) best = len;
  return best;
}
function checks(drafts, c, want) {
  const source = c.action === 'reply' ? c.parent : c.text;
  const each = drafts.map(d => ({ weighted: ai.count(d), over280: ai.count(d) > 280, dash: /[—–]/.test(d), hashtag: /(^|\s)#\S/.test(d),
    emoji: (d.match(EMOJI) || []).length, praise: PRAISE.test(d), aiWords: (d.match(AI_WORDS) || [])[0] || '',
    langOk: langOk(d, want), copied: copied(d, source), question: /[?？]\s*$/.test(d) }));
  const pairs = [[0, 1], [0, 2], [1, 2]].map(([a, b]) => jaccard(drafts[a], drafts[b]));
  return { each, maxSimilarity: Math.max(...pairs), sameOpening: new Set(drafts.map(d => [...d].slice(0, 6).join(''))).size < 3 };
}
async function run(cases, settings) {
  const base = (process.env.XH_EVAL_BASE || 'http://127.0.0.1:4141/v1').replace(/\/+$/, '');
  const model = process.env.XH_EVAL_MODEL || 'gemini-3.1-flash-lite';
  const conf = { provider: 'openai', base, model };
  const out = new Array(cases.length);
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const i = next++, c = cases[i];
      const data = { ...c };
      if (data.action === 'reply' && data.language === 'same') data.language = ai.postLanguage(c.postLang, c.parent) || 'same';
      const want = data.language !== 'same' ? data.language : c.postLang === 'zh' ? 'Chinese' : c.postLang === 'en' ? 'English' : 'same';
      const p = settings ? ai.prompt(data, [], ai.prefs(settings)) : ai.prompt(data, []);
      const { url, init } = ai.request(conf, process.env.XH_EVAL_KEY || '', p);
      const started = Date.now();
      const row = { id: c.id, action: c.action, tone: c.tone, language: data.language, want, post: c.parent || c.text, source: c.source };
      try {
        const res = await fetch(url, { ...init, redirect: 'follow', signal: AbortSignal.timeout(90000) });
        const body = await res.json().catch(() => null);
        row.status = res.status; row.model = body?.model || ''; row.ms = Date.now() - started;
        if (!res.ok) row.error = `HTTP ${res.status}: ${String(body?.error?.message || '').slice(0, 200)}`;
        else {
          try { row.drafts = ai.response('openai', body); row.checks = checks(row.drafts, c, want); }
          catch (e) { row.error = `${e.message}: ${String(body?.choices?.[0]?.message?.content || '').slice(0, 300)}`; }
        }
      } catch (e) { row.error = String(e.message || e); row.ms = Date.now() - started; }
      out[i] = row;
      process.stderr.write(`${c.id} ${row.error ? 'ERR ' + row.error.slice(0, 80) : 'ok'} ${row.model || ''}\n`);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return { model, base: base.startsWith('http://127.0.0.1') ? 'local relay' : new URL(base).host, at: new Date().toISOString(), rows: out };
}
function summary(r) {
  const ok = r.rows.filter(x => x.drafts), all = ok.flatMap(x => x.checks.each);
  const n = f => all.filter(f).length;
  const langChecked = all.filter(e => e.langOk !== null);
  return { cases: r.rows.length, failed: r.rows.length - ok.length, drafts: all.length, over280: n(e => e.over280), dash: n(e => e.dash),
    hashtag: n(e => e.hashtag), emoji: n(e => e.emoji > 0), praise: n(e => e.praise), aiWords: n(e => e.aiWords),
    wrongLanguage: langChecked.filter(e => !e.langOk).length, copied20: n(e => e.copied >= 20), endsWithQuestion: n(e => e.question),
    similarSets: ok.filter(x => x.checks.maxSimilarity > 0.45).length, sameOpening: ok.filter(x => x.checks.sameOpening).length,
    medianWeighted: all.map(e => e.weighted).sort((a, b) => a - b)[Math.floor(all.length / 2)] || 0 };
}
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
function flags(e) {
  return [e.over280 && `${e.weighted}>280`, e.dash && 'dash', e.hashtag && '#', e.emoji && `emoji×${e.emoji}`, e.praise && 'praise',
    e.aiWords && `ai:${e.aiWords}`, e.langOk === false && 'language', e.copied >= 20 && `copied ${e.copied}`].filter(Boolean);
}
function report(runs) {
  const labels = runs.length === 2 ? ['Before', 'After'] : ['Run'];
  const sums = runs.map(summary);
  const keys = Object.keys(sums[0]);
  const head = `<table class="sum"><tr><th></th>${labels.map(l => `<th>${l}</th>`).join('')}</tr>${keys.map(k => `<tr><td>${k}</td>${sums.map(s => `<td>${s[k]}</td>`).join('')}</tr>`).join('')}</table>`;
  const rows = runs[0].rows.map((r0, i) => {
    const cells = runs.map(r => { const x = r.rows[i]; return `<td>${x.error ? `<p class="err">${esc(x.error)}</p>` : x.drafts.map((d, j) => `<p>${esc(d)}${flags(x.checks.each[j]).map(f => ` <b>${esc(f)}</b>`).join('')}</p>`).join('')}${x.checks?.maxSimilarity > 0.45 ? '<b>similar</b>' : ''}</td>`; }).join('');
    return `<tr><td class="post"><small>${esc(r0.id)} · ${esc(r0.action)} · ${esc(r0.tone)} · ${esc(r0.language)}</small><p>${esc(r0.post)}</p><a href="${esc(r0.source)}">source</a></td>${cells}</tr>`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prompt eval</title>
<style>:root{color-scheme:light dark}body{font:14px/1.5 system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}table{border-collapse:collapse;width:100%}td,th{border:1px solid #8884;padding:6px 8px;vertical-align:top;white-space:pre-wrap}td.post{width:34%}b{color:#c33;font-weight:600;font-size:12px}.err{color:#c33}.sum{width:auto;margin-bottom:16px}small{opacity:.7}p{margin:0 0 8px}</style>
<p>${runs.map((r, i) => `${labels[i]}: ${esc(r.model)} via ${esc(r.base)}, ${esc(r.at)}`).join('<br>')}</p>${head}<table><tr><th>Post</th>${labels.map(l => `<th>${l}</th>`).join('')}</tr>${rows}</table>`;
}

if (args[0] === '--report') {
  process.stdout.write(report(args.slice(1).map(f => JSON.parse(readFileSync(f, 'utf8')))));
} else {
  const [casesFile, outFile] = args;
  if (!casesFile || !outFile) { console.error('usage: node scripts/prompt-eval.mjs <cases.json> <out.json> [--settings file]'); process.exit(2); }
  const s = args.indexOf('--settings');
  const settings = s > -1 ? JSON.parse(readFileSync(args[s + 1], 'utf8')) : null;
  const result = await run(JSON.parse(readFileSync(casesFile, 'utf8')).cases, settings);
  writeFileSync(outFile, JSON.stringify(result, null, 1));
  console.log(JSON.stringify(summary(result), null, 1));
}
