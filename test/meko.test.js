// Against a running Meko, in a datapack of its own that is deleted at the end.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const tmp = mkdtempSync(join(tmpdir(), 'oh-')); process.env.ONLY_HERE_HOME = join(tmp, 'home'); process.env.ONLY_HERE_PACK = `only-here-test-${Date.now()}`;
const { project, Rules } = await import('../src/rules.js'), { hook } = await import('../src/hook.js'), { call } = await import('../src/meko.js');
const shop = join(tmp, 'a', 'shop'), blog = join(tmp, 'blog'), twin = join(tmp, 'b', 'shop'); for (const d of [shop, blog, twin]) mkdirSync(d, { recursive: true });
try { await call('conversation_create', { agent_id: 'only-here', title: 'x', session_id: 'only-here-desk' }); } catch (e) { console.error(`Meko cannot be used, so these tests did not run. ${e.message}`); process.exit(1); }
const bin = new URL('../bin/only-here.js', import.meta.url).pathname, R = new Rules();
after(async () => { const c = (await call('conversation_create', { agent_id: 'only-here', title: 'x', session_id: 'only-here-desk' })).id; await call('datapack_delete', { datapack_id: await R.pack(), conversation_id: c }); });
// A small MCP client that answers the question as a person would.
function client(agent, cwd, answer, name = 'claude-code') {
  const p = spawn(process.execPath, [bin, 'mcp', agent], { cwd, env: process.env, stdio: ['pipe', 'pipe', 'inherit'] }), wait = new Map(), asked = []; let n = 0;
  const send = (m) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  createInterface({ input: p.stdout }).on('line', (l) => { const m = JSON.parse(l); if (m.method === 'elicitation/create') { asked.push(m.params); send({ id: m.id, result: answer ? { action: 'accept', content: { where: answer } } : { action: 'decline' } }); } else wait.get(m.id)?.(m.result); });
  const req = (method, params) => new Promise((ok) => { const id = ++n; wait.set(id, ok); send({ id, method, params }); });
  return { asked, stop: () => p.kill(), init: (elicit = true) => req('initialize', { protocolVersion: '2025-06-18', capabilities: elicit ? { elicitation: {} } : {}, clientInfo: { name } }), tool: async (t, a) => (await req('tools/call', { name: t, arguments: a })).content[0].text };
}
const css = { rule: 'Never edit main.css', said: 'We use Tailwind here. Never edit main.css.', topic: 'styling', words: ['css', 'style'], never_change: ['main.css'] };
const edit = (cwd, session_id = 's9') => ({ hook_event_name: 'PreToolUse', cwd, session_id, tool_name: 'Edit', tool_input: { file_path: join(cwd, 'main.css'), new_string: 'x' } });

test('told once in Claude Code, kept by Codex in the same project, absent from the others', async () => {
  const c = client('claude_code', shop, 'project'); await c.init();
  assert.match(await c.tool('remember', { ...css, chat: 's1', folder: shop }), /Saved only in shop/); c.stop();
  assert.deepEqual(c.asked[0].requestedSchema.properties.where.enumNames, ['Only this chat', 'Only in shop', "When it's about styling", 'Everywhere']);
  const patch = { hook_event_name: 'PreToolUse', cwd: shop, session_id: 's2', tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Update File: main.css\n+a\n*** End Patch' } };
  const stop = await hook('codex', patch); assert.equal(stop.hookSpecificOutput.permissionDecision, 'deny'); assert.match(stop.hookSpecificOutput.permissionDecisionReason, /Claude Code, shop/);
  assert.equal(await hook('codex', edit(blog)), null); assert.equal(await hook('codex', edit(twin)), null);
  assert.match(JSON.stringify(await hook('codex', { hook_event_name: 'SessionStart', cwd: shop, session_id: 's3' })), /Never edit main\.css/);
  assert.doesNotMatch(JSON.stringify(await hook('codex', { hook_event_name: 'UserPromptSubmit', prompt: 'fix the css style', cwd: blog, session_id: 's4' })), /main\.css/);
});
test('the stop is in Meko as a trace with its reason', async () => {
  const at = await R.talk(`trace-s2-${project(shop).id}`, 'codex:shop', 'trace'); const { messages } = await call('conversation_get', { ...at, include_messages: true });
  assert.equal(messages.length, 1); assert.match(JSON.stringify(messages[0]), /stopped/); assert.match(JSON.stringify(messages[0]), /would change main\.css/);
});
test('moving it everywhere reaches the blog, forgetting it frees everyone', async () => {
  const [r] = await R.all(); await R.move(r.id, { scope: 'everywhere' }); assert.equal((await hook('claude_code', edit(blog))).hookSpecificOutput.permissionDecision, 'deny');
  await R.forget(r); assert.equal(await hook('claude_code', edit(shop)), null); assert.equal((await R.all()).length, 0);
});
test('a preference for a topic arrives with the topic only', async () => {
  const c = client('claude_code', blog, 'topic'); await c.init(); await c.tool('remember', { rule: 'Likes red cars', topic: 'cars', words: ['car'] }); c.stop();
  const say = async (prompt) => JSON.stringify(await hook('codex', { hook_event_name: 'UserPromptSubmit', prompt, cwd: shop, session_id: 's5' }));
  assert.match(await say('Find me a rental car'), /Likes red cars/); assert.doesNotMatch(await say('Which sofa colour?'), /red/);
});
test('this chat only', async () => {
  const c = client('claude_code', shop, 'chat'); await c.init(); await c.tool('remember', { ...css, chat: 's6', folder: shop }); c.stop();
  assert.equal((await hook('claude_code', edit(shop, 's6'))).hookSpecificOutput.permissionDecision, 'deny'); assert.equal(await hook('claude_code', edit(shop, 's7')), null);
});
test('a "no" saves nothing, and a client without the question gets it to ask', async () => {
  const before = (await R.all()).length, c = client('codex', shop, null, 'codex'); await c.init(); assert.match(await c.tool('remember', css), /chose not to save/); c.stop();
  const d = client('codex', shop, null, 'codex'); await d.init(false); assert.match(await d.tool('remember', css), /Not saved yet/); d.stop(); assert.equal((await R.all()).length, before);
});
test('two agents that start at the same moment share one memory', async () => {
  const name = `only-here-race-${Date.now()}`, go = (h) => new Promise((ok) => { const p = spawn(process.execPath, ['-e', "import(process.argv[1]).then(async(m)=>console.log(await new m.Rules().pack()))", new URL('../src/rules.js', import.meta.url).href], { env: { ...process.env, ONLY_HERE_PACK: name, ONLY_HERE_HOME: join(tmp, h) } }); let o = ''; p.stdout.on('data', (d) => o += d); p.on('close', () => ok(o.trim())); });
  const ids = await Promise.all(['h1', 'h2', 'h3'].map(go)); assert(ids[0]); assert.equal(new Set(ids).size, 1, ids.join());
  const c = (await call('conversation_create', { agent_id: 'only-here', title: 'x', session_id: 'only-here-desk' })).id; await call('datapack_delete', { datapack_id: ids[0], conversation_id: c });
});
test('without Meko the person is told, never left to guess', async () => {
  const down = { all: async () => { throw new Error('down'); } };
  assert.equal((await hook('claude_code', edit(shop), down)).hookSpecificOutput.permissionDecision, 'ask'); assert.match((await hook('codex', edit(shop), down)).systemMessage, /not checked/);
});
