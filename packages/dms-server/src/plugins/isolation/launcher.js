/**
 * How an isolated plugin's process is started: the OS confinement around it.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design C, phase P2).
 *
 * DMS_PLUGIN_SANDBOX picks the mode:
 *   bwrap (the default when /usr/bin/bwrap works)
 *     bubblewrap, unprivileged: a new PID, IPC and UTS namespace (the server's process and its /proc/<pid>/environ
 *     are not visible), a filesystem with only /usr, the libraries, a few files of /etc, the Node binary, the
 *     node_modules the child needs, the plugin's release (read-only), its own data folder and socket folder. The
 *     server's source tree, its config files (with the database passwords) and $HOME are not there. No network
 *     namespace is shared when the plugin needs neither its own SQL nor outbound hosts: then it has no network at
 *     all and talks only over the IPC channel and its socket.
 *     Wrapped, when `systemd-run --user` works, in a transient scope with MemoryMax and CPUQuota (cgroup limits).
 *   none
 *     a plain child process with an allow-listed environment. NOT a boundary (same user, same filesystem): for
 *     development on a machine without bubblewrap, and it must be chosen explicitly.
 * Anything else, or bwrap missing with no explicit `none`: isolated plugins do not start.
 *
 * Still open (in the task doc): a separate OS user per plugin (needs root: systemd DynamicUser or a pre-made user),
 * and outbound host filtering when the network is shared (the declared `egress` list is not enforced there yet).
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

let probe = null;
function capabilities() {
  if (probe) return probe;
  const ok = (cmd, args) => { try { return spawnSync(cmd, args, { stdio: 'ignore', timeout: 5000 }).status === 0; } catch { return false; } };
  probe = {
    bwrap: ok('bwrap', ['--ro-bind', '/', '/', '--unshare-pid', '--die-with-parent', 'true']),
    systemdScope: process.env.DMS_PLUGIN_LIMITS !== 'off' && ok('systemd-run', ['--user', '--scope', '-q', '-p', 'MemoryMax=64M', 'true']),
  };
  return probe;
}

function mode() {
  const want = (process.env.DMS_PLUGIN_SANDBOX || '').trim();
  if (want === 'none') return 'none';
  if (want && want !== 'bwrap') throw new Error(`DMS_PLUGIN_SANDBOX="${want}": bwrap or none`);
  if (!capabilities().bwrap) throw new Error('isolated plugins need bubblewrap (bwrap) on this machine, or DMS_PLUGIN_SANDBOX=none for development (not a boundary)');
  return 'bwrap';
}

/** The folder a module resolves from (the node_modules root holding it), for a read-only bind. */
function moduleRoot(name) {
  const pkg = require.resolve(`${name}/package.json`);
  return pkg.slice(0, pkg.lastIndexOf(`${path.sep}node_modules${path.sep}`) + `${path.sep}node_modules`.length);
}

const ENV_KEEP = ['PATH', 'LANG', 'LC_ALL', 'TZ'];

/**
 * @param {object} o
 * @param {object} o.spec - isolatedSpec(index)
 * @param {string} o.releaseDir - the plugin version's folder (read-only inside)
 * @param {string} o.dataDir - its own writable folder (HOME, cwd)
 * @param {string} o.socketDir - where its HTTP socket goes
 * @param {boolean} o.network - whether it shares the host's network (SQL or declared hosts)
 * @returns {{ command: string, args: string[], env: object, mode: string, limits: boolean }}
 */
function launchCommand({ spec, releaseDir, dataDir, network }) {
  const m = mode();
  const child = path.join(__dirname, 'child.js');
  const node = process.execPath;
  const nodeArgs = [`--max-old-space-size=${Math.max(32, Math.floor(spec.resources.memoryMb * 0.75))}`, child];
  const env = { HOME: dataDir, TMPDIR: m === 'none' ? (process.env.TMPDIR || '/tmp') : '/tmp', NODE_ENV: process.env.NODE_ENV || 'production' };
  for (const k of ENV_KEEP) if (process.env[k] !== undefined) env[k] = process.env[k];
  if (m === 'none') return { command: node, args: nodeArgs, env, mode: m, limits: false };

  const ro = new Set(['/usr', '/lib', '/lib64', '/lib32', '/bin', '/sbin']);
  const binds = [];
  for (const d of ro) if (fs.existsSync(d)) binds.push('--ro-bind', d, d);
  for (const f of ['/etc/ssl', '/etc/ca-certificates', '/etc/pki', '/etc/resolv.conf', '/etc/hosts', '/etc/nsswitch.conf',
    '/etc/localtime', '/etc/passwd', '/etc/group', '/etc/host.conf', '/etc/gai.conf']) {
    if (fs.existsSync(f)) binds.push('--ro-bind', f, f);
  }
  const nodeDir = path.dirname(path.dirname(node));   // .../node/vX/bin/node → .../node/vX
  if (![...ro].some(d => node.startsWith(`${d}/`))) binds.push('--ro-bind', nodeDir, nodeDir);
  const roots = new Set([__dirname, moduleRoot('express'), moduleRoot('pg'), releaseDir]);
  for (const r of roots) binds.push('--ro-bind', r, r);
  binds.push('--bind', dataDir, dataDir);

  const bwrap = [
    '--die-with-parent', '--new-session',
    '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try',
    ...(network ? [] : ['--unshare-net']),
    '--cap-drop', 'ALL',
    '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
    ...binds,
    '--chdir', dataDir,
    '--hostname', `plugin-${spec.name}`,
    '--', node, ...nodeArgs,
  ];
  if (capabilities().systemdScope) {
    // systemd-run --user finds the user's manager through these; bwrap drops them before the plugin starts
    const scopeEnv = { ...env };
    for (const k of ['XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']) if (process.env[k]) scopeEnv[k] = process.env[k];
    bwrap.unshift('--unsetenv', 'XDG_RUNTIME_DIR', '--unsetenv', 'DBUS_SESSION_BUS_ADDRESS');
    return {
      command: 'systemd-run',
      args: ['--user', '--scope', '-q', '--collect',
        '-p', `MemoryMax=${spec.resources.memoryMb}M`, '-p', `CPUQuota=${spec.resources.cpuPercent}%`, '-p', 'TasksMax=128',
        '--', 'bwrap', ...bwrap],
      env: scopeEnv, mode: m, limits: true,
    };
  }
  // without a cgroup scope a plugin has no memory, CPU or process cap (only V8's heap limit): refused unless the
  // operator says so (security review finding 10)
  if (process.env.DMS_PLUGIN_LIMITS !== 'off') {
    throw new Error('isolated plugins need `systemd-run --user` for memory and CPU limits on this machine (a user manager, e.g. loginctl enable-linger); DMS_PLUGIN_LIMITS=off runs them without limits');
  }
  return { command: 'bwrap', args: bwrap, env, mode: m, limits: false };
}

module.exports = { launchCommand, mode, capabilities };
