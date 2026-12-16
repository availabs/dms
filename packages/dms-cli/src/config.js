/**
 * Configuration resolution for DMS CLI
 *
 * Priority (highest first):
 * 1. CLI flags
 * 2. Environment variables
 * 3. .dmsrc file (searched up from cwd)
 *
 * The auth token, when none is given, comes from the agent session file (`dms login`; src/session.js).
 */

import { readFileSync, existsSync } from 'fs';
import { join, dirname, resolve } from 'path';
import { sessionTokenFor } from './session.js';

/**
 * Find .dmsrc file by walking up from cwd
 */
function findConfigFile(startDir = process.cwd()) {
  let dir = startDir;

  // Walk up to the filesystem root. Terminate when dirname() reaches a fixed
  // point — POSIX roots at '/' (dirname('/') === '/') and Windows roots at a
  // drive (dirname('C:\\') === 'C:\\'). The previous `while (dir !== '/')`
  // guard never matched the Windows root, so this loop spun forever there and
  // hung every CLI command before it made a request.
  while (true) {
    const configPath = join(dir, '.dmsrc');
    if (existsSync(configPath)) {
      return configPath;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  return null;
}

/**
 * Load config from .dmsrc file
 */
function loadFileConfig() {
  const configPath = findConfigFile();

  if (!configPath) {
    return {};
  }

  try {
    const content = readFileSync(configPath, 'utf-8');
    const config = JSON.parse(content);
    // a relative hook path is relative to the .dmsrc itself
    if (config.pagePublishHook) config.pagePublishHook = resolve(dirname(configPath), config.pagePublishHook);
    // the host app's own commands (bin/dms.js loads them), each relative to the .dmsrc itself
    if (config.commands) config.commands = [].concat(config.commands).map((p) => resolve(dirname(configPath), p));
    return config;
  } catch (e) {
    console.error(`Warning: Failed to parse ${configPath}: ${e.message}`);
    return {};
  }
}

/**
 * Load config from environment variables
 */
function loadEnvConfig() {
  const config = {};

  if (process.env.DMS_HOST) {
    config.host = process.env.DMS_HOST;
  }

  if (process.env.DMS_APP) {
    config.app = process.env.DMS_APP;
  }

  if (process.env.DMS_TYPE) {
    config.type = process.env.DMS_TYPE;
  }

  if (process.env.DMS_AUTH_TOKEN) {
    config.authToken = process.env.DMS_AUTH_TOKEN;
  }

  // the host app's page-publish hook (commands/page.js runPublishHook); relative to the cwd
  if (process.env.DMS_PAGE_PUBLISH_HOOK) {
    config.pagePublishHook = resolve(process.env.DMS_PAGE_PUBLISH_HOOK);
  }

  return config;
}

/**
 * Remove undefined values from an object
 */
function removeUndefined(obj) {
  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Resolve final configuration
 *
 * @param {Object} cliOptions - Options passed via CLI flags
 * @returns {Object} - Merged configuration
 */
export function resolveConfig(cliOptions = {}) {
  // Load in order of lowest to highest priority
  const fileConfig = loadFileConfig();
  const envConfig = loadEnvConfig();

  // Remove undefined values before merging so they don't overwrite
  const cleanCliOptions = removeUndefined(cliOptions);
  const cleanEnvConfig = removeUndefined(envConfig);

  // Merge with CLI options taking precedence
  const config = {
    ...fileConfig,
    ...cleanEnvConfig,
    ...cleanCliOptions,
  };

  // No token given: the agent session from `dms login` (or the MCP server's dms_login), when it was made
  // for this host and app (src/session.js; DMS_MCP_SESSION names another file).
  if (!config.authToken) {
    const token = sessionTokenFor({ host: config.host, app: config.app });
    if (token) config.authToken = token;
  }

  return config;
}

/**
 * Validate required configuration
 *
 * @param {Object} config - Configuration to validate
 * @param {string[]} required - Required fields
 * @throws {Error} - If required fields are missing
 */
export function validateConfig(config, required = ['host']) {
  const missing = required.filter(field => !config[field]);

  if (missing.length > 0) {
    throw new Error(
      `Missing required configuration: ${missing.join(', ')}\n` +
      `Set via CLI flags (--${missing[0]}), environment variables (DMS_${missing[0].toUpperCase()}), or .dmsrc file.`
    );
  }
}

export default { resolveConfig, validateConfig };
