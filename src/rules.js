// The rules, kept in Meko as a log of what the person decided. Reading the log again gives the rules in force.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { call } from './meko.js';
import { get, HOME } from './config.js';

const PACK = get('ONLY_HERE_PACK') ?? 'only-here';
const PAGE = 100;

// Two folders called "shop" are two projects: the remote or the full path tells them apart, never the name.
export function project(dir) {
  const git = (...a) => { try { return execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
  const root = git('rev-parse', '--show-toplevel') || resolve(dir);
  const remote = git('remote', 'get-url', 'origin').replace(/^\w+:\/\/([^@/]*@)?|^[^@]+@/, '').replace(/\.git\/?$/, '').replace(':', '/').toLowerCase();
  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir').replace(/\/\.git$/, '');
  const id = remote || common || root;
  return { id, name: basename(id) };
}

// Only the ids of Meko's containers are remembered on disk, never a rule.
const seat = join(HOME, 'seats.json');
const seats = () => { try { return JSON.parse(readFileSync(seat, 'utf8')); } catch { return {}; } };
const sit = (k, v) => { mkdirSync(HOME, { recursive: true }); const s = { ...seats(), [k]: v }; try { writeFileSync(seat, JSON.stringify(s)); } catch {} return v; };
const slot = (k) => `${get('MEKO_MCP_URL') ?? 'local'}|${PACK}|${k}`;

export class Rules {
  constructor(book = 'rules') { this.book = book; }
  // The datapack holds everything of this tool; it is made on first use.
  async pack(fresh) {
    if (get('MEKO_DATAPACK')) return get('MEKO_DATAPACK');
    const known = !fresh && seats()[slot('pack')]; if (known) return known;
    const desk = (await call('conversation_create', { agent_id: 'only-here', title: 'Only Here desk', session_id: 'only-here-desk' })).id;
    const find = async () => (await call('datapack_search', { conversation_id: desk, name: PACK })).datapacks.find((d) => d.datapack_name === PACK)?.datapack_id;
    let id = await find();
    // Two agents can start at the same moment. Meko lets one of them make it, and the other finds it.
    if (!id) id = await call('datapack_create', { name: PACK, conversation_id: desk }).then((d) => d.datapack_id, async (e) => { for (let i = 0; i < 5; i++) { const f = await find(); if (f) return f; await new Promise((ok) => setTimeout(ok, 200)); } throw e; });
    return sit(slot('pack'), id);
  }
  async talk(session, agent, title, fresh) {
    const k = slot(`${session}|${agent}`), known = !fresh && seats()[k]; const datapack_id = await this.pack(fresh);
    if (known) return { datapack_id, agent_id: agent, conversation_id: known };
    const c = await call('conversation_create', { datapack_id, agent_id: agent, title, session_id: session });
    return { datapack_id, agent_id: agent, conversation_id: session.startsWith('trace') ? c.id : sit(k, c.id) };
  }
  // A container deleted in Meko's own page is found again once, instead of failing for ever.
  async ledger(fn) {
    try { return await fn(await this.talk(this.book, 'only-here', 'Rules and where they belong')); }
    catch (e) { if (/fetch failed|timeout|HTTP 5|ECONN/i.test(String(e?.cause ?? '') + e.message)) throw e; return fn(await this.talk(this.book, 'only-here', 'Rules and where they belong', true)); }
  }
  async events() {
    return this.ledger(async (at) => {
      const out = [];
      for (let offset = 0; ; offset += PAGE) {
        const { messages = [] } = await call('conversation_get', { ...at, include_messages: true, limit: PAGE, offset });
        out.push(...messages); if (messages.length < PAGE) break;
      }
      return out.map((m) => { try { return typeof m.metadata === 'string' ? JSON.parse(m.metadata) : m.metadata; } catch { return null; } }).filter((e) => e?.type);
    });
  }
  async all() {
    const on = new Map();
    for (const e of await this.events()) {
      if (e.type === 'rule') on.set(e.rule.id, e.rule);
      else if (e.type === 'move' && on.has(e.id)) on.set(e.id, { ...on.get(e.id), ...e.to });
      else if (e.type === 'forget') on.delete(e.id);
      else if (e.type === 'reset') on.clear();
    }
    return [...on.values()];
  }
  write(event, input, output, more = {}) {
    return this.ledger((at) => call('conversation_add_message', { ...at, input, output, seed: randomUUID(), metadata: JSON.stringify({ at: new Date().toISOString(), ...event }), ...more }));
  }
  async keep(rule) {
    const same = (await this.all()).find((x) => x.text.toLowerCase() === rule.text.toLowerCase() && x.scope === rule.scope && x.project?.id === rule.project?.id && x.topic === rule.topic && x.chat === rule.chat);
    if (same) return same;
    const r = { id: randomUUID().slice(0, 8), at: new Date().toISOString(), ...rule };
    // Also a Meko memory, tagged with its reach, so other tools can search it without crossing a border.
    const at = await this.talk(this.book, 'only-here', 'Rules and where they belong');
    r.memory = await call('memory_add', { ...at, text: r.text, metadata: JSON.stringify({ rule: r.id, scope: r.scope, project: r.project?.id ?? '', topic: r.topic ?? '', chat: r.chat ?? '' }) }).then((m) => m.results?.[0]?.id ?? m.id ?? null, () => null);
    await this.write({ type: 'rule', rule: r }, r.said || r.text, `Kept ${r.scope}`, { reasoning: `The person was asked where this belongs and chose: ${r.scope}.` });
    return r;
  }
  move(id, to) { return this.write({ type: 'move', id, to }, `Move ${id}`, `Now ${to.scope}`); }
  async forget(r) {
    await this.write({ type: 'forget', id: r.id }, `Forget: ${r.text}`, 'Forgotten');
    if (r.memory) { const at = await this.talk(this.book, 'only-here', 'Rules and where they belong'); await call('memory_delete_by_id', { ...at, memory_id: r.memory }).catch(() => {}); }
  }
  // Why something was stopped: the action, the verdict, the rule and who said it, in the agent's own trace.
  async trace({ agent, here, chat, tried, verdict, rule, why }) {
    const at = await this.talk(`trace-${chat ?? 'none'}-${here.project?.id ?? ''}`, `${agent}:${here.project?.name ?? 'none'}`, `${agent} in ${here.project?.name ?? 'a folder'}`);
    return call('conversation_add_message', { ...at, input: tried, output: verdict, reasoning: `${rule.text}. ${why}. Said in ${rule.from}.`, seed: randomUUID(), metadata: JSON.stringify({ type: 'verdict', verdict, rule: rule.id, why, project: here.project?.id }) });
  }
}
