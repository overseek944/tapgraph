// Record of the 2026-12-11 trial. Replace <tapgraph>, <run-dir> and <actual-repo> with real paths before running.
// Minimal MCP client: node mcp-call.mjs <tool> '<json args>'  -> prints the tool's text result
import { spawn } from 'node:child_process';
const [tool, args = '{}'] = process.argv.slice(2);
const p = spawn('node', ['<tapgraph>/bin/tapgraph.js', 'mcp', '--server', 'http://127.0.0.1:7717'], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = ''; const want = new Map();
p.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); want.get(m.id)?.(m); } });
const rpc = (id, method, params) => new Promise((r) => { want.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
await rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'trial', version: '0' } });
p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
const res = await rpc(2, 'tools/call', { name: tool, arguments: JSON.parse(args) });
console.log(res.result.content[0].text);
p.kill();
