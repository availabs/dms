import {
  qaInstalls, pickInstall, ticketColumns, findTicket, ticketNumber, planTicketEdit, appendComment, parseComments,
  tokenEmail, checkVia, ticketDetail, listTickets, ticketLine, LIST_COLUMNS,
} from './tickets.js'

// The qa type's `dms` commands: `dms qa …`, for reading and editing an install's tickets from a
// terminal or an agent. The CLI loads this module from the repo's `.dmsrc` (`commands`) and passes
// its own helpers, so it imports nothing from the library. The rules are in ./tickets.js.
//
// Connection settings are the CLI's own (--host/--app/--type/--auth-token, DMS_* variables). The
// install is the site's only `qa` pattern, or the one --install names. Every write is a dry run
// unless --apply, and goes through the same edit the ticket page makes, so the server records it in
// the change history; --via agent (or DMS_VIA=agent) marks it as an agent's.
export default function register({ program, helpers }) {
  const { getConfig, getOutputOptions, validateConfig, makeClient, resolvePattern, parseData, fetchById, loadDatasetRows, output, outputError } = helpers

  // Runs a command with the CLI's config, reporting any failure the CLI's way, with a failing exit code.
  const action = (fn) => async (...args) => {
    const cmd = args[args.length - 1]
    const options = args[args.length - 2]
    try {
      const config = getConfig(cmd)
      validateConfig(config, ['host', 'app', 'type'])
      config.via = checkVia(options.via ?? process.env.DMS_VIA)
      await fn(config, options, getOutputOptions(cmd), ...args.slice(0, -2))
    } catch (error) {
      outputError(error)
      process.exitCode = 1
    }
  }

  // The install, its tickets dataset and that dataset's columns.
  async function loadInstall(config, options) {
    const falcor = makeClient(config)
    const install = pickInstall(qaInstalls(await resolvePattern(falcor, config), parseData), options.install, `${config.app}+${config.type}`)
    const ref = install.datasets.tickets
    if (!ref?.source_id || !ref?.view_id) throw new Error(`Install ${install.id} ${install.name} has no tickets dataset recorded`)
    const source = await fetchById(falcor, config.app, ref.source_id, ['id', 'data'])
    return { falcor, install, ref, columns: ticketColumns(parseData(source?.data)) }
  }

  const readRows = (falcor, config, ref, columns) =>
    loadDatasetRows(falcor, { env: `${config.app}+${ref.slug}`, viewId: ref.view_id, columns: ['id', ...columns], fresh: true })

  // Every column of one ticket: read the numbers first, then the full rows only to pick the one.
  async function loadTicket(ctx, config, number, options) {
    const names = ctx.columns.map((c) => c.name)
    const rows = await readRows(ctx.falcor, config, ctx.ref, names.includes('ticket_id') ? names : ['ticket_id', ...names])
    return findTicket(rows, number, { byRow: !!options.row })
  }

  const installLabel = (install) => `${install.id} ${install.name}`

  const qa = program
    .command('qa')
    .description("Tickets (the qa pattern, dms-template src/plugins/qa): read and edit an install's tickets")

  const withInstall = (command) => command.option('--install <id-or-name>', "The QA install, when the site has more than one (its row id, name or URL)")
  const withWrite = (command) => command
    .option('--apply', 'Write the change (without it, show what would change)')
    .option('--via <how>', "How the change history marks the write: cli (default) or agent (or DMS_VIA)")
  const withTicket = (command) => withInstall(command).option('--row', 'The number is the row id, not the ticket number')

  qa.command('installs')
    .description("The site's QA installs and their ticket datasets")
    .action(action(async (config, options, out) => {
      const falcor = makeClient(config)
      const installs = qaInstalls(await resolvePattern(falcor, config), parseData)
      output(installs.map(({ id, name, base_url, subdomain, datasets }) => ({ id, name, base_url, subdomain, tickets: datasets.tickets || null })), out)
    }))

  withInstall(qa.command('tickets'))
    .description('List tickets: the open ones, newest first')
    .option('--status <statuses>', 'Only these statuses, comma-separated (any case)')
    .option('--all', 'Every ticket, closed ones too')
    .option('--site <key>', "Only one covered site's tickets (its short key)")
    .action(action(async (config, options, out) => {
      const ctx = await loadInstall(config, options)
      const rows = await readRows(ctx.falcor, config, ctx.ref, LIST_COLUMNS)
      const statuses = options.status ? `${options.status}`.split(',').map((s) => s.trim()).filter(Boolean) : []
      const tickets = listTickets(rows, { statuses, all: !!options.all, surface: options.site })
      if (out.format === 'summary') return console.log(tickets.length ? tickets.map(ticketLine).join('\n') : 'No tickets.')
      output({ install: installLabel(ctx.install), count: tickets.length, tickets }, out)
    }))

  withTicket(qa.command('ticket <number>'))
    .description('One ticket: every field, its comments and its change history')
    .action(action(async (config, options, out, number) => {
      const ctx = await loadInstall(config, options)
      const row = await loadTicket(ctx, config, number, options)
      const historyRef = ctx.install.datasets.history
      const history = historyRef?.view_id
        ? (await readRows(ctx.falcor, config, historyRef, ['row_id', 'source_id', 'field', 'old_value', 'new_value', 'user_email', 'at', 'via', 'op']))
          .filter((h) => `${h.row_id}` === `${row.id}` && `${h.source_id}` === `${ctx.ref.source_id}`)
        : []
      output({ install: installLabel(ctx.install), ...ticketDetail(row, ctx.columns, history) }, out)
    }))

  withWrite(withTicket(qa.command('set <number>')))
    .description("Change a ticket's fields, with the ticket page's rules (pick-list values in any case; closing stamps the resolved date)")
    .option('--status <status>', 'Status, e.g. resolved, "in progress", closed')
    .option('--severity <severity>', 'Severity')
    .option('--priority <priority>', 'Priority')
    .option('--category <category>', 'Category')
    .option('--outcome <outcome>', 'Outcome, e.g. fixed, duplicate')
    .option('--assignee <who>', 'Assignee')
    .option('--resolution <text>', 'Resolution: what changed (replaces the field)')
    .option('--set <col=val>', 'Any other column (repeatable)', (val, prev = []) => [...prev, val])
    .action(action(async (config, options, out, number) => {
      const changes = {}
      for (const name of ['status', 'severity', 'priority', 'category', 'outcome', 'assignee', 'resolution']) {
        if (options[name] !== undefined) changes[name] = options[name]
      }
      for (const pair of options.set || []) {
        const at = pair.indexOf('=')
        if (at < 1) throw new Error(`--set takes col=val, not "${pair}"`)
        changes[pair.slice(0, at).trim()] = pair.slice(at + 1)
      }
      if (!Object.keys(changes).length) throw new Error('Nothing to change: give --status, --resolution, --set col=val, …')

      const ctx = await loadInstall(config, options)
      const row = await loadTicket(ctx, config, number, options)
      const plan = planTicketEdit({ ticket: row, columns: ctx.columns, changes })
      const result = { install: installLabel(ctx.install), ticket: `#${ticketNumber(row)}`, row_id: +row.id, via: config.via, changes: plan.changes }
      if (!plan.changes.length) return output({ ...result, applied: false, message: 'Nothing changes: the ticket already has these values' }, out)
      if (!options.apply) return output({ ...result, applied: false, message: 'Dry run: add --apply to write' }, out)

      await ctx.falcor.call(['dms', 'data', 'edit'], [config.app, +row.id, plan.patch, `${ctx.ref.slug}|${ctx.ref.view_id}:data`])
      const after = await loadTicket(ctx, config, row.id, { row: true })
      const mismatched = plan.changes.filter(({ field, to }) => `${after[field] ?? ''}` !== to).map((c) => c.field)
      output({ ...result, applied: true, verified: !mismatched.length, ...(mismatched.length ? { not_saved: mismatched } : {}) }, out)
      if (mismatched.length) process.exitCode = 1
    }))

  withWrite(withTicket(qa.command('comment <number> <text>')))
    .description("Add a comment to a ticket's thread (the Comments panel on its page)")
    .option('--author <name>', "The comment's author (default: the signed-in email, plus \"(agent)\" with --via agent)")
    .action(action(async (config, options, out, number, text) => {
      const ctx = await loadInstall(config, options)
      if (!ctx.columns.some((c) => c.name === 'comments')) throw new Error('The tickets dataset has no comments column')
      const row = await loadTicket(ctx, config, number, options)
      const email = tokenEmail(config.authToken)
      const author = options.author || (email ? `${email}${config.via === 'agent' ? ' (agent)' : ''}` : '')
      const comments = appendComment(row.comments, { author, text })
      const added = parseComments(comments).at(-1)
      const result = { install: installLabel(ctx.install), ticket: `#${ticketNumber(row)}`, row_id: +row.id, via: config.via, comment: added, comments_after: parseComments(comments).length }
      if (!options.apply) return output({ ...result, applied: false, message: 'Dry run: add --apply to write' }, out)

      await ctx.falcor.call(['dms', 'data', 'edit'], [config.app, +row.id, { comments }, `${ctx.ref.slug}|${ctx.ref.view_id}:data`])
      const after = await loadTicket(ctx, config, row.id, { row: true })
      const saved = `${after.comments ?? ''}` === comments
      output({ ...result, applied: true, verified: saved }, out)
      if (!saved) process.exitCode = 1
    }))
}
