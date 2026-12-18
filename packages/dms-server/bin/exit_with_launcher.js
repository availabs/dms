/**
 * Loaded into the server process the `dms-server` launcher starts (`--require`). The launcher holds an IPC
 * channel to it; when the launcher ends for any reason, including SIGKILL, the channel closes and the server
 * stops too, so it never keeps listening on its own. Without the channel (`node src/index.js`) it does nothing.
 */
if (process.channel) {
  process.channel.unref(); // the channel alone never keeps the server running
  process.on('disconnect', () => process.kill(process.pid, 'SIGTERM'));
}
