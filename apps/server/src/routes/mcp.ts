/**
 * Plan B: the same RedString tools served as a remote-mcp endpoint (Streamable HTTP, stateless).
 * Point VoiceOS at  https://<tunnel>/mcp  (manifest runtime { "kind": "remote-mcp", "url": … } or paste the URL into
 * the Integration Studio). Hooks are not registered here — Plan A (integration/server.ts) is the default path.
 */
import { Hono } from 'hono';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { registerTools } from '../../../../integration/tools';
import { adapterSeen } from './api';

export const mcp = new Hono();

mcp.all('/mcp', async (c) => {
  if (c.req.method !== 'POST') return c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. This endpoint is stateless: POST only.' }, id: null }, 405);
  adapterSeen('remote-mcp');
  const server = new McpServer({ name: 'redstring', version: '0.1.0' });
  registerTools(server, {
    apiUrl: `http://localhost:${process.env.PORT ?? 8787}`, caseId: c.req.query('case') ?? process.env.REDSTRING_CASE_ID ?? 'calder',
    publicUrl: process.env.REDSTRING_PUBLIC_URL,
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});
