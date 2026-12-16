#!/usr/bin/env node
/**
 * dms-mcp: the dms MCP server over stdio. Run from the app folder (an MCP client's config does that):
 *   { "mcpServers": { "dms": { "command": "npx", "args": ["dms-mcp"] } } }
 * Settings: DMS_HOST, DMS_APP, DMS_TYPE (or the app's .env / .dmsrc); DMS_MCP_SESSION for the session file.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

// stdout carries the protocol: anything a dependency prints there would corrupt it, so it goes to stderr
console.log = (...args) => console.error(...args);
console.info = console.log;

const { createDmsMcpServer } = await import('../src/server.js');

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.error('dms-mcp: the dms MCP server (stdio). Configure it in an MCP client; see README.md.');
  process.exit(0);
}

const server = createDmsMcpServer();
await server.connect(new StdioServerTransport());
