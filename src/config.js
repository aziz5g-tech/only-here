// Agents start their tools with a stripped environment, so setup writes the address down where every part finds it.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
export const HOME = process.env.ONLY_HERE_HOME ?? join(homedir(), '.only-here');
const FILE = join(HOME, 'config.json'), KEYS = ['MEKO_MCP_URL', 'MEKO_TOKEN', 'MEKO_DATAPACK', 'ONLY_HERE_PACK'];
let kept = {}; try { kept = JSON.parse(readFileSync(FILE, 'utf8')); } catch {}
export const get = (k) => process.env[k] ?? kept[k];
export function keepConfig() {
  const c = Object.fromEntries(KEYS.map((k) => [k, get(k)]).filter(([, v]) => v)); if (!Object.keys(c).length) return;
  mkdirSync(HOME, { recursive: true }); writeFileSync(FILE, JSON.stringify(c, null, 2), { mode: 0o600 }); chmodSync(FILE, 0o600);
}
