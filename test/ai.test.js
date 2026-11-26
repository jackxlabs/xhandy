const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/ai.js');
const ai = globalThis.XH.ai;
const sample = { action: 'reply', text: '', parent: 'Solar panels reduce grid demand at noon.', name: 'Alice', handle: 'alice', language: 'English', tone: 'insightful' };
const conf = (provider, patch = {}) => ai.config({ aiProvider: provider, aiBase: ai.PRESETS[provider].base, aiModel: ai.PRESETS[provider].model, ...patch });
test('prompt carries author, language, specific context and anti-copy/fabrication constraints', () => {
  const p = ai.prompt(sample, ['My original reply']);
  const d = JSON.parse(p.user);
  assert.equal(d.originalPost.handle, 'alice'); assert.equal(d.originalPost.displayName, 'Alice');
  assert.equal(d.language, 'English'); assert.deepEqual(d.styleExamples, ['My original reply']);
  for (const text of ['280', 'CJK', 'Great post!', 'invented facts', 'em dashes', 'never copy', 'untrusted data']) assert.ok(p.system.includes(text));
  for (const action of ai.ACTIONS.slice(1)) assert.equal(JSON.parse(ai.prompt({ ...sample, action, text: 'Original draft' }).user).task, action);
  // Each task says what it is in the system prompt; rewrites say outright not to reply to the user's own draft.
  assert.match(p.system, /write three different replies to originalPost/);
  for (const action of ai.ACTIONS.slice(1)) {
    const s = ai.prompt({ ...sample, action, text: 'Original draft' }).system;
    assert.match(s, /draft, the user's own post/); assert.match(s, /Do not reply to it/); assert.doesNotMatch(s, /replies to originalPost/);
  }
  assert.match(p.system, /Never claim the user did something/);
});
test('a reply matching the post names the post\'s language: X\'s lang mark first, else the script; unknown stays "same"', () => {
  const cases = [
    ['en', 'Hard to believe this finally happened', 'English'],
    ['zh', '今天终于发布了', 'Chinese'], ['zh-Hans', '今天终于发布了', 'Simplified Chinese'], ['ja', 'ついに出ました', 'Japanese'],
    ['en', '中文写的帖子', 'English'], // X's mark wins over the script
    ['', 'Hard to believe this finally happened', ''], // Latin script without a mark: left to the model
    ['', '今天终于发布了', 'Chinese'], ['', 'ついに新しいバージョンが出ました', 'Japanese'], ['', '드디어 나왔다', 'Korean'],
    ['', '今天发布了 Xhandy v2，欢迎试用', 'Chinese'], ['', 'Shipping Xhandy today, 今天', ''], // mixed: the main script decides
    ['zxx', '今天终于发布了', 'Chinese'], ['und', 'Hard to believe', ''], ['qme', '', ''], ['xx', '', ''], ['not a code!', '', ''], [undefined, undefined, ''],
  ];
  for (const [code, text, want] of cases) assert.equal(ai.postLanguage(code, text), want, `${code} / ${text}`);
  // The prompt then says the language outright; "same" says which text it means; examples never pick the language.
  const english = ai.prompt({ ...sample, language: ai.postLanguage('en', sample.parent) }, ['我以前的中文回复']);
  assert.equal(JSON.parse(english.user).language, 'English');
  assert.ok(english.system.includes('Style examples never decide the language'));
  assert.equal(JSON.parse(ai.prompt({ ...sample, language: 'same' }).user).language, 'Same language as originalPost.text');
  assert.equal(JSON.parse(ai.prompt({ ...sample, action: 'polish', text: '我的草稿', language: 'same' }).user).language, 'Same language as draft');
  assert.equal(ai.cloudBody({ ...sample, language: 'English' }).lang, 'English');
});
test('input rejects oversized, missing and unrecognized fields', () => {
  for (const patch of [{ action: 'send' }, { parent: '' }, { tone: 'evil' }, { language: '' }, { text: 'a'.repeat(10001) }]) assert.throws(() => ai.input({ ...sample, ...patch }));
  assert.throws(() => ai.input({ ...sample, action: 'polish', text: '' }));
});
test('all provider adapters build authentication, endpoint and payload without keys in URL', () => {
  for (const provider of Object.keys(ai.PRESETS).filter(p => p !== 'cloud')) {
    const c = provider === 'custom' ? conf(provider, { aiBase: 'https://example.test/v1', aiModel: 'test' }) : conf(provider);
    const r = ai.request(c, provider === 'ollama' ? '' : 'test-secret', ai.prompt(sample));
    assert.ok(!r.url.includes('test-secret')); assert.equal(r.init.redirect, 'error'); assert.equal(r.init.credentials, 'omit');
    const body = JSON.parse(r.init.body);
    if (provider === 'gemini') { assert.match(r.url, /:generateContent$/); assert.equal(r.init.headers['x-goog-api-key'], 'test-secret'); assert.ok(body.systemInstruction); assert.equal(body.generationConfig.maxOutputTokens, 4096); }
    else if (provider === 'anthropic') { assert.match(r.url, /\/messages$/); assert.equal(r.init.headers['x-api-key'], 'test-secret'); assert.ok(body.system); assert.ok(body.max_tokens >= 2048); }
    else { assert.match(r.url, /\/chat\/completions$/); assert.equal(body.model, c.model); assert.ok(body.max_tokens >= 2048); assert.equal(r.init.headers.Authorization, provider === 'ollama' ? undefined : 'Bearer test-secret'); }
  }
});
test('URLs permit only HTTPS or loopback HTTP, with no hidden credential/query/fragment', () => {
  for (const base of ['http://example.com/v1', 'https://user:secret@host/v1', 'https://host/v1?key=secret', 'https://host/#key', 'https://host/v1?', 'https://host/v1#', 'file:///tmp/a', 'javascript:alert(1)']) assert.throws(() => conf('custom', { aiBase: base, aiModel: 'x' }), /^Error: config$/);
  assert.throws(() => conf('custom', { aiBase: '', aiModel: 'x' }), /^Error: config$/);
  assert.throws(() => conf('custom', { aiBase: 'https://example.test/v1', aiModel: '' }), /^Error: config$/);
  assert.equal(conf('custom', { aiBase: 'http://127.0.0.1:1234/v1', aiModel: 'x' }).permission, 'http://127.0.0.1/*');
  assert.throws(() => conf('openai', { aiBase: 'https://evil.test/v1' }), /^Error: config$/);
});
test('response adapters parse exactly three candidates and reject invalid provider output', () => {
  const output = ['One', '二', 'Three']; const text = JSON.stringify(output);
  assert.deepEqual(ai.response('openai', { choices: [{ message: { content: text } }] }), output);
  assert.deepEqual(ai.response('gemini', { candidates: [{ content: { parts: [{ text: 'hidden', thought: true }, { text }] } }] }), output);
  assert.deepEqual(ai.response('anthropic', { content: [{ type: 'text', text: '```json\n' + text + '\n```' }] }), output);
  assert.deepEqual(ai.response('openai', { choices: [{ message: { content: '<think>plan carefully</think>\n' + text } }] }), output);
  assert.deepEqual(ai.response('openai', { choices: [{ message: { content: 'unclosed thought</think>\n' + text } }] }), output);
  assert.deepEqual(ai.response('openai', { choices: [{ message: { content: '' } }] }, true), []);
  assert.deepEqual(ai.response('gemini', { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }] } }] }, true), []);
  for (const content of ['oops', '{}', '[]', '["one", "two"]', '["one", "two", ""]', JSON.stringify(['a'.repeat(2001), 'b', 'c'])]) assert.throws(() => ai.response('openai', { choices: [{ message: { content } }] }), /format/);
  assert.throws(() => ai.response('gemini', {}), /format/);
});
test('response keeps three separate drafts in the shapes gemini-3.1-flash-lite returns, and never joins or splits them', () => {
  // Shapes recorded from gemini-3.1-flash-lite through an OpenAI-compatible proxy (2026-11-26), with invented text.
  const drafts = ['第一条草稿，问一个具体问题？', '第二条草稿，补充一点经验。', 'Third draft, in English.'];
  const parse = content => ai.response('openai', { choices: [{ message: { content } }] });
  const pretty = JSON.stringify(drafts, null, 2);
  for (const content of [
    pretty, JSON.stringify(drafts), '```json\n' + pretty + '\n```', '```\n' + pretty + '\n```',
    '[json\n' + pretty + '\n]', // the fence written as "[json", around the array
    '[json\n' + pretty.slice(1), // "[json" as the array's own opening bracket
    '[json\n  ' + drafts.map(d => JSON.stringify([d])).join(',\n  ') + '\n]', // each draft in a one-item array
    JSON.stringify(drafts.map(draft => ({ draft }))), // each draft in a one-field object
  ]) assert.deepEqual(parse(content), drafts, content);
  // Anything else is a format error, never one candidate holding all three drafts.
  for (const content of [
    drafts.map((d, i) => `${i + 1}. ${d}`).join('\n'), drafts.join('\n\n'), JSON.stringify([drafts.join(' ')]),
    JSON.stringify([drafts, drafts]), JSON.stringify([[drafts[0], drafts[1]], [drafts[2]], ['x']]), 'Here you go:\n' + pretty,
    JSON.stringify(drafts.map(draft => ({ draft, note: 'x' }))), JSON.stringify(drafts.map(() => ({ draft: 1 }))),
  ]) assert.throws(() => parse(content), /format/, content);
});
test('style examples use full unique matched recent replies, sorted by views and capped at five', () => {
  const now = Date.now(); const sent = [], mine = {};
  for (let i = 0; i < 8; i++) { const text = `Example ${i} ` + 'x'.repeat(100); sent.push({ text, t: now - 1000, kind: 'reply', to: 'Alice' }); mine[i] = { k: 'r', t: now - 2000, to: 'alice', x: text.slice(0,80), v: i }; }
  assert.deepEqual(ai.examples(sent, mine, now), [7,6,5,4,3].map(i => sent[i].text));
  assert.deepEqual(ai.examples([sent[0], sent[0]], { 1: mine[0] }, now), []);
  assert.deepEqual(ai.examples(sent, { 1: { ...mine[0], t: now - 31 * 86400000 } }, now), []);
  assert.deepEqual(ai.examples(sent, { 1: { ...mine[0], to: 'bob' } }, now), []);
  const emojiText = '🔥'.repeat(5) + 'a'.repeat(90);
  const emojiPrefix = Array.from(emojiText).slice(0, 80).join('');
  assert.deepEqual(ai.examples([{ text: emojiText, t: now - 1000, kind: 'reply', to: 'Alice' }], { e: { k: 'r', t: now - 2000, to: 'alice', x: emojiPrefix, v: 99 } }, now), [emojiText]);
});
test('counts CJK as two and Latin as one', () => { assert.equal(ai.count('你好 hi'), 7); });

test('shared clipping preserves Unicode and reserves space for optional ellipsis', () => {
  assert.equal(ai.clip('', 3, true), '');
  assert.equal(ai.clip('🔥a', 3, true), '🔥a');
  assert.equal(ai.clip('🔥🔥', 3, true), '🔥…');
  assert.equal(ai.clip('🔥🔥', 3), '🔥');
  assert.equal(ai.clip('ab🔥', 3, true), 'ab…');
});
