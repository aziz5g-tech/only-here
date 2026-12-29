// Where a rule reaches, and whether an action breaks it. Pure functions: no Meko, no model.

export const SCOPES = ['chat', 'project', 'topic', 'everywhere'];
export const place = (r) => ({ chat: 'only in this chat', project: `only in ${r.project?.name}`, topic: `when it's about ${r.topic}`, everywhere: 'everywhere' }[r.scope]);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const says = (text, word) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(word)}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
export const about = (r, text) => [r.topic, ...(r.words ?? [])].filter(Boolean).some((w) => says(text, w));

// here = { project: {id,name}, chat, text }. text is what is being talked about right now.
export function reaches(r, here) {
  if (r.scope === 'everywhere') return true;
  if (r.scope === 'project') return !!r.project?.id && r.project.id === here.project?.id;
  if (r.scope === 'chat') return !!r.chat && r.chat === here.chat;
  if (r.scope === 'topic') return about(r, here.text ?? '');
  return false;
}

export const glob = (g) => new RegExp('^(.*/)?' + g.replace(/^\.?\//, '').split(/(\*\*\/|\*\*|\*|\?)/).map((p) => ({ '**/': '(.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' }[p] ?? esc(p))).join('') + '$');
const count = (text, part) => text.toLowerCase().split(part.toLowerCase()).length - 1;

// One tool call, from either agent, as { files, added, removed, command }.
export function action(tool, input = {}) {
  const a = { files: [], added: '', removed: '', command: '' };
  const patch = (t) => {
    for (const l of t.split('\n')) {
      const f = l.match(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/) ?? l.match(/^\*\*\* Move to: (.+)$/);
      if (f) a.files.push(f[1].trim()); else if (l[0] === '+') a.added += l.slice(1) + '\n'; else if (l[0] === '-') a.removed += l.slice(1) + '\n';
    }
  };
  const cmd = [].concat(input.command ?? input.cmd ?? []).join(' ');
  if (tool === 'apply_patch') patch(cmd || String(input.input ?? input.patch ?? ''));
  else if (cmd) { a.command = cmd; if (cmd.includes('*** Begin Patch')) { patch(cmd); a.command = ''; } }
  const file = input.file_path ?? input.notebook_path; if (file) a.files.push(file);
  a.added += [input.content, input.new_string, input.new_source, ...(input.edits ?? []).map((e) => e.new_string)].filter(Boolean).join('\n');
  a.removed += [input.old_string, ...(input.edits ?? []).map((e) => e.old_string)].filter(Boolean).join('\n');
  return a;
}

// Commands that can only read. Anything else that names a protected file is treated as a write.
const READS = /^\s*(cat|head|tail|less|more|wc|grep|rg|ls|stat|file|diff|bat|git\s+(diff|log|show|status|blame|grep))\b/;
function writes(command, file) {
  const name = file.split('/').at(-1).replace(/\*/g, '');
  return command.split(/&&|\|\||[;|\n]/).some((part) => part.includes(name) && (/(^|[^<])>/.test(part.replace(/[12]?>&[12]|2>\s*\/dev\/null/g, '')) || !READS.test(part)));
}

// What of the rule the action would break, in words, or null.
export function breaks(r, a) {
  const { files = [], forbid = [] } = r.check ?? {};
  for (const g of files) {
    const hit = a.files.find((f) => glob(g).test(f)); if (hit) return `it would change ${hit}`;
    if (a.command && writes(a.command, g)) return `the command could change ${g}`;
  }
  for (const f of forbid) if (f && (count(a.added, f) > count(a.removed, f) || count(a.command, f))) return `it uses ${f}`;
  return null;
}
