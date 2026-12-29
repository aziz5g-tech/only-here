#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const [cmd, arg] = process.argv.slice(2), me = fileURLToPath(import.meta.url), run = `"${process.execPath}" "${me}"`;
const AGENTS = { claude: ['claude_code', join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'settings.json')], codex: ['codex', join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'hooks.json')] };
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
  const add = arg === 'claude' ? ['mcp', 'add', '--scope', 'user', 'only-here', ...own, '--', process.execPath, me, 'mcp', name] : ['mcp', 'add', 'only-here', ...own, '--', process.execPath, me, 'mcp', name];
  spawnSync(arg, ['mcp', 'remove', ...(arg === 'claude' ? ['--scope', 'user'] : []), 'only-here'], { stdio: 'ignore' });
  const r = spawnSync(arg, add, { encoding: 'utf8' });
  console.log(`Hooks written to ${file}.`); console.log(r.status === 0 ? 'Tools added.' : `Add the tools yourself: ${arg} ${add.join(' ')}`);
  if (arg === 'codex' && r.status === 0) {
    // The tool asks the person itself, so Codex does not need to ask first whether it may ask.
    const toml = join(dirname(file), 'config.toml'), t = readFileSync(toml, 'utf8');
    if (!/\[mcp_servers\.only-here\][^[]*default_tools_approval_mode/.test(t)) writeFileSync(toml, t.replace(/^\[mcp_servers\.only-here\]\s*$/m, '[mcp_servers.only-here]\ndefault_tools_approval_mode = "approve"'));
  }
  if (arg === 'codex') console.log('Open codex once, type /hooks and trust the three only-here hooks. Codex skips them until you do.');
} else console.log('only-here setup claude | setup codex | serve | rules | forget <id>');
