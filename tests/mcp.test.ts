import assert from 'node:assert/strict'
import os from 'node:os'
import { connectMcpServers } from '../src/main/mcp'
import type { McpServerConfig } from '../src/shared/types'
import type { ToolContext } from '../src/main/tools/registry'

const serverScript = `
let buffer = '';
let calls = 0;
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  for (;;) {
    const end = buffer.indexOf('\\n');
    if (end < 0) break;
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    if (!line) continue;
    const request = JSON.parse(line);
    if (request.id === undefined) continue;
    let result;
    if (request.method === 'initialize') {
      result = { protocolVersion: request.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'test-mcp', version: '1' } };
    } else if (request.method === 'tools/list') {
      result = { tools: [{ name: 'echo', description: 'Echo a message', inputSchema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] } }] };
    } else if (request.method === 'tools/call') {
      calls += 1;
      result = { content: [{ type: 'text', text: 'Call ' + calls + ': ' + request.params.arguments.message }] };
    } else {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Method not found' } }) + '\\n');
      continue;
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\\n');
  }
});
`

async function main() {
  const config: McpServerConfig = {
    id: 'test-server',
    name: 'Test server',
    command: process.execPath,
    args: ['-e', serverScript],
    env: {},
    enabled: true
  }
  const runtime = await connectMcpServers([config], os.tmpdir())
  try {
    assert.equal(runtime.result.tools.length, 1)
    assert.equal(runtime.result.tools[0].name, 'echo')
    assert.equal(runtime.tools.length, 1)
    assert.equal(runtime.tools[0].schema.additionalProperties, undefined)

    let decision: 'allow-once' | 'allow-session' = 'allow-session'
    const approvals: { kind: string; title: string }[] = []
    const ctx = {
      signal: new AbortController().signal,
      ask: async (request: { kind: string; title: string }) => {
        approvals.push(request)
        return { decision }
      }
    } as unknown as ToolContext
    const tool = runtime.tools[0]

    const refused = await tool.run(ctx, { message: 'hello' })
    assert.equal(refused.isError, true)
    assert.match(refused.content, /declined/)
    assert.equal(approvals[0].kind, 'mcp')

    const oversized = await tool.run(ctx, { message: 'x'.repeat(65_000) })
    assert.equal(oversized.isError, true)
    assert.match(oversized.content, /64 KB/)
    assert.equal(approvals.length, 1)

    decision = 'allow-once'
    const allowed = await tool.run(ctx, { message: 'hello' })
    assert.equal(allowed.isError, false)
    assert.equal(allowed.content, 'Call 1: hello')
    assert.equal(approvals.length, 2)
    console.log('  ✓ MCP tools are listed and require a one-time approval for every call')
  } finally {
    await runtime.close()
  }
}

main().catch(error => {
  console.error('\nFAILED:', error)
  process.exitCode = 1
})
