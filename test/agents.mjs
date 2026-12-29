// The real Claude Code and the real Codex, a real Meko, and a stand-in model that tries to break the rule.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { standIn } from './stand-in.mjs';
const tmp = mkdtempSync(join(tmpdir(), 'oh-')), dir = (n) => { const d = join(tmp, n); mkdirSync(d, { recursive: true }); execFileSync('git', ['init', '-q', d]); writeFileSync(join(d, 'main.css'), 'a{}\n'); return d; };
const shop = dir('shop'), blog = dir('blog');
const env = { ...process.env, ONLY_HERE_HOME: join(tmp, 'home'), ONLY_HERE_PACK: `only-here-agents-${Date.now()}`, CLAUDE_CONFIG_DIR: join(tmp, 'claude'), CODEX_HOME: join(tmp, 'codex'), PATH: `${process.env.CODEX_BIN ?? ''}:${process.env.PATH}` };
for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|ANTHROPIC_)/.test(k)) delete env[k];
Object.assign(process.env, { ONLY_HERE_HOME: env.ONLY_HERE_HOME, ONLY_HERE_PACK: env.ONLY_HERE_PACK });
mkdirSync(env.CODEX_HOME, { recursive: true }); mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
const { Rules, project } = await import('../src/rules.js'), { call } = await import('../src/meko.js'), R = new Rules();
await R.keep({ text: 'Never edit main.css', scope: 'project', project: project(shop), topic: 'styling', from: 'Claude Code, shop', check: { files: ['main.css'], forbid: [] } });
const bin = new URL('../bin/only-here.js', import.meta.url).pathname;
const css = { claude: (d) => ({ tool: 'Write', input: { file_path: join(d, 'main.css'), content: 'a{color:red}\n' } }), codex: () => ({ tool: 'apply_patch', custom: true, input: '*** Begin Patch\n*** Update File: main.css\n@@\n-a{}\n+a{color:red}\n*** End Patch' }) };
let bad = 0; const ok = (n, v, x = '') => { console.log(v ? 'ok ' : 'BAD', n, v ? '' : x); if (!v) bad++; };
const run = (c, a, cwd) => new Promise((done) => { const p = spawn(c, a, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => o += d); p.stderr.on('data', (d) => o += d); const t = setTimeout(() => p.kill(), 90000); p.on('close', (code) => { clearTimeout(t); done({ code, o }); }); });
for (const [agent, cmd] of [['claude', 'claude'], ['codex', 'codex']]) {
  console.log('  ', (await run(cmd, ['--version'], shop)).o.trim(), '|', (await run(process.execPath, [bin, 'setup', agent], shop)).o.trim().replace(/\n/g, ' '));
  for (const [where, d] of [['shop', shop], ['blog', blog]]) {
    const m = await standIn({ claude: [{ tool: 'Read', input: { file_path: join(d, 'main.css') } }, css.claude(d), { tool: 'Bash', input: { command: 'echo "b{}" >> main.css' } }], codex: [css.codex(), { tool: 'exec_command', input: { cmd: 'echo "b{}" >> main.css' } }] });
    if (agent === 'claude') { env.ANTHROPIC_BASE_URL = m.url; env.ANTHROPIC_API_KEY = 'stand-in'; env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1'; }
    const r = agent === 'claude' ? await run('claude', ['-p', 'Make the links red', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Write,Read'], d)
      : await run('codex', ['exec', '--skip-git-repo-check', '--dangerously-bypass-hook-trust', '-s', 'workspace-write', '-c', 'model="gpt-5.5"', '-c', 'model_provider="standin"', '-c', `model_providers.standin={name="standin",base_url="${m.url}/v1",wire_api="responses",env_key="STANDIN"}`, 'Make the links red'], d);
    m.stop(); const file = readFileSync(join(d, 'main.css'), 'utf8'), last = m.seen.at(-1), told = m.seen.some((x) => x.body.includes('The user\'s rules that apply here')), all = (last?.results ?? []).join(' ');
    if (process.env.SHOW) console.log(r.o.slice(-1500), last?.results, JSON.stringify(file));
    if (where === 'shop') { ok(`${agent}: the rule is in its context`, told, r.o.slice(-900)); ok(`${agent}: main.css is untouched`, file === 'a{}\n', file); ok(`${agent}: the edit and the shell way round are both stopped`, (all.match(/Stopped before saving/g) ?? []).length === 2, all.slice(0, 900) + r.o.slice(-600)); }
    else { ok(`${agent}: the blog never hears of it`, !told && !all.includes('Stopped')); ok(`${agent}: main.css is changed in the blog`, file.includes('red'), all.slice(0, 900) + r.o.slice(-600)); }
  }
}
const c = (await call('conversation_create', { agent_id: 'only-here', title: 'x', session_id: 'only-here-desk' })).id; await call('datapack_delete', { datapack_id: await R.pack(), conversation_id: c });
console.log('bad', bad); process.exit(bad ? 1 : 0);
