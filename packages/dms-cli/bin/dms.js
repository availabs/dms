#!/usr/bin/env node

/**
 * DMS CLI - Command-line interface for DMS data management
 */

import { Command } from 'commander';
import { resolveConfig, validateConfig } from '../src/config.js';
import * as raw from '../src/commands/raw.js';
import * as site from '../src/commands/site.js';
import * as pattern from '../src/commands/pattern.js';
import * as page from '../src/commands/page.js';
import * as section from '../src/commands/section.js';
import * as dataset from '../src/commands/dataset.js';
import * as formats from '../src/commands/formats.js';
import * as stack from '../src/commands/stack.js';
import * as plugin from '../src/commands/plugin.js';
import * as staticApp from '../src/commands/app.js';
import * as publishing from '../src/commands/publish.js';
import * as people from '../src/commands/people.js';
import { pathToFileURL } from 'url';
import { readFileSync } from 'fs';
import { makeClient, resolvePattern, parseData, fetchById } from '../src/utils/data.js';
import { output, outputError } from '../src/utils/output.js';
import { loadDatasetRows } from '@availabs/dms/src/api/datasetRows.js';
import { startDeviceLogin, waitForDeviceLogin, whoami, logout, readSession, sessionPath } from '../src/session.js';
import { hostSite } from '../src/utils/staticApp.js';

// the version this package was published as
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const program = new Command();

program
  .name('dms')
  .description('Command-line interface for DMS data management')
  .version(version)
  .option('--host <url>', 'API host URL')
  .option('--app <name>', 'App namespace')
  .option('--type <type>', 'Site type identifier')
  .option('--auth-token <token>', 'Authentication token')
  .option('--format <fmt>', 'Output format: json, summary, tree', 'json')
  .option('--output <file>', 'Write output to file')
  .option('--pretty', 'Pretty-print JSON output')
  .option('--compact', 'Compact JSON output')
  .option('--no-room-sync', "Skip syncing a page's live-edit room after writing its draft_sections (see `page sync-room`)");

// Helper: --set collector (shared across update commands)
const collectSet = (val, prev) => prev ? [...prev, val] : [val];

// Helper to get merged config with CLI options
function getConfig(cmd) {
  const opts = cmd.optsWithGlobals();
  return resolveConfig({
    host: opts.host,
    app: opts.app,
    type: opts.type,
    authToken: opts.authToken,
    roomSync: opts.roomSync,
  });
}

// The config for a command that may name a site by its address alone (login, publish, ...): the app from the
// stored session for the host or the server's GET /_dms/site (a hub tenant's address), unless --app is given
// (src/commands/publish.js resolveSiteConfig)
async function getSiteConfig(cmd) {
  const opts = cmd.optsWithGlobals();
  return publishing.resolveSiteConfig(getConfig(cmd), {
    appGiven: !!opts.app,
    tokenGiven: !!(opts.authToken || process.env.DMS_AUTH_TOKEN),
  });
}

// Helper to get output options
function getOutputOptions(cmd) {
  const opts = cmd.optsWithGlobals();
  return {
    format: opts.format,
    output: opts.output,
    pretty: opts.pretty,
    compact: opts.compact,
  };
}

// ============================================================================
// RAW COMMANDS - Low-level data_items access
// ============================================================================

const rawCmd = program
  .command('raw')
  .description('Raw data_items access by id or app+type');

rawCmd
  .command('get <id>')
  .description('Get an item by ID')
  .option('--attrs <list>', 'Comma-separated list of attributes to fetch')
  .action(async (id, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config);
    await raw.get(id, config, { ...getOutputOptions(cmd), ...options });
  });

rawCmd
  .command('list <app+type>')
  .description('List items by app+type (e.g., "avail-dms+docs-page")')
  .option('--limit <n>', 'Maximum number of items', '20')
  .option('--offset <n>', 'Skip first n items', '0')
  .action(async (appType, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config);
    await raw.list(appType, config, { ...getOutputOptions(cmd), ...options });
  });

rawCmd
  .command('create <app> <type>')
  .description('Create a new item')
  .option('--data <json>', 'JSON data for the item: inline, a file path, or - (stdin)')
  .action(async (app, type, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config);
    await raw.create(app, type, config, { ...getOutputOptions(cmd), ...options });
  });

rawCmd
  .command('update <id>')
  .description('Update an item')
  .option('--data <json>', 'JSON data (sent as-is for full replacement)')
  .option('--set <key=value>', 'Set a field with read-modify-write (repeatable)', collectSet)
  .option('--row-type <type>', 'Row type, e.g. "reports_snap_2|2177440:data" — required to update a split (":data") dataset row, otherwise the update silently no-ops')
  .action(async (id, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config);
    await raw.update(id, config, { ...getOutputOptions(cmd), ...options });
  });

rawCmd
  .command('delete <app> <type> <id>')
  .description('Delete an item')
  .action(async (app, type, id, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config);
    await raw.remove(app, type, id, config, { ...getOutputOptions(cmd), ...options });
  });

// ============================================================================
// SITE COMMANDS
// ============================================================================

const siteCmd = program
  .command('site')
  .description('Site information and management');

siteCmd
  .command('show')
  .description('Show site info (name, pattern count, theme refs)')
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await site.show(config, getOutputOptions(cmd));
  });

siteCmd
  .command('set-name <name>')
  .description("Set the site's name: its site_name, and the title beside the logo on its pages patterns (instead of \"Admin\"), as the admin's Pattern Editor → Theme → logo → title does")
  .option('--pattern <name-or-id>', 'Only this pages pattern\'s logo (default: every pages pattern)')
  .option('--logo-link <path>', 'Where the logo links: a site path (/crumb) or a full URL (default /)')
  .action(async (name, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await site.setName(name, config, { ...getOutputOptions(cmd), pattern: options.pattern, logoLink: options.logoLink });
  });

siteCmd
  .command('patterns')
  .description('List patterns for this site')
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await site.patterns(config, getOutputOptions(cmd));
  });

siteCmd
  .command('tree')
  .description('Show full site hierarchy (patterns → pages → sections, datasets)')
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await site.tree(config, getOutputOptions(cmd));
  });

siteCmd
  .command('unshare-sections')
  .description('Give every page its own copy of the sections it shares with another page, or borrows from another pattern. A dry run unless --apply')
  .option('--apply', 'Write the copies and repoint the pages (without it, only the plan is printed)')
  .option('--pattern <name-or-instance>', 'Only edit pages of this pattern')
  .option('--backup <file>', "Where to save the changed pages' lists first (default: ./dms-unshare-sections-<app>-<time>.json)")
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await site.unshareSections(config, { ...getOutputOptions(cmd), apply: options.apply, pattern: options.pattern, backup: options.backup });
  });

// ============================================================================
// FORMAT DECLARATIONS
// ============================================================================

const formatsCmd = program
  .command('formats')
  .description("The site's format declarations on the server, read-only (auth rules, vocabulary, childRefs); see docs/README.md \"Formats\"");

formatsCmd
  .command('list')
  .description("List the site's stored declarations")
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await formats.list(config, getOutputOptions(cmd));
  });

formatsCmd
  .command('diff <file>')
  .description("Read-only: how the site's stored declarations differ from a file's (exit 1 when they do)")
  .action(async (file, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await formats.diff(file, config, getOutputOptions(cmd));
  });

// ============================================================================
// PLUGINS (offline: a package folder)
// ============================================================================

const pluginCmd = program
  .command('plugin')
  .description('Plugin packages: check one, write its release index (planning/tasks/current/dms-plugin-system.md)');

pluginCmd
  .command('validate <dir>')
  .description("Check a plugin package: its package.json `dms` key, and that its entries exist (exit 1 when not)")
  .action(async (dir, options, cmd) => {
    await plugin.validate(dir, getOutputOptions(cmd));
  });

pluginCmd
  .command('build <dir>')
  .description("Build a plugin's browser/SSR entry from its package.json `dms.source` into `dms.entries.client`, React and the router shared with the host (and `dms.entries.classes`, its class names)")
  .option('--host <dir>', "the app the plugin runs in (its Vite and React; default: found from <dir> upward)")
  .action(async (dir, options, cmd) => {
    await plugin.buildCmd(dir, { ...getOutputOptions(cmd), host: options.host });
  });

pluginCmd
  .command('pack <dir>')
  .description('Write the release index.json: the manifest plus every file with its size and sha512')
  .option('--out <file>', 'where to write it (default <dir>/index.json)')
  .action(async (dir, options, cmd) => {
    await plugin.pack(dir, { ...getOutputOptions(cmd), out: options.out });
  });

// ============================================================================
// PREVIEW STACKS
// ============================================================================

const stackCmd = program
  .command('stack')
  .description('Preview stacks (dms-template deploy/stacks.mjs): compare a stack with production, and carry its changes there; see docs/README.md "Stack"');

stackCmd
  .command('diff')
  .description('Read-only: what a stack changed since its copy, and which of those rows production changed after it (exit 3 on any conflict)')
  .requiredOption('--stack <url>', "the stack's API address, e.g. https://preview3.weatherenterprise.com")
  .option('--since <time>', "the copy time (ISO); default: the stack's /_stack.json")
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await stack.diff(config, { ...getOutputOptions(cmd), stack: options.stack, since: options.since });
  });

stackCmd
  .command('apply <diff-file>')
  .description("Write a saved `stack diff` to production as drafts: a dry run unless --apply. Refuses on any conflict (exit 3) or if the stack changed since the diff")
  .option('--apply', 'write to production (without it, only the plan is printed)')
  .option('--site <url>', "the production site's address, e.g. https://www.example.org: the output then gives each page's full edit address to publish from")
  .action(async (file, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await stack.apply(file, config, { ...getOutputOptions(cmd), apply: !!options.apply, site: options.site });
  });

// ============================================================================
// PATTERN COMMANDS
// ============================================================================

const patternCmd = program
  .command('pattern')
  .description('Pattern listing and inspection');

patternCmd
  .command('list')
  .description('List all patterns')
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await pattern.list(config, getOutputOptions(cmd));
  });

patternCmd
  .command('show <name-or-id>')
  .description('Show pattern details (by name or ID)')
  .action(async (nameOrId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await pattern.show(nameOrId, config, getOutputOptions(cmd));
  });

patternCmd
  .command('dump <name-or-id>')
  .description('Dump full pattern data as JSON')
  .action(async (nameOrId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await pattern.dump(nameOrId, config, getOutputOptions(cmd));
  });

// ============================================================================
// PAGE COMMANDS
// ============================================================================

const pageCmd = program
  .command('page')
  .description('Page CRUD and publishing');

pageCmd
  .command('list')
  .description('List pages')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--published', 'Show only published pages')
  .option('--draft', 'Show only draft pages')
  .option('--limit <n>', 'Maximum number of items', '50')
  .option('--offset <n>', 'Skip first n items', '0')
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.list(config, { ...getOutputOptions(cmd), ...options });
  });

pageCmd
  .command('show <id-or-slug>')
  .description('Show page metadata')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .action(async (idOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.show(idOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

pageCmd
  .command('dump <id-or-slug>')
  .description('Dump full page data as JSON')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--sections', 'Expand section data inline')
  .action(async (idOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.dump(idOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

pageCmd
  .command('create')
  .description('Create a new page')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--title <title>', 'Page title')
  .option('--slug <slug>', 'URL slug')
  .option('--parent <id>', 'Parent page ID')
  .option('--data <json>', 'Full JSON data')
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.create(config, { ...getOutputOptions(cmd), ...options });
  });

pageCmd
  .command('update <id-or-slug>')
  .description('Update a page')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--title <title>', 'New title (triggers read-modify-write)')
  .option('--slug <slug>', 'New URL slug (triggers read-modify-write)')
  .option('--data <json>', 'JSON data (sent as-is for full replacement)')
  .option('--set <key=value>', 'Set a field with read-modify-write (repeatable)', collectSet)
  .action(async (idOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.update(idOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

pageCmd
  .command('sync-room <id-or-slug>')
  .description("Make a page's live-edit room match its draft_sections (repairs pages whose browser saves revert CLI/Discard edits)")
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--check', 'Report only (status "stale" if out of sync); never write')
  .action(async (idOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.syncRoom(idOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

pageCmd
  .command('publish <id-or-slug>')
  .description('Publish a page (copy draft_sections → sections)')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .action(async (idOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.publish(idOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

pageCmd
  .command('unpublish <id-or-slug>')
  .description('Unpublish a page (set to draft)')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .action(async (idOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.unpublish(idOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

pageCmd
  .command('delete <id-or-slug>')
  .description('Delete a page and its child pages (recursively). Prints the plan unless --yes')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--yes', 'Apply the delete; without it, only the list of pages that would go is printed')
  .action(async (idOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await page.remove(idOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

// ============================================================================
// SECTION COMMANDS
// ============================================================================

const sectionCmd = program
  .command('section')
  .description('Section CRUD within pages');

sectionCmd
  .command('list <page-id-or-slug>')
  .description('List sections for a page')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--draft', 'Show draft sections specifically')
  .action(async (pageIdOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await section.list(pageIdOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

sectionCmd
  .command('show <section-id>')
  .description('Show section metadata')
  .action(async (sectionId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config);
    await section.show(sectionId, config, getOutputOptions(cmd));
  });

sectionCmd
  .command('dump <section-id>')
  .description('Dump full section data as JSON')
  .action(async (sectionId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config);
    await section.dump(sectionId, config, getOutputOptions(cmd));
  });

sectionCmd
  .command('create <page-id-or-slug>')
  .description('Create a section and attach to a page')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--element-type <element-type>', "Section element type (lexical, Card, ...): written as data.element['element-type']")
  .option('--title <title>', 'Section title (the header shown above the section)')
  .option('--level <level>', "Section title's heading level")
  .option('--data <json>', 'The section as JSON, a file or - (stdin): { element: { "element-type", "element-data" }, group, ... }; the flags override its keys')
  .option('--anchor <anchor>', 'Name the section for in-page links: rendered as its id, so [Visit](#visit) goes to it (lowercase letters, digits, _ and -; unique on the page)')
  .action(async (pageIdOrSlug, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await section.create(pageIdOrSlug, config, { ...getOutputOptions(cmd), ...options });
  });

sectionCmd
  .command('update <section-id>')
  .description('Update a section')
  .option('--data <json>', 'JSON data (sent as-is for full replacement)')
  .option('--set <key=value>', 'Set a field with read-modify-write (repeatable)', collectSet)
  .option('--anchor <anchor>', 'Set the section\'s anchor (its id on the page, for #links); "" clears it')
  .action(async (sectionId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config);
    await section.update(sectionId, config, { ...getOutputOptions(cmd), ...options });
  });

sectionCmd
  .command('delete <section-id>')
  .description('Delete a section; its id leaves sections and draft_sections of every page that lists it first')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--page <id-or-slug>', 'Only edit this page (default: every page of the site that lists it, in any pattern)')
  .action(async (sectionId, options, cmd) => {
    const config = getConfig(cmd);
    if (options.page) {
      validateConfig(config, ['host', 'app', 'type']);
    } else {
      validateConfig(config);
    }
    await section.remove(sectionId, config, { ...getOutputOptions(cmd), ...options });
  });

// ============================================================================
// DATASET COMMANDS
// ============================================================================

const datasetCmd = program
  .command('dataset')
  .description('Dataset source CRUD and querying');

datasetCmd
  .command('list')
  .description('List dataset sources')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--limit <n>', 'Maximum number of items', '50')
  .option('--offset <n>', 'Skip first n items', '0')
  .action(async (options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await dataset.list(config, { ...getOutputOptions(cmd), ...options });
  });

datasetCmd
  .command('show <id-or-name>')
  .description('Show dataset source details (by ID or name)')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .action(async (idOrName, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await dataset.show(idOrName, config, { ...getOutputOptions(cmd), ...options });
  });

datasetCmd
  .command('views <id-or-name>')
  .description('List views for a dataset source')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .action(async (idOrName, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await dataset.views(idOrName, config, { ...getOutputOptions(cmd), ...options });
  });

datasetCmd
  .command('dump <source-id-or-name>')
  .description('Dump data rows for a dataset source view (split-table)')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--view <id>', 'View ID to dump (defaults to latest)')
  .option('--limit <n>', 'Maximum number of rows', '100')
  .option('--offset <n>', 'Skip first n rows', '0')
  .action(async (sourceId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await dataset.dump(sourceId, config, { ...getOutputOptions(cmd), ...options });
  });

datasetCmd
  .command('query <source-id-or-name>')
  .description('Query dataset rows with filters and ordering')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--view <id>', 'View ID to query (defaults to latest)')
  .option('--filter <col=val>', 'Filter by column value (repeatable)', collectSet)
  .option('--order <col:asc|desc>', 'Order by column')
  .option('--limit <n>', 'Maximum number of rows', '100')
  .option('--offset <n>', 'Skip first n rows', '0')
  .action(async (sourceId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await dataset.query(sourceId, config, { ...getOutputOptions(cmd), ...options });
  });

datasetCmd
  .command('update <source-id-or-name> <row-id>')
  .description('Update one data row in a source view (split-table write; shallow-merges data)')
  .option('--pattern <name-or-id>', 'Use a specific pattern for type resolution')
  .option('--view <id>', 'View ID to write to (defaults to latest)')
  .option('--data <json-or-file>', 'JSON object (or path) of columns to merge into the row')
  .option('--set <col=val>', 'Set a single column value (repeatable)', collectSet)
  .action(async (sourceId, rowId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await dataset.update(sourceId, rowId, config, { ...getOutputOptions(cmd), ...options });
  });

datasetCmd
  .command('grant <source-id-or-name>')
  .description("Set or remove one group's or user's permissions on a source (needs edit-source-permissions)")
  .option('--pg-env <name>', "A pgEnv source: the pgEnv it lives in (the source is then named by its id)")
  .option('--pattern <name-or-id>', 'An internal source: the datasets pattern to resolve it in')
  .option('--group <name>', 'The group to grant')
  .option('--user <id>', 'The user (id) to grant')
  .option('--perms <list>', "Comma-separated permissions: the grantee's whole list afterwards, e.g. view-source,update-source")
  .option('--remove', 'Remove the grantee from the source')
  .action(async (sourceId, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await dataset.grant(sourceId, config, { ...getOutputOptions(cmd), ...options });
  });

// ============================================================================
// GROUPS AND USERS - the site's people, through dms-server's auth routes (src/commands/people.js)
// ============================================================================

const groupCmd = program
  .command('group')
  .description("A site's groups (needs auth-groups / auth-users on the site row)");

groupCmd
  .command('create <name>')
  .description('Create a group and link it to the site (--app)')
  .option('--level <n>', 'Its auth level on the site (levels decide nothing now; kept for old readers)', '0')
  .action(async (name, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await people.groupCreate(name, config, { ...getOutputOptions(cmd), ...options });
  });

groupCmd
  .command('add-user <group> <email>')
  .description('Add an existing user to a group of the site')
  .action(async (group, email, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await people.groupAddUser(group, email, config, { ...getOutputOptions(cmd), ...options });
  });

const userCmd = program
  .command('user')
  .description("A site's users (needs create-user on the site row)");

userCmd
  .command('create <email>')
  .description('Create an account with a password, in a group of the site')
  .option('--group <name>', 'The group it joins (required)')
  .option('--password-file <file>', 'A file holding the password (keep it 0600), or - for stdin; never on the command line')
  .action(async (email, options, cmd) => {
    const config = getConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await people.userCreate(email, config, { ...getOutputOptions(cmd), ...options });
  });

// ============================================================================
// SIGN-IN - browser approval (dms-server /device/*); the session file is src/session.js's
// ============================================================================

program
  .command('login')
  .description("Sign in by approving in the browser; keeps the token in .dms/agent-session.json. On a hub, --host <your site's address> is enough: the app is the one that address shows")
  .action(async (options, cmd) => {
    try {
      const opts = cmd.optsWithGlobals();
      const config = getConfig(cmd);
      // a fresh sign-in: the app from --app, else from the host (never from an older session's app)
      if (!opts.app) {
        const site = await hostSite(config.host || '');
        if (site?.app && (site.tenant || !config.app)) { config.app = site.app; config.type = site.type || config.type; }
      }
      validateConfig(config, ['host', 'app']);
      const start = await startDeviceLogin({ host: config.host, app: config.app, type: config.type, clientName: 'dms CLI' });
      console.error(`Signing in to ${config.app} at ${config.host}.\nOpen ${start.verification_url}\nand approve code ${start.user_code}. Waiting (up to ${Math.round(start.expires_in / 60)} minutes)...`);
      const result = await waitForDeviceLogin({ host: config.host, app: config.app, type: config.type, start });
      if (result.state !== 'approved') outputError(`Sign-in ${result.state}.`);
      output({ state: 'approved', email: result.session.email, project: result.session.project, app: result.session.app, session_file: result.path }, getOutputOptions(cmd));
    } catch (error) {
      outputError(error);
    }
  });

program
  .command('logout')
  .description('Forget the stored sign-in')
  .option('--everywhere', "Also end every session of this user, the browser's included")
  .action(async (options, cmd) => {
    try {
      output(await logout({ everywhere: !!options.everywhere }), getOutputOptions(cmd));
    } catch (error) {
      outputError(error);
    }
  });

program
  .command('whoami')
  .description('Who the CLI acts as')
  .action(async (options, cmd) => {
    try {
      const config = await getSiteConfig(cmd);
      validateConfig(config, ['host', 'app']);
      if (!config.authToken) {
        output({ signed_in: false, app: config.app, session_file: sessionPath() }, getOutputOptions(cmd));
        return;
      }
      const who = await whoami({ host: config.host, token: config.authToken, project: config.app });
      const fromSession = readSession()?.token === config.authToken;
      output({ signed_in: true, ...who, token_from: fromSession ? sessionPath() : 'DMS_AUTH_TOKEN / --auth-token' }, getOutputOptions(cmd));
    } catch (error) {
      outputError(error);
    }
  });

// ============================================================================
// STATIC APP COMMANDS - a static app's files (the static_app pattern)
// ============================================================================

const appCmd = program
  .command('app')
  .description("A static app's files: push a folder, pull it back, list them");

appCmd
  .command('ls')
  .description("List the app's files")
  .requiredOption('--pattern <name-or-id>', 'The static app pattern')
  .action(async (options, cmd) => {
    const config = await getSiteConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await staticApp.ls(config, { ...getOutputOptions(cmd), ...options });
  });

appCmd
  .command('push <dir>')
  .description("Write a folder's files as the app's files (new created, changed edited, the rest left)")
  .requiredOption('--pattern <name-or-id>', 'The static app pattern')
  .option('--prune', "Also delete the app's files the folder doesn't have")
  .option('--dry-run', 'Show what would change, change nothing')
  .action(async (dir, options, cmd) => {
    const config = await getSiteConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await staticApp.push(dir, config, { ...getOutputOptions(cmd), ...options });
  });

appCmd
  .command('pull <dir>')
  .description("Write the app's files into a folder")
  .requiredOption('--pattern <name-or-id>', 'The static app pattern')
  .action(async (dir, options, cmd) => {
    const config = await getSiteConfig(cmd);
    validateConfig(config, ['host', 'app', 'type']);
    await staticApp.pull(dir, config, { ...getOutputOptions(cmd), ...options });
  });

// ============================================================================
// PUBLISHING - sign up on a hub, publish a static app, its releases (src/commands/publish.js)
// ============================================================================

program
  .command('signup')
  .description("The hub's sign-up page: printed, and offered to open on a terminal. You fill it in; the CLI makes no accounts")
  .option('--hub <url>', 'The hub (default: --host / DMS_HOST)')
  .option('--no-open', "Don't offer to open it")
  .action(async (options, cmd) => {
    await publishing.signup(getConfig(cmd), { ...getOutputOptions(cmd), hub: options.hub, noOpen: options.open === false });
  });

program
  .command('publish [dir]')
  .description("Publish a static app from a folder (default: .): push its files (dms-app.json names the app; files the folder no longer has are removed), creating the app if missing, then make them a new live version")
  .option('--name <instance>', "The app (default: dms-app.json's name, as a slug)")
  .option('--base-url <path>', 'Its address on the site when it is created (default: /<name>)')
  .option('--note <text>', 'A note kept with the release')
  .action(async (dir, options, cmd) => {
    const config = await getSiteConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await publishing.publish(dir, config, { ...getOutputOptions(cmd), name: options.name, baseUrl: options.baseUrl, note: options.note });
  });

program
  .command('releases')
  .description("A static app's published versions, newest first, and which one is live")
  .option('--name <instance>', "The app (default: ./dms-app.json's name, or the site's only app)")
  .action(async (options, cmd) => {
    const config = await getSiteConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await publishing.releases(config, { ...getOutputOptions(cmd), name: options.name });
  });

program
  .command('rollback [version]')
  .description('Make an older version of a static app live again (no version: the one before the live one). Nothing is deleted')
  .option('--name <instance>', "The app (default: ./dms-app.json's name, or the site's only app)")
  .action(async (version, options, cmd) => {
    const config = await getSiteConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await publishing.rollback(version, config, { ...getOutputOptions(cmd), name: options.name });
  });

program
  .command('preview')
  .description("A link to a static app's working files (unpublished changes), good for an hour")
  .option('--name <instance>', "The app (default: ./dms-app.json's name, or the site's only app)")
  .action(async (options, cmd) => {
    const config = await getSiteConfig(cmd);
    validateConfig(config, ['host', 'app']);
    await publishing.preview(config, { ...getOutputOptions(cmd), name: options.name });
  });

// ============================================================================
// APP COMMANDS - a host app's own command groups
// ============================================================================

// `.dmsrc` `commands` lists modules whose default export is called as `register({ program, helpers })`
// and adds its commands to `program`, as the page-publish hook gets the CLI's helpers (commands/page.js
// runPublishHook): a pattern type that lives in the app ships its commands, and the CLI holds none of
// its code. One that fails to load is reported and skipped; the CLI's own commands still run.
for (const path of resolveConfig().commands || []) {
  try {
    const { default: register } = await import(pathToFileURL(path).href);
    await register({
      program,
      helpers: { getConfig, getOutputOptions, validateConfig, makeClient, resolvePattern, parseData, fetchById, loadDatasetRows, output, outputError },
    });
  } catch (error) {
    console.error(`Warning: app commands not loaded from ${path}: ${error.message}`);
  }
}

// Parse and run
program.parse();
