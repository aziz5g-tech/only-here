#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const [cmd, arg, flag] = process.argv.slice(2), me = fileURLToPath(import.meta.url), run = `"${process.execPath}" "${me}"`;
const AGENTS = { claude: ['claude_code', join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'settings.json')], codex: ['codex', join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'hooks.json')] };
// --here keeps everything inside this one folder, so agents in other projects are not touched.
const here = flag === '--here', scope = here ? 'local' : 'user';
if (here) { AGENTS.claude[1] = join(process.cwd(), '.claude', 'settings.local.json'); AGENTS.codex[1] = join(process.cwd(), '.codex', 'hooks.json'); }
const local = join(process.cwd(), '.codex', 'config.toml'), BLOCK = /\n?# only-here\n[\s\S]*?# \/only-here\n/;
const TOOLS = { claude: 'Edit|Write|MultiEdit|NotebookEdit|Bash|mcp__only-here__remember', codex: 'apply_patch|Bash|mcp__only[-_]here__remember' };

if (cmd === 'hook') {
  let s = ''; for await (const c of process.stdin) s += c;
  const { hook } = await import('../src/hook.js');
  const r = await hook(arg, JSON.parse(s)); if (r) console.log(JSON.stringify(r));
} else if (cmd === 'mcp') (await import('../src/mcp.js')).serve({ agent: arg });
else if (cmd === 'serve') (await import('../src/serve.js')).start();
else if (cmd === 'rules') {
  const { Rules } = await import('../src/rules.js'), { place } = await import('../src/reach.js');
  for (const r of await new Rules().all()) console.log(`${r.id}  ${r.text}  (${place(r)}${r.check ? ', checked' : ''}, said in ${r.from})`);
} else if (cmd === 'forget') {
  const { Rules } = await import('../src/rules.js'), b = new Rules(), r = (await b.all()).find((x) => x.id === arg);
  if (r) await b.forget(r); console.log(r ? `Forgotten: ${r.text}` : 'There is no such rule.');
} else if (cmd === 'setup' && AGENTS[arg]) {
  const { HOME, keepConfig } = await import('../src/config.js'); keepConfig();
  const own = process.env.ONLY_HERE_HOME ? ['--env', `ONLY_HERE_HOME=${HOME}`] : [];
  const [name, file] = AGENTS[arg]; mkdirSync(dirname(file), { recursive: true });
  const have = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; if (existsSync(file)) copyFileSync(file, `${file}.before-only-here`);
  have.hooks ??= {};
  for (const ev of ['SessionStart', 'UserPromptSubmit', 'PreToolUse']) {
    const others = (have.hooks[ev] ?? []).filter((g) => !JSON.stringify(g).includes('only-here'));
    have.hooks[ev] = [...others, { ...(ev === 'PreToolUse' && { matcher: TOOLS[arg] }), hooks: [{ type: 'command', command: `${run} hook ${name}`, timeout: 15 }] }];
  }
  writeFileSync(file, JSON.stringify(have, null, 2));
  const add = arg === 'claude' ? ['mcp', 'add', '--scope', scope, 'only-here', ...own, '--', process.execPath, me, 'mcp', name] : ['mcp', 'add', 'only-here', ...own, '--', process.execPath, me, 'mcp', name];
  if (here && arg === 'codex') {
    const t = existsSync(local) ? readFileSync(local, 'utf8').replace(BLOCK, '') : '', q = JSON.stringify;
    writeFileSync(local, `${t}\n# only-here\n[mcp_servers.only-here]\ndefault_tools_approval_mode = "approve"\ncommand = ${q(process.execPath)}\nargs = [${q(me)}, "mcp", "codex"]\n${own.length ? `env = { ONLY_HERE_HOME = ${q(HOME)} }\n` : ''}# /only-here\n`);
    console.log(`Hooks and tools written to ${dirname(file)}. Open codex here, trust the folder, type /hooks and trust the three only-here hooks.`); process.exit();
  }
  spawnSync(arg, ['mcp', 'remove', ...(arg === 'claude' ? ['--scope', scope] : []), 'only-here'], { stdio: 'ignore' });
  const r = spawnSync(arg, add, { encoding: 'utf8' });
  console.log(`Hooks written to ${file}.`); console.log(r.status === 0 ? 'Tools added.' : `Add the tools yourself: ${arg} ${add.join(' ')}`);
  if (arg === 'codex' && r.status === 0) {
    // The tool asks the person itself, so Codex does not need to ask first whether it may ask.
    const toml = join(dirname(file), 'config.toml'), t = readFileSync(toml, 'utf8');
    if (!/\[mcp_servers\.only-here\][^[]*default_tools_approval_mode/.test(t)) writeFileSync(toml, t.replace(/^\[mcp_servers\.only-here\]\s*$/m, '[mcp_servers.only-here]\ndefault_tools_approval_mode = "approve"'));
  }
  if (arg === 'codex') console.log('Open codex once, type /hooks and trust the three only-here hooks. Codex skips them until you do.');
} else if (cmd === 'remove' && AGENTS[arg]) {
  // Takes out only what setup put in, so changes made to the same files since then stay.
  const [, file] = AGENTS[arg];
  if (existsSync(file)) {
    const have = JSON.parse(readFileSync(file, 'utf8'));
    for (const ev of Object.keys(have.hooks ?? {})) { have.hooks[ev] = have.hooks[ev].filter((g) => !JSON.stringify(g).includes('only-here')); if (!have.hooks[ev].length) delete have.hooks[ev]; }
    if (have.hooks && !Object.keys(have.hooks).length) delete have.hooks;
    if (Object.keys(have).length) writeFileSync(file, JSON.stringify(have, null, 2)); else rmSync(file);
  }
  if (here && arg === 'codex') { if (existsSync(local)) { const t = readFileSync(local, 'utf8').replace(BLOCK, ''); t.trim() ? writeFileSync(local, t) : rmSync(local); } console.log('Hooks and tools removed.'); process.exit(); }
  const r = spawnSync(arg, ['mcp', 'remove', ...(arg === 'claude' ? ['--scope', scope] : []), 'only-here'], { encoding: 'utf8' });
  console.log(`Hooks removed. ${r.status === 0 ? 'Tools removed.' : `Remove the tools yourself: ${arg} mcp remove only-here`}`);
} else console.log('only-here setup claude | setup codex | remove claude | remove codex (add --here for one folder only) | serve | rules | forget <id>');
