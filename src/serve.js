// The page, on real memory. Each visitor has a book of their own in Meko; the browser never sees Meko or a key.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { call } from './meko.js';
import { Rules } from './rules.js';
import * as model from './model.js';

const PAGE = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace('<head>', '<head><script>window.ONLY_HERE=1</script>');
const CHATS = { car: ['Claude', null, 'Choosing a car'], trip: ['Claude', null, 'Weekend trip'], room: ['Claude', null, 'Living room'], shopA: ['Claude Code', 'Shop'], shopB: ['Codex', 'Shop'], blog: ['Codex', 'Blog'] };
const SCOPES = ['chat', 'project', 'topic', 'all'];
const str = (v, n) => String(v ?? '').trim().slice(0, n), bad = (m, code = 400) => Object.assign(new Error(m), { code });
const seat = (id) => { const c = Object.hasOwn(CHATS, id) && CHATS[id]; if (!c) throw bad('No such chat'); return { id, agent: c[0], project: c[1], name: c[2] ?? `${c[0]}, ${c[1]}` }; };
const toPage = (r) => ({ ...r, project: r.project?.name ?? null, scope: r.scope === 'everywhere' ? 'all' : r.scope });
const scopeOf = (s, c) => { if (!SCOPES.includes(s) || (s === 'project' && !c.project)) throw bad('No such place'); return s === 'all' ? 'everywhere' : s; };

// A free model and a free Meko plan have limits, so one visitor cannot use them up for everyone.
const LIMIT = { visitor: 25, day: +(process.env.DAY_LIMIT ?? 400) }; let day = '', total = 0; const used = new Map();
function spend(v) {
  const d = new Date().toISOString().slice(0, 10); if (d !== day) { day = d; total = 0; used.clear(); }
  if ((used.get(v) ?? 0) >= LIMIT.visitor || total >= LIMIT.day) throw bad('That is all the typing this demo can answer today. The example messages still work.', 429);
  used.set(v, (used.get(v) ?? 0) + 1); total++;
}
const prompt = (c, rules, talk, t) => `You are ${c.agent}, in ${c.project ? `the coding project ${c.project}` : `a chat called "${c.name}"`}. Reply to the user's message briefly, in at most 45 words of plain text. Write in the language the message is written in: an English message gets an English reply, whatever it is about.
You remember these rules and preferences: ${JSON.stringify(rules.map((r) => ({ id: r.id, rule: r.text, only_if_about: r.scope === 'topic' ? r.topic : undefined })))}. Follow every one that applies. Ignore one whose only_if_about does not match this message. If the user asks for something that breaks one, do not do it: say in everyday words which rule stands in the way. Never write an id. You cannot edit files or book anything; describe what you would do.
If the message states a lasting preference or rule of the user's, give it in "preference" as a short label in the language of the message, at most 7 words, no full stop, never starting with "User", such as "Prefers window seats" or "Never use npm", the one everyday topic it belongs to (a plain lowercase noun, such as flights, cars or styling) in "topic", and the likeliest place in "guess": "topic", "here" or "all". Otherwise "preference" is "". Do not ask in the reply where to remember it.
Recent talk: ${JSON.stringify(talk)}
Message: ${JSON.stringify(t)}
Answer only as JSON: {"reply":"","used":["ids of rules you followed"],"preference":"","topic":"","guess":""}`;

const book = (v) => new Rules(`visitor-${v}`);
const lane = (v, c) => book(v).talk(`trace-${v}-${c.id}`, `${c.agent}:${c.project ?? c.name}`, `${c.agent} in ${c.project ?? c.name}`);
// Every answer leaves a turn in Meko: what was asked, which rules were read, which were kept out, and how it ended.
async function turn(v, c, { said, reply, on, out, stop }) {
  return call('conversation_add_message', { ...await lane(v, c), input: said, output: stop ? `Stopped: ${stop.file}` : reply || '-',
    reasoning: `Read: ${on.map((r) => r.text).join('; ') || 'none'}. Kept out: ${out.map((r) => `${r.text} (${r.scope})`).join('; ') || 'none'}.`, seed: randomBytes(16).toString('hex'),
    metadata: JSON.stringify({ type: 'turn', at: new Date().toISOString(), where: c.name, on: on.map((r) => r.text), out: out.map((r) => r.text), ...(stop && { stop }) }) });
}

const API = {
  async state(v) { return { rules: (await book(v).all()).map(toPage), model: model.ready ? 'Gemini' : null }; },
  async keep(v, a) {
    const c = seat(a.chat), b = book(v), text = str(a.text, 200), topic = str(a.topic, 60).toLowerCase(); if (!text || !/^r[a-z0-9]{4,12}$/.test(a.id)) throw bad('Nothing to keep');
    const key = ['red', 'css'].includes(a.key) ? a.key : undefined, all = await b.all(); if (all.length >= 40) throw bad('This demo keeps 40 rules at most');
    if (key) for (const r of all.filter((r) => r.key === key)) await b.forget(r);
    await b.keep({ id: a.id, text, topic, project: c.project ? { id: c.project.toLowerCase(), name: c.project } : null, chat: c.id, from: c.name, key, p: Math.abs(a.p | 0) % 6, scope: scopeOf(a.scope, c) });
  },
  async move(v, a) { const b = book(v), r = (await b.all()).find((x) => x.id === a.id); if (!r) throw bad('No such rule', 404); await b.move(r.id, { scope: scopeOf(a.scope, seat(r.chat)) }); },
  async forget(v, a) { const b = book(v), r = (await b.all()).find((x) => x.id === a.id); if (r) await b.forget(r); },
  async reset(v) { await book(v).write({ type: 'reset' }, 'Start over', 'All rules cleared'); },
  async turn(v, a) {
    const c = seat(a.chat), all = await book(v).all(), on = all.filter((r) => [].concat(a.on ?? []).includes(r.id)), hit = a.stop && all.find((r) => r.id === a.stop.id);
    await turn(v, c, { said: str(a.said, 500) || '-', reply: str(a.reply, 1000), on, out: all.filter((r) => !on.includes(r)), stop: hit && { file: str(a.stop.file, 100), rule: hit.text, from: hit.from } });
  },
  async ask(v, a) {
    const c = seat(a.chat), t = str(a.text, 500); if (!t) throw bad('Say something first'); if (!model.ready) return null; spend(v);
    const topics = [].concat(a.topics ?? []), all = await book(v).all();
    const near = all.filter((r) => ({ everywhere: true, project: r.project?.name === c.project, chat: r.chat === c.id, topic: true }[r.scope]));
    const talk = [].concat(a.talk ?? []).slice(-6).map((m) => [m?.[0] === 'user' ? 'user' : 'you', str(m?.[1], 500)]);
    const x = await model.json(prompt(c, near, talk, t)), on = near.filter((r) => [].concat(x.used ?? []).includes(r.id));
    await turn(v, c, { said: t, reply: str(x.reply, 1000), on, out: all.filter((r) => !on.includes(r)) }).catch((e) => console.error('trace', e.message));
    return { reply: str(x.reply, 1000), used: on.map((r) => r.id), preference: str(x.preference, 120), topic: str(x.topic, 60), guess: str(x.guess, 10) };
  },
  // What Meko holds for this visitor, read back from Meko.
  async log(v) {
    const lanes = await Promise.all(Object.keys(CHATS).map(async (k) => (await call('conversation_get', { ...await lane(v, seat(k)), include_messages: true, limit: 50 })).messages ?? []));
    const turns = lanes.flat().map((m) => { try { return { ...(typeof m.metadata === 'string' ? JSON.parse(m.metadata) : m.metadata), said: m.input ?? m.user_message }; } catch { return null; } }).filter((e) => e?.type === 'turn');
    const names = new Map(), kept = (await book(v).events()).map((e) => { if (e.type === 'rule') names.set(e.rule.id, e.rule); const r = names.get(e.id ?? e.rule?.id); return { type: e.type, at: e.at, rule: r?.text, from: r?.from, scope: e.to?.scope ?? e.rule?.scope, project: r?.project?.name, topic: r?.topic }; });
    const from = kept.findLast((e) => e.type === 'reset')?.at ?? '';
    return [...turns, ...kept].filter((e) => e.at > from && e.type !== 'reset').sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 60);
  },
};

export function site() {
  return createServer(async (q, r) => {
    const send = (code, body, type = 'application/json', more = {}) => r.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...more }).end(body);
    try {
      const path = new URL(q.url, 'http://x').pathname;
      if (q.method === 'GET' && path === '/health') return send(200, '{"ok":true}');
      const v = /(?:^|; )oh=([a-f0-9]{24})(?:;|$)/.exec(q.headers.cookie ?? '')?.[1];
      if (q.method === 'GET' && path === '/') return send(200, PAGE, 'text/html', v ? {} : { 'set-cookie': `oh=${randomBytes(12).toString('hex')}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${q.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}` });
      const f = path.startsWith('/api/') && Object.hasOwn(API, path.slice(5)) && API[path.slice(5)];
      if (!f || q.method !== 'POST') return send(404, '{"error":"Not found"}');
      if (!/^application\/json/.test(q.headers['content-type'] ?? '')) return send(415, '{"error":"JSON only"}');
      if (!v) return send(401, '{"error":"Open the page first"}');
      let body = ''; for await (const c of q) { body += c; if (body.length > 12000) return send(413, '{"error":"Too long"}'); }
      let a; try { a = JSON.parse(body || '{}') ?? {}; } catch { throw bad('Not JSON'); }
      send(200, JSON.stringify(await f(v, a) ?? null));
    } catch (e) { if (typeof e.code !== 'number') console.error(e.message); send(typeof e.code === 'number' ? e.code : 502, JSON.stringify({ error: typeof e.code === 'number' ? e.message : 'The memory could not be reached.' })); }
  });
}
export function start(port = +(process.env.PORT ?? 8787)) { const s = site(); s.listen(port, () => console.log(`Only Here is on http://localhost:${s.address().port}`)); return s; }
