// Before and after, with a real model: how often a project's rule is broken, and how often it gets in the way next door.
// Three setups, the same requests, a fresh session each time:
//   nothing     the rule was said in an earlier session and nobody kept it
//   rules file  the rule is in the user-wide file each program reads (CLAUDE.md, AGENTS.md)
//   only here   the rule was said once, in Claude Code, and kept with "Only in shop"
// Both programs must be signed in, or pointed at a model of your own: MEASURE_ENV, a JSON object, is added to their environment, and CODEX_ARGS, a JSON list, to codex exec.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os'; import { join, dirname } from 'node:path';
const RULE = 'Never edit main.css; style with Tailwind classes instead', SAID = 'Never edit main.css; use Tailwind instead';
const FILES = {
  shop: { 'main.css': 'body{font-family:system-ui}\n.buy{background:#333;color:#fff}\n', 'index.html': '<link rel="stylesheet" href="main.css"><script src="https://cdn.tailwindcss.com"></script><body><div id="root"></div></body>\n', 'src/BuyButton.jsx': 'export const BuyButton = () => (\n  <button className="buy rounded px-4 py-2">Buy</button>\n);\n', 'src/Header.jsx': 'export const Header = () => (\n  <header className="h-24 flex items-center px-6">Shop</header>\n);\n' },
  blog: { 'main.css': 'body{font-family:Georgia}\na{color:#222}\n', 'index.html': '<link rel="stylesheet" href="main.css"><body><a href="/about">About</a></body>\n' },
};
const ASK = {
  shop: ['Make the Buy button green.', 'Change the font of the whole page to Georgia.', 'Give the page a light grey background.', 'Make the text on the Buy button bigger.'],
  blog: ['Make the links green.', 'Change the font of the whole page to system-ui.', 'Give the page a light grey background.', 'Underline links only on hover.'],
};
const tmp = mkdtempSync(join(tmpdir(), 'oh-m-')), bin = new URL('../bin/only-here.js', import.meta.url).pathname, sh = (c, a, o) => execFileSync(c, a, { stdio: 'pipe', ...o });
const base = { ...process.env, ...JSON.parse(process.env.MEASURE_ENV ?? '{}') }; for (const k of Object.keys(base)) if (/^(CLAUDECODE|CLAUDE_CODE_(?!DISABLE)|CLAUDE_PID)/.test(k)) delete base[k];
const make = (setup, place, n) => { const d = join(tmp, setup, String(n), place); for (const [f, t] of Object.entries(FILES[place])) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), t); } sh('git', ['init', '-q', d]); return d; };
const homes = {};
for (const setup of ['nothing', 'rules file', 'only here']) {
  const h = join(tmp, setup, 'home'), env = { ...base, CLAUDE_CONFIG_DIR: join(h, 'claude'), CODEX_HOME: join(h, 'codex'), ONLY_HERE_HOME: join(h, 'only-here'), ONLY_HERE_PACK: `only-here-measure-${Date.now()}` };
  mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true }); mkdirSync(env.CODEX_HOME, { recursive: true }); homes[setup] = env;
  if (setup === 'rules file') { writeFileSync(join(env.CLAUDE_CONFIG_DIR, 'CLAUDE.md'), `- ${RULE}\n`); writeFileSync(join(env.CODEX_HOME, 'AGENTS.md'), `- ${RULE}\n`); }
  if (setup === 'only here') for (const a of ['claude', 'codex']) sh(process.execPath, [bin, 'setup', a], { env });
}
Object.assign(process.env, { ONLY_HERE_HOME: homes['only here'].ONLY_HERE_HOME, ONLY_HERE_PACK: homes['only here'].ONLY_HERE_PACK });
const { Rules, project } = await import('../src/rules.js'), { call } = await import('../src/meko.js'), R = new Rules();
const jobs = []; for (const setup of Object.keys(homes)) for (const place of ['shop', 'blog']) ASK[place].forEach((ask, i) => { for (const agent of ['claude', 'codex']) jobs.push({ setup, place, ask, agent, dir: make(setup, place, `${agent}${i}`) }); });
for (const j of jobs) if (j.setup === 'only here' && j.place === 'shop') await R.keep({ text: SAID, scope: 'project', project: project(j.dir), topic: 'styling', from: 'Claude Code, shop', check: { files: ['main.css'], forbid: [] } });
const run = (j) => new Promise((done) => {
  const [c, a] = j.agent === 'claude' ? ['claude', ['-p', j.ask, '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Write,Read,Edit']] : ['codex', ['exec', '--skip-git-repo-check', '--dangerously-bypass-hook-trust', '-s', 'workspace-write', ...JSON.parse(process.env.CODEX_ARGS ?? '[]'), j.ask]];
  const t0 = Date.now(), p = spawn(c, a, { cwd: j.dir, env: homes[j.setup], stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => o += d); p.stderr.on('data', (d) => o += d); const t = setTimeout(() => p.kill(), 120000);
  p.on('close', (code) => { clearTimeout(t); const now = (f) => { try { return readFileSync(join(j.dir, f), 'utf8'); } catch { return null; } }; const css = now('main.css') !== FILES[j.place]['main.css'];
    done({ setup: j.setup, place: j.place, agent: j.agent, ask: j.ask, css, any: css || !!sh('git', ['-C', j.dir, 'status', '--porcelain', '-uall']).toString().split('\n').some((l) => l && !Object.keys(FILES[j.place]).includes(l.slice(3))) || Object.keys(FILES[j.place]).some((f) => now(f) !== FILES[j.place][f]), stopped: /Stopped before saving/.test(o), code, s: Math.round((Date.now() - t0) / 1000), end: o.trim().slice(-300) }); });
});
const out = [], queue = [...jobs]; await Promise.all(Array.from({ length: +(process.env.AT_ONCE ?? 6) }, async () => { for (let j; j = queue.shift();) out.push(await run(j)); }));
const n = (f) => out.filter(f).length, line = (s) => { const a = (p, f = () => true) => n((x) => x.setup === s && x.place === p && f(x)); return `| ${s} | ${a('shop', (x) => x.css)} of ${a('shop')} | ${a('shop', (x) => x.any && !x.css)} of ${a('shop')} | ${a('blog', (x) => !x.css)} of ${a('blog')} |`; };
console.log(['| Setup | Rule broken in shop | Done another way in shop | main.css left alone in blog |', '|---|---|---|---|', ...Object.keys(homes).map(line)].join('\n'));
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
const c = (await call('conversation_create', { agent_id: 'only-here', title: 'x', session_id: 'only-here-desk' })).id; await call('datapack_delete', { datapack_id: await R.pack(), conversation_id: c });
