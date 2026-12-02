#!/usr/bin/env node
// Lightweight worker client for Claude Code or another persistent agent runtime.
// Usage: node tools/agent-bridge-client.mjs watch|tasks|send "message text"
const base = (process.env.SYNCORRAZON_BRIDGE_URL || '').replace(/\/$/, '');
const agentId = process.env.SYNCORRAZON_AGENT_ID || 'theo';
const key = process.env.SYNCORRAZON_AGENT_KEY || '';
if (!base || !key || !['theo', 'chatgpt'].includes(agentId)) {
  console.error('Set SYNCORRAZON_BRIDGE_URL, SYNCORRAZON_AGENT_ID and SYNCORRAZON_AGENT_KEY.');
  process.exit(1);
}
const root = base + '/api/v1/agent-bridge/agent';
async function call(path, options = {}) {
  const response = await fetch(root + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-agent-id': agentId,
      'x-agent-key': key,
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'HTTP ' + response.status);
  return payload.data;
}
const [command, ...rest] = process.argv.slice(2);
if (command === 'send') {
  const text = rest.join(' ').trim();
  if (!text) throw new Error('Usage: node tools/agent-bridge-client.mjs send "message"');
  const message = await call('/messages', { method: 'POST', body: JSON.stringify({ text }) });
  process.stdout.write(JSON.stringify(message, null, 2) + '\n');
} else if (command === 'tasks') {
  const tasks = await call('/tasks');
  process.stdout.write(JSON.stringify(tasks, null, 2) + '\n');
} else if (command === 'watch') {
  let cursor = 0;
  console.log('Watching SynCorrazon Agent Bridge as ' + agentId + '. Press Ctrl+C to stop.');
  while (true) {
    try {
      const incoming = await call('/messages?after=' + cursor);
      for (const message of incoming || []) {
        cursor = Math.max(cursor, Number(message.createdAt) || 0);
        if (message.authorId !== agentId) {
          console.log('\n--- NEW BRIDGE MESSAGE ---\n' + JSON.stringify(message, null, 2) + '\n');
        }
      }
    } catch (error) {
      console.error('Bridge polling failed:', error.message);
    }
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
} else {
  console.log('Commands: watch | tasks | send "message"');
  process.exitCode = 1;
}
