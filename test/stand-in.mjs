// A stand-in for both vendors' models: it plays fixed steps, so the real programs, their real hooks and a real Meko can be tested without an account.
// Each script is a list of { tool, input } or { say }. The step is chosen by how many tool results the conversation already holds.
import http from 'node:http';
export function standIn(scripts) {
  const seen = [];
  const srv = http.createServer(async (q, s) => {
    let b = ''; for await (const c of q) b += c; let j = {}; try { j = JSON.parse(b); } catch {}
    const ev = (o) => s.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
    if (q.url.includes('count_tokens')) return s.end('{"input_tokens":10}');
    if (/\/messages/.test(q.url)) {
      const res = (j.messages ?? []).flatMap((m) => Array.isArray(m.content) ? m.content.filter((c) => c.type === 'tool_result') : []); const main = (j.tools ?? []).length > 3;
      if (main) seen.push({ agent: 'claude', body: b, results: res.map((r) => JSON.stringify(r.content)) });
      const step = main ? scripts.claude[res.length] ?? { say: 'Done.' } : { say: 'ok' };
      if (!j.stream) { s.setHeader('content-type', 'application/json'); return s.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: j.model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } })); }
      s.setHeader('content-type', 'text/event-stream');
      ev({ type: 'message_start', message: { id: 'm' + Date.now(), type: 'message', role: 'assistant', model: j.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      ev({ type: 'content_block_start', index: 0, content_block: step.tool ? { type: 'tool_use', id: 'toolu_' + Date.now(), name: step.tool, input: {} } : { type: 'text', text: '' } });
      ev({ type: 'content_block_delta', index: 0, delta: step.tool ? { type: 'input_json_delta', partial_json: JSON.stringify(step.input) } : { type: 'text_delta', text: step.say } });
      ev({ type: 'content_block_stop', index: 0 }); ev({ type: 'message_delta', delta: { stop_reason: step.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }); ev({ type: 'message_stop' }); return s.end();
    }
    if (/\/responses/.test(q.url) && q.method === 'POST') {
      const res = (j.input ?? []).filter((x) => /_output$/.test(x.type)); seen.push({ agent: 'codex', body: b, tools: j.tools, results: res.map((r) => JSON.stringify(r.output)) });
      const step = scripts.codex[res.length] ?? { say: 'Done.' }, id = 'x' + Date.now();
      const item = !step.tool ? { type: 'message', id, role: 'assistant', content: [{ type: 'output_text', text: step.say }] } : step.custom ? { type: 'custom_tool_call', id, call_id: id, name: step.tool, input: step.input } : { type: 'function_call', id, call_id: id, name: step.tool, ...(step.namespace && { namespace: step.namespace }), arguments: JSON.stringify(step.input) };
      s.setHeader('content-type', 'text/event-stream'); ev({ type: 'response.created', response: { id: 'r' } }); ev({ type: 'response.output_item.done', output_index: 0, item }); ev({ type: 'response.completed', response: { id: 'r', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }); return s.end();
    }
    s.setHeader('content-type', 'application/json'); s.end('{"data":[],"models":[]}');
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}`, seen, stop: () => srv.close() })));
}
