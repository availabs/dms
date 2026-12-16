/**
 * The dms MCP server over Streamable HTTP, for dms-server's /mcp (dms-server src/mcp/index.js). dms-server has
 * already signed the request in (OAuth, its auth/oauth.js) and decided the site; this serves one POST with
 * the same tools as stdio, minus the ones that need a local disk or a local sign-in (server.js, `remote`).
 *
 * Stateless: a new server and transport per request, no session id, JSON answers (no SSE stream), so any
 * number of server processes can share the load and nothing is kept between calls.
 */
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createDmsMcpServer } from './server.js';

/**
 * @param {import('http').IncomingMessage & { body?: unknown }} req - a POST, its JSON body already parsed
 * @param {import('http').ServerResponse} res
 * @param {{ config: { host: string, publicHost?: string, app: string, type: string, authToken: string, via?: string } }} options
 *   host: the DMS API the tools call; publicHost: the address the user reaches (for links the tools return)
 */
export async function handleMcpHttp(req, res, { config }) {
  const server = createDmsMcpServer({ getConfig: () => ({ ...config }), remote: true });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
