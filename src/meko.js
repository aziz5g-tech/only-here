// Meko over its MCP endpoint. Every rule and every trace goes through here; nothing else stores them.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { get } from './config.js';

const url = () => get('MEKO_MCP_URL') ?? 'http://127.0.0.1:7777/mcp';
// A local Meko writes its client token here, so a local setup needs no key at all.
const token = () => get('MEKO_TOKEN') ?? (() => { try { return readFileSync(join(homedir(), '.meko', 'client.token'), 'utf8').trim(); } catch { return ''; } })();
let next = 1;

export async function call(name, args = {}) {
  const res = await fetch(url(), {
    method: 'POST', signal: AbortSignal.timeout(+(process.env.MEKO_TIMEOUT ?? 8000)),
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: next++, method: 'tools/call', params: { name, arguments: args } }),
  });
  if (!res.ok) throw new Error(`Meko ${name}: HTTP ${res.status}`);
  const raw = await res.text();
  const body = JSON.parse(raw.startsWith('{') ? raw : raw.split('\n').filter((l) => l.startsWith('data:')).at(-1).slice(5));
  if (body.error) throw new Error(`Meko ${name}: ${body.error.message}`);
  const text = body.result.structuredContent?.result ?? body.result.content?.[0]?.text;
  let out; try { out = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw new Error(`Meko ${name}: ${text}`); }
  if (out?.error) throw new Error(`Meko ${name}: ${out.error} ${out.detail ?? ''}`);
  return out;
}
