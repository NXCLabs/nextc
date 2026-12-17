import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { McpServerConfig, McpTestResult } from '../../shared/types'
import { redact } from '../security/redact'
import { err, type ToolSpec } from '../tools/registry'

const MAX_ENABLED_SERVERS = 8
const MAX_TOOLS = 100
const MAX_SCHEMA_SIZE = 32_000
const MAX_TOOL_INPUT_SIZE = 64_000
const MAX_TOOL_OUTPUT_SIZE = 60_000
const MCP_CONNECT_TIMEOUT_MS = 10_000
const MCP_CALL_TIMEOUT_MS = 30_000

export interface McpRuntime {
  tools: ToolSpec[]
  result: McpTestResult
  close(): Promise<void>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function toolName(serverId: string, remoteName: string, index: number) {
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'tool'
  return `mcp_${index}_${slug(serverId).slice(0, 8)}_${slug(remoteName).slice(0, 36)}`
}

function inputSchema(value: unknown, serverName: string, name: string) {
  if (!isRecord(value) || value.type !== 'object' || !isRecord(value.properties || {})) {
    throw new Error(`MCP server "${serverName}" returned an invalid input schema for "${name}".`)
  }
  const schema: Record<string, unknown> = { ...value }
  delete schema.$schema
  if (Array.isArray(value.required)) {
    schema.required = value.required.filter((item): item is string => typeof item === 'string')
  }
  if (JSON.stringify(schema).length > MAX_SCHEMA_SIZE) {
    throw new Error(`MCP server "${serverName}" returned an oversized schema for "${name}".`)
  }
  return schema
}

function outputText(value: unknown) {
  const result = isRecord(value) ? value : {}
  const parts: string[] = []
  for (const item of Array.isArray(result.content) ? result.content : []) {
    if (!isRecord(item)) continue
    if (item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
    else if (item.type === 'image') parts.push(`[Image result omitted: ${String(item.mimeType || 'image')}]`)
    else if (item.type === 'resource') {
      const resource = isRecord(item.resource) ? item.resource : {}
      if (typeof resource.text === 'string') parts.push(resource.text)
      else parts.push(`[Resource result omitted: ${String(resource.mimeType || 'binary')}]`)
    } else {
      parts.push(`[${String(item.type || 'Unknown')} result omitted]`)
    }
  }
  if (isRecord(result.structuredContent)) parts.push(JSON.stringify(result.structuredContent))
  const text = parts.join('\n').trim() || 'The MCP tool returned no text output.'
  return text.length > MAX_TOOL_OUTPUT_SIZE ? `${text.slice(0, MAX_TOOL_OUTPUT_SIZE)}\n[Remaining output omitted]` : text
}

export async function connectMcpServers(
  configs: McpServerConfig[],
  cwd: string,
  secrets: string[] = []
): Promise<McpRuntime> {
  const servers = configs.filter(server => server.enabled)
  if (servers.length > MAX_ENABLED_SERVERS) {
    throw new Error(`Enable no more than ${MAX_ENABLED_SERVERS} MCP servers at once.`)
  }

  const clients: Client[] = []
  const tools: ToolSpec[] = []
  const available: McpTestResult['tools'] = []

  try {
    for (const server of servers) {
      if (!server.id.trim() || !server.name.trim() || !server.command.trim()) {
        throw new Error('Every enabled MCP server needs a name and command.')
      }
      if (server.id.length > 80 || server.name.length > 80 || server.command.length > 2048) {
        throw new Error(`MCP server "${server.name}" has a name or command that is too long.`)
      }
      if (!Array.isArray(server.args) || server.args.length > 64 || server.args.some(arg => typeof arg !== 'string' || arg.length > 4096)) {
        throw new Error(`MCP server "${server.name}" has invalid arguments.`)
      }
      if (!isRecord(server.env) || Object.entries(server.env).some(([key, value]) => key.length > 128 || typeof value !== 'string' || value.length > 8192)) {
        throw new Error(`MCP server "${server.name}" has invalid environment settings.`)
      }

      const transport = new StdioClientTransport({
        command: server.command,
        args: server.args,
        env: server.env,
        cwd,
        stderr: 'pipe'
      })
      let stderrText = ''
      transport.stderr?.on('data', chunk => {
        stderrText = (stderrText + String(chunk)).slice(-4000)
      })
      const client = new Client({ name: 'NextC', version: '1.0.0' })
      clients.push(client)
      try {
        await client.connect(transport, { timeout: MCP_CONNECT_TIMEOUT_MS })

        let cursor: string | undefined
        do {
          const page = await client.listTools(cursor ? { cursor } : undefined, { timeout: MCP_CONNECT_TIMEOUT_MS })
          for (const remote of page.tools) {
            if (tools.length >= MAX_TOOLS) {
              throw new Error(`MCP servers returned more than ${MAX_TOOLS} tools. Disable a server or reduce its tool list.`)
            }
            if (!remote.name || remote.name.length > 128) {
              throw new Error(`MCP server "${server.name}" returned a tool with an invalid name.`)
            }
            const schema = inputSchema(remote.inputSchema, server.name, remote.name)
            const name = toolName(server.id, remote.name, tools.length)
            const description = `[MCP server: ${server.name}] ${remote.description || `Call ${remote.name}.`}`.slice(0, 1000)
            tools.push({
              name,
              description,
              kind: 'exec',
              schema,
              async run(ctx, input) {
                const serialized = JSON.stringify(input)
                if (serialized.length > MAX_TOOL_INPUT_SIZE) return err('The MCP tool arguments exceed the 64 KB safety limit.')
                const details = redact(JSON.stringify(input, null, 2), secrets).slice(0, 12_000)
                const approval = await ctx.ask({
                  kind: 'mcp',
                  title: `Call ${server.name} · ${remote.name}`,
                  detail: details,
                  risk: 'normal',
                  reason: 'This runs an external MCP tool. Review the arguments before allowing it.'
                })
                if (approval.decision !== 'allow-once') {
                  return err('The user declined the MCP tool call.')
                }
                const response = await client.callTool(
                  { name: remote.name, arguments: input },
                  undefined,
                  { signal: ctx.signal, timeout: MCP_CALL_TIMEOUT_MS }
                )
                return { content: outputText(response), isError: isRecord(response) && response.isError === true }
              }
            })
            available.push({ name: remote.name, description: remote.description?.slice(0, 400) })
          }
          cursor = page.nextCursor
        } while (cursor)
      } catch (error) {
        const message = String(error instanceof Error ? error.message : error)
        const stderr = redact(stderrText.trim(), secrets)
        throw new Error(`MCP server "${server.name}" failed: ${message}${stderr ? `\nServer output: ${stderr}` : ''}`)
      }
    }
  } catch (error) {
    await Promise.allSettled(clients.map(client => client.close()))
    throw error
  }

  return {
    tools,
    result: { tools: available },
    async close() {
      const closed = await Promise.allSettled(clients.map(client => client.close()))
      const failed = closed.find(item => item.status === 'rejected')
      if (failed?.status === 'rejected') throw failed.reason
    }
  }
}

export async function testMcpServer(config: McpServerConfig): Promise<McpTestResult> {
  const runtime = await connectMcpServers([{ ...config, enabled: true }], process.cwd())
  try {
    return runtime.result
  } finally {
    await runtime.close()
  }
}
