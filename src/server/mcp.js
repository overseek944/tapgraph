// @ts-check
/**
 * `tapgraph mcp`: a minimal MCP server over stdio (newline-delimited JSON-RPC 2.0) that lets an
 * AI agent such as Claude Code follow a tester's live session through `tapgraph serve`.
 * No SDK dependency on purpose; the protocol surface used here is tiny (initialize, tools/list, tools/call).
 */
import { createInterface } from 'node:readline';

export const TOOLS = [
  {
    name: 'live',
    description: 'What the tester is looking at right now: current screen, every touch point on it with its test status (done by tester / tested before / crawler only / never), journeys and risky sequences in progress, the last action and its requests, any error that just happened, and which source files implement this screen.',
    inputSchema: { type: 'object', properties: { session: { type: 'string', description: 'a session id from `team`; default: the tester who acted last' } } },
    call: (api, a) => api('/live' + (a.session ? `?session=${encodeURIComponent(a.session)}` : '')),
  },
  {
    name: 'wait_for_activity',
    description: 'Block until the tester does something new (or the timeout passes), then return the same as `live`. Pass the `seq` from your previous result as `since`. Call this in a loop to follow the session.',
    inputSchema: { type: 'object', properties: { since: { type: 'number' }, timeout_seconds: { type: 'number', description: '1-50, default 25' } } },
    call: (api, a) => api(`/wait?since=${Number(a.since) || 0}&timeout=${Number(a.timeout_seconds) || 25}${a.session ? `&session=${encodeURIComponent(a.session)}` : ''}`),
  },
  {
    name: 'history',
    description: 'The last n actions of the live session in order: action, from screen, to screen, requests fired, failures.',
    inputSchema: { type: 'object', properties: { n: { type: 'number' } } },
    call: (api, a) => api(`/history?n=${Number(a.n) || 20}`),
  },
  {
    name: 'gaps',
    description: 'Whole-app view: what the code model says exists versus what testers have covered. Open journeys and risky sequences, screens nobody has reached, screens seen at runtime that the model does not know.',
    inputSchema: { type: 'object', properties: {} },
    call: (api) => api('/gaps'),
  },
  {
    name: 'next',
    description: 'Where the tester could go next from where they are: the nearest places with untested touch points, things to try or combinations, and the journeys and risky sequences nobody has finished, each with the steps to get there (recorded routes first; routes that only the code suggests are marked fromCode). Use it to pick ONE suggestion for a hint.',
    inputSchema: { type: 'object', properties: { n: { type: 'number', description: 'how many of each, default 5' } } },
    call: (api, a) => api(`/next?n=${Number(a.n) || 5}${a.session ? `&session=${encodeURIComponent(a.session)}` : ''}`),
  },
  {
    name: 'team',
    description: 'Everyone testing right now: tester, role, the screen they are on, how many actions, how long idle. Use the ids with `live`, `next` and `hint` when more than one person is testing.',
    inputSchema: { type: 'object', properties: {} },
    call: (api) => api('/team'),
  },
  {
    name: 'hint',
    description: 'Show a short message to the tester in their side panel. Use it for one concrete suggestion at a time: what to try next and what to watch for, or a request (for example: "please sign in as an admin, I cannot see credentials"). Max 600 characters. Do not repeat what the panel already shows.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, session: { type: 'string', description: 'send it to one tester only (a session id from `team`); default: everyone' } }, required: ['text'] },
    call: (api, a) => api('/hints', { text: a.text, session: a.session }),
  },
];

/** @param {{server?:string, token?:string, input?:NodeJS.ReadableStream, output?:NodeJS.WritableStream}} opts */
export function runMcp(opts = {}) {
  const base = (opts.server || 'http://127.0.0.1:7717').replace(/\/$/, '');
  const out = opts.output || process.stdout;
  const auth = opts.token ? { 'x-tapgraph-token': opts.token } : {};
  const api = async (path, post) => {
    const res = await fetch(base + path, post ? { method: 'POST', headers: { 'content-type': 'application/json', ...auth }, body: JSON.stringify(post) } : { headers: auth });
    return res.json();
  };
  const reply = (id, result, error) => out.write(JSON.stringify(error ? { jsonrpc: '2.0', id, error } : { jsonrpc: '2.0', id, result }) + '\n');

  const rl = createInterface({ input: opts.input || process.stdin });
  rl.on('line', async (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const { id, method, params } = msg;
    if (id === undefined) return; // notification
    if (method === 'initialize') return reply(id, { protocolVersion: params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'tapgraph', version: '0.7.0' } });
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: TOOLS.map(({ call, ...t }) => t) });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return reply(id, null, { code: -32602, message: 'unknown tool ' + params?.name });
      try {
        const data = await tool.call(api, params.arguments || {});
        return reply(id, { content: [{ type: 'text', text: JSON.stringify(data, null, 1) }] });
      } catch (e) {
        return reply(id, { isError: true, content: [{ type: 'text', text: `Cannot reach the TapGraph hub at ${base}. Start it with: npx tapgraph serve --map graph.json --model expected-model.json  (${e.message})` }] });
      }
    }
    reply(id, null, { code: -32601, message: 'method not found: ' + method });
  });
  return rl;
}
