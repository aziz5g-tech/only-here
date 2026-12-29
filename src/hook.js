// What Claude Code and Codex run by themselves: at the start, with every message, and before every action.
import { project, Rules } from './rules.js';
import { about, action, breaks, place, reaches } from './reach.js';

const line = (r) => `- ${r.text} (${place(r)})`;
const TELL = `When the user states a lasting preference or rule, or corrects you in a way that should hold later, call the "remember" tool of the only-here server with it (search your tools for "only-here remember" if you do not see it). The tool asks the user where it belongs, so never choose for them and never save it anywhere else.`;
const out = (hookEventName, more) => ({ hookSpecificOutput: { hookEventName, ...more } });

export async function hook(agent, e, rules = new Rules()) {
  const ev = e.hook_event_name, here = { project: project(e.cwd ?? process.cwd()), chat: e.session_id }, tool = e.tool_name ?? '';
  if (ev === 'PreToolUse' && /only[-_]here.*remember$/.test(tool)) {
    // The tool cannot know which chat it is in, so the hook tells it. The person is asked by the tool itself.
    return out(ev, { permissionDecision: 'allow', updatedInput: { ...e.tool_input, chat: e.session_id, folder: e.cwd } });
  }
  if (ev === 'PreToolUse' && /only[-_]here/.test(tool)) return null;
  let all;
  try { all = await rules.all(); } catch (x) {
    const msg = `Only Here could not reach Meko, so your rules were not checked (${x.message}).`;
    // Claude Code can put the choice to the person. Codex has no such answer, so it only warns.
    if (ev === 'PreToolUse' && agent === 'claude_code') return out(ev, { permissionDecision: 'ask', permissionDecisionReason: msg });
    return { systemMessage: msg };
  }
  if (ev === 'SessionStart' || ev === 'UserPromptSubmit') {
    const mine = all.filter((r) => reaches(r, { ...here, text: e.prompt ?? '' }));
    return out(ev, { additionalContext: `${mine.length ? `The user's rules that apply here:\n${mine.map(line).join('\n')}\n` : ''}${TELL}` });
  }
  if (ev !== 'PreToolUse') return null;
  const a = action(tool, e.tool_input);
  for (const r of all) {
    // A topic rule with a check counts as on topic when the action itself is what the rule is about.
    const on = r.scope === 'topic' ? !!r.check || about(r, `${a.files.join(' ')} ${a.command}`) : reaches(r, here);
    const why = on && breaks(r, a); if (!why) continue;
    await rules.trace({ agent, here, chat: here.chat, tried: `${tool}: ${a.files.join(', ') || a.command}`.slice(0, 500), verdict: 'stopped', rule: r, why }).catch(() => {});
    return out(ev, { permissionDecision: 'deny', permissionDecisionReason: `Stopped before saving. The user's rule: "${r.text}" (${place(r)}, said in ${r.from}). ${why[0].toUpperCase()}${why.slice(1)}. Do it another way that keeps the rule, or ask the user.` });
  }
  return null;
}
