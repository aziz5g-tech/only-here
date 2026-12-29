// The tools the agents call. "remember" puts the question to the person through the client, not to the model.
import { createInterface } from 'node:readline';
import { project, Rules } from './rules.js';
import { place, reaches } from './reach.js';

const list = { type: 'array', items: { type: 'string' } };
export const TOOLS = [
  { name: 'remember', description: 'Remember a lasting preference or rule the user just stated. The user is asked where it belongs: only this chat, only this project, whenever a topic comes up, or everywhere. Do not choose for them.', inputSchema: { type: 'object', required: ['rule', 'topic'], properties: {
    rule: { type: 'string', description: 'The rule as a short label in the user\'s language, at most 12 words, such as "Never edit main.css".' },
    said: { type: 'string', description: 'The user\'s own words, quoted.' },
    topic: { type: 'string', description: 'The one subject it belongs to, a plain noun such as styling, tests or cars.' },
    words: { ...list, description: 'Up to 8 words that show a message is about that subject, in the languages the user writes.' },
    never_change: { ...list, description: 'Only if the rule forbids changing files: their paths or globs, such as "main.css" or "migrations/**".' },
    never_use: { ...list, description: 'Only if the rule forbids using something: the exact text that would show up in code or a command, such as "npm install" or "lodash".' },
    where: { type: 'string', enum: ['chat', 'project', 'topic', 'everywhere'], description: 'Leave out. Only for a client that cannot show the question, after the user answered it in the chat.' },
    chat: { type: 'string', description: 'Leave out.' }, folder: { type: 'string', description: 'Leave out.' } } } },
  { name: 'rules', description: 'List the user\'s rules that apply in this project, and how many are kept out of it.', inputSchema: { type: 'object', properties: {} } },
  { name: 'move_rule', description: 'Change where a rule applies. The user is asked again.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, where: { type: 'string', enum: ['chat', 'project', 'topic', 'everywhere'], description: 'Leave out, unless the client cannot show the question.' } } } },
  { name: 'forget_rule', description: 'Forget a rule for good. Only when the user asks for it.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
];
export const choices = (r) => [r.chat && ['chat', 'Only this chat'], ['project', `Only in ${r.project.name}`], ['topic', `When it's about ${r.topic}`], ['everywhere', 'Everywhere']].filter(Boolean);

export function serve({ input = process.stdin, output = process.stdout, rules = new Rules(), cwd = process.cwd(), agent } = {}) {
  let id = 0, can = false, who = agent ?? 'agent'; const waiting = new Map();
  const send = (m) => output.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  const request = (method, params) => new Promise((ok, no) => { const k = `only-here-${++id}`; waiting.set(k, { ok, no }); send({ id: k, method, params }); });
  const text = (t, isError) => ({ content: [{ type: 'text', text: t }], ...(isError && { isError }) });

  // Returns a scope, or { reply } when nothing was chosen.
  async function where(r, given) {
    const all = choices(r);
    if (!can) return given && all.some(([k]) => k === given) ? given : { reply: text(`Not saved yet. Ask the user this now, with your question tool if you have one: "${r.text}. Where should I remember this?" Options: ${all.map(([k, t]) => `${t} (${k})`).join(', ')}. Then call this tool again with "where" set to their answer.`) };
    const a = await request('elicitation/create', { mode: 'form', message: `${r.text}\nWhere should I remember this?`, requestedSchema: { type: 'object', required: ['where'], properties: { where: { type: 'string', title: 'Where', enum: all.map(([k]) => k), enumNames: all.map(([, t]) => t) } } } });
    if (a.action !== 'accept' || !all.some(([k]) => k === a.content?.where)) return { reply: text('The user chose not to save it. Follow it for this answer only and do not ask again.') };
    return a.content.where;
  }
  const tools = {
    async remember(a) {
      const p = project(a.folder || cwd), clean = (l) => [].concat(l ?? []).map(String).map((s) => s.trim()).filter(Boolean).slice(0, 12);
      const files = clean(a.never_change), forbid = clean(a.never_use).filter((s) => s.length > 2);
      const r = { text: String(a.rule).trim().slice(0, 200), said: String(a.said ?? '').slice(0, 500), topic: String(a.topic).trim().toLowerCase(), words: clean(a.words), project: p, chat: a.chat || null, from: `${{ claude_code: 'Claude Code', codex: 'Codex' }[who] ?? who}, ${p.name}`, ...((files.length || forbid.length) && { check: { files, forbid } }) };
      if (!r.text || !r.topic) return text('A rule and its topic are both needed.', true);
      const s = await where(r, a.where); if (s.reply) return s.reply;
      const kept = await rules.keep({ ...r, scope: s });
      return text(`Saved ${place(kept)}. ${kept.check ? 'Any agent that is about to break it there is stopped before saving.' : 'Agents are reminded of it there. It has nothing a program can check, so nothing is blocked.'} Say so in one short sentence.`);
    },
    async rules() {
      const all = await rules.all(), here = { project: project(cwd) }, on = all.filter((r) => r.scope === 'topic' || reaches(r, here));
      return text([...on.map((r) => `${r.id}: ${r.text} (${place(r)}, said in ${r.from})`), `${all.length - on.length} more kept out of this project.`].join('\n'));
    },
    async move_rule(a) {
      const r = (await rules.all()).find((x) => x.id === a.id); if (!r) return text('There is no such rule.', true);
      const s = await where(r, a.where); if (s.reply) return s.reply;
      await rules.move(r.id, { scope: s }); return text(`Now ${place({ ...r, scope: s })}.`);
    },
    async forget_rule(a) {
      const r = (await rules.all()).find((x) => x.id === a.id); if (!r) return text('There is no such rule.', true);
      await rules.forget(r); return text(`Forgotten: ${r.text}.`);
    },
  };
  async function on(m) {
    if (m.method === undefined) { const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } return; }
    if (m.id === undefined) return;
    try {
      if (m.method === 'initialize') {
        can = !!m.params?.capabilities?.elicitation; const n = m.params?.clientInfo?.name ?? ''; who = agent ?? (/claude/i.test(n) ? 'claude_code' : /codex/i.test(n) ? 'codex' : n || 'agent');
        return send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'only-here', version: '0.1.0' }, instructions: 'When the user states a lasting preference or rule, call remember. It asks them where it belongs.' } });
      }
      if (m.method === 'ping') return send({ id: m.id, result: {} });
      if (m.method === 'tools/list') return send({ id: m.id, result: { tools: TOOLS } });
      if (m.method === 'tools/call') {
        const f = Object.hasOwn(tools, m.params?.name) && tools[m.params.name]; if (!f) return send({ id: m.id, error: { code: -32602, message: 'Unknown tool' } });
        return send({ id: m.id, result: await f(m.params.arguments ?? {}).catch((e) => text(`Nothing was saved. ${e.message}`, true)) });
      }
      send({ id: m.id, error: { code: -32601, message: 'Unknown method' } });
    } catch (e) { send({ id: m.id, error: { code: -32603, message: e.message } }); }
  }
  createInterface({ input }).on('line', (l) => { if (l.trim()) { let m; try { m = JSON.parse(l); } catch { return; } on(m); } });
}
