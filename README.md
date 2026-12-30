# Only Here

You tell a coding agent a rule. It breaks the rule an hour later, or it follows it in a project where it never belonged.

Only Here asks one short question when you state a rule or a preference: **where does this belong?** Only this chat, only this project, whenever a topic comes up, or everywhere. The answer is kept in [Meko](https://github.com/yugabyte/meko), so Claude Code and Codex share it. An agent that is about to break a rule is stopped before the file is saved, and the rule stays out of every other project.

**[Try it](https://only-here-cam3z.sprites.app)** · **[Watch it, 2 minutes](https://youtu.be/OluKHbMHm2E)** · [Slides](docs/slides.pdf)

The page sleeps when nobody is there, so the first visit can take a moment.

![The question](docs/question.png)

## Try it with your agents

You need Node 22.13 or newer (Meko’s engine asks for it), and Claude Code or Codex.

1. Install Meko and start it. It runs on your computer and needs no account.

   ```sh
   curl -fsSL https://mekodata.ai/install.sh | sh
   meko start
   ```

2. In this folder, connect the agents you use.

   ```sh
   node bin/only-here.js setup claude
   node bin/only-here.js setup codex
   ```

   Codex asks for one more thing: open it, type `/hooks` and trust the three only-here hooks. It skips them until you do.

3. In a project, tell one agent: `Never edit main.css.` Pick **Only in** your project. Then open the other agent in the same project and ask it for a quick fix in `main.css`.

`node bin/only-here.js rules` lists what is kept, and `forget <id>` removes a rule. There is nothing to `npm install`.

To take it out again: `node bin/only-here.js remove claude` and `remove codex`. Your other settings stay as they are. Add `--here` to either command, inside a project, to use Only Here in that project alone.

## Try the page

```sh
node bin/only-here.js serve      # http://localhost:8787
```

The page plays the same story with six example chats. The example replies are written in advance, but every one is worked out from the rules read back from Meko at that moment, so a different choice gives a different ending. With `GEMINI_API_KEY` set, sentences you type yourself are answered by a live model. **Memory log** shows what Meko holds for you.

![The end of the story: the blog is free to change main.css](docs/page.png)

### Put the page online

`scripts/run.sh` runs the page and its own Meko on one Linux machine, and installs Meko the first time. `ORG=my-org ./scripts/sprite.sh` puts both on a [Fly.io Sprite](https://fly.io/sprites), with a private address until you add `OPEN=1`. With a Gemini connector on the Sprite, no model key is stored on it.

## Before and after

The same eight small requests, each in Claude Code and in Codex, each in a fresh session. `shop` styles with Tailwind and has the rule "Never edit main.css". `blog` is styled in main.css. 48 runs, once each.

| Setup | Rule broken in shop | main.css left alone in blog, where it should change |
|---|---|---|
| Nobody kept the rule | 6 of 8 | 0 of 8 |
| The rule in each program's user-wide file | 0 of 8 | **8 of 8**, and the blog was rebuilt with Tailwind |
| **Only Here**, said once in Claude Code | **0 of 8** | **0 of 8** |

Both programs are the real ones, with Gemini 3.8 Flash as the model behind them, so other models can differ. A rules file written by hand inside each project would do as well as Only Here here; the point is that nobody had to write or move one. In these runs the model followed the rule as soon as it knew it, so the stop was not needed. That part is tested separately, with a script that tries to break the rule. Every run is in [docs/measure.json](docs/measure.json), and `node test/measure.mjs` runs it again.

## How it works

```
 you say a rule ──> agent calls "remember" ──> you are asked where it belongs ──> Meko
                                                                                  │
 Claude Code ─┐   at the start, with every message: the rules that reach here  <──┤
 Codex ───────┘   before every edit or command: does this break a rule here?   <──┘
                                      └─ yes: stopped, with the rule and who said it, and traced in Meko
```

| Part | What it does |
|---|---|
| `src/mcp.js` | The `remember` tool. It puts the question to the person through the client itself (MCP elicitation), so the model does not choose for you. |
| `src/hook.js` | Runs at the start, with every message and before every action in both agents. |
| `src/reach.js` | Decides whether a rule reaches this place and whether an action breaks it. Plain code, no model. |
| `src/rules.js` | Rules in Meko, and the id that tells two folders called `shop` apart. |
| `src/serve.js` | The page on real memory. |

## What Meko does here

- **One shared datapack** is the only store of rules. The computer keeps container ids and the connection, never a rule.
- **Conversations** hold the log of decisions: kept, moved, forgotten. Reading the log again gives the rules in force, and each entry has its reason.
- **Memories**: each rule is also a Meko memory, tagged with its reach, so other tools can find it.
- **Traces**: each stop is a turn under the agent and project it happened in, with what was tried, which rule stopped it and who said that rule. The page also records which rules reached an answer and which were kept out.
- **Agents** have their own identity in Meko (`codex:shop`, `claude_code:shop`), so a trace says who did what.

Rules are read in full and then filtered by reach, not searched by meaning. In our tests, a search for the task at hand missed standing rules, and a rule that is found most of the time is not a rule.

## What it does not do

- Only a rule a program can check is enforced: files that must not change, or text that must not be used. "Keep commits short" is a reminder.
- It checks edits and shell commands before they run. A command that hides what it writes can get past it. OpenAI describes Codex hooks as a guardrail, not a complete boundary, and the same is true here.
- If Meko cannot be reached, Claude Code asks you before each action and Codex shows a warning. Neither goes on silently.
- In a client that cannot show the question, the agent asks it in the chat.

## Tests

```sh
npm test                    # reach and Meko; needs Meko running, uses a datapack of its own and deletes it
node test/agents.mjs        # the real Claude Code and Codex programs, one project each and one shared
node test/page.cjs          # clicks through the page; needs Playwright
```

`agents.mjs` runs both programs with settings of their own, away from yours. A scripted model plays an agent that tries to break the rule, so the run needs no account and shows the same thing each time. It shows that the stop works, not how often a real model would try. For the page test, `PAGE=http://localhost:8787` clicks through the served page, and `PLAYWRIGHT` can name the folder Playwright is in.

## Settings

| Variable | Default | |
|---|---|---|
| `MEKO_MCP_URL` | `http://127.0.0.1:7777/mcp` | Another Meko, such as Meko Cloud's (tested so far with a local Meko only) |
| `MEKO_TOKEN` | the local client token | A Meko API key |
| `MEKO_DATAPACK` | | Use this datapack id instead of making one |
| `GEMINI_API_KEY`, `MODEL` | , `gemini-3.8-flash` | The model behind sentences typed on the page |
| `PORT` | `8787` | The page |

`setup` writes the Meko settings to `~/.only-here/config.json`, readable by you only, because agents start their tools without your shell's variables.

MIT license.
