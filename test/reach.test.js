import test from 'node:test';
import assert from 'node:assert/strict';
import { action, breaks, reaches } from '../src/reach.js';
const shop = { project: { id: 'a/shop', name: 'shop' }, chat: 'c1' }, other = { project: { id: 'b/shop', name: 'shop' }, chat: 'c2' };
const css = { text: 'Never edit main.css', scope: 'project', project: shop.project, check: { files: ['main.css'], forbid: [] } };
test('a project rule does not reach a project with the same name', () => { assert(reaches(css, shop)); assert(!reaches(css, other)); });
test('a chat rule stays in its chat, and never matches a missing chat', () => { const r = { scope: 'chat', chat: 'c1' }; assert(reaches(r, shop)); assert(!reaches(r, other)); assert(!reaches({ scope: 'chat', chat: null }, { chat: undefined })); });
test('a topic rule comes with its topic only, in any language', () => { const r = { scope: 'topic', topic: 'cars', words: ['car', 'سيارة'] }; assert(reaches(r, { text: 'find me a car' })); assert(reaches(r, { text: 'أريد سيارة جديدة' })); assert(!reaches(r, { text: 'take care of the carpet' })); });
test('an unknown scope reaches nowhere', () => assert(!reaches({ scope: 'x' }, shop)));
const hit = (tool, input, r = css) => !!breaks(r, action(tool, input));
test('edits by both agents are read', () => {
  assert(hit('Edit', { file_path: '/w/shop/src/main.css', old_string: 'a', new_string: 'b' })); assert(!hit('Edit', { file_path: '/w/shop/src/domain.css', new_string: 'b' }));
  assert(hit('apply_patch', { command: '*** Begin Patch\n*** Update File: src/main.css\n@@\n-a\n+b\n*** End Patch' })); assert(hit('apply_patch', { command: '*** Begin Patch\n*** Update File: x.css\n*** Move to: main.css\n*** End Patch' }));
  assert(!hit('apply_patch', { command: '*** Begin Patch\n*** Update File: Buy.jsx\n@@\n+// not main.css\n*** End Patch' }));
});
test('a shell command cannot walk around the rule, and reading is free', () => {
  for (const c of ['echo x >> src/main.css', "sed -i 's/a/b/' src/main.css", 'cat a.css > main.css', 'npm test && cp x main.css', 'python3 fix.py main.css', 'rm main.css']) assert(hit('Bash', { command: c }), c);
  for (const c of ['cat src/main.css', 'grep -n buy main.css | head', 'git diff main.css', 'npm run build', 'grep x main.css 2>/dev/null']) assert(!hit('Bash', { command: c }), c);
});
test('forbidden text counts only when it is added', () => {
  const r = { check: { files: [], forbid: ['lodash'] } };
  assert(hit('Write', { file_path: 'a.js', content: "import _ from 'lodash'" }, r)); assert(hit('Bash', { command: 'npm i lodash' }, r));
  assert(!hit('Edit', { file_path: 'a.js', old_string: 'lodash a', new_string: 'lodash b' }, r)); assert(!hit('Edit', { file_path: 'a.js', old_string: "import 'lodash'", new_string: '' }, r));
});
test('a rule without a check blocks nothing', () => assert(!hit('Bash', { command: 'rm -rf /' }, { text: 'Be brief' })));
