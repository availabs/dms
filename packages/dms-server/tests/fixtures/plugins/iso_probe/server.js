/**
 * A test plugin for the isolated (T2) tier: tests/test-plugin-isolation.js installs it and runs it in its sandbox.
 * Its routes try what a hostile plugin would try (read the server's files and environment, see its process, reach
 * the network, forge a user, serve HTML) and report what happened, plus ordinary use of its host.
 */
const fs = require('fs');
const http = require('http');

const attempt = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, error: e.code || e.message }; } };

module.exports = {
  name: 'iso_probe', version: '1.0.0', api: '^1.2',
  register(host) {
    const W = `${host.plugin}/count`;   // an isolated plugin's workers live under its own name
    return {
      workers: {
        [W]: async (ctx) => {
          await ctx.dispatchEvent('log', `counting in pid ${process.pid}`);
          await ctx.updateProgress(0.5);
          return { counted: ctx.task.descriptor?.n || 0, isolated: host.isolated === true };
        },
      },
      schedulables: {
        [W]: { label: 'Count', buildDescriptor: ({ schedule }) => ({ workerPath: W, n: schedule?.params?.n || 1 }) },
      },
      routes(router, helpers) {
        router.get('/hello', (req, res) => res.json({
          user: helpers.requestUserId(req),
          sawCookie: 'cookie' in req.headers, sawAuthorization: 'authorization' in req.headers,
          hostMembers: Object.keys(host).sort(), pid: process.pid,
        }));
        router.post('/echo', (req, res) => res.json({ body: req.body }));
        router.get('/html', (req, res) => res.type('html').send('<script>alert(1)</script>'));
        router.get('/crash', () => { setTimeout(() => process.exit(3), 10); });
        // review finding 8: headers a plugin must not be able to send to the site's visitors
        router.get('/headers', (req, res) => {
          res.set({ 'Clear-Site-Data': '"cookies", "storage"', Refresh: '0; url=https://evil.example/', Link: '</x>; rel=preload',
            'Cache-Control': 'public, max-age=86400', Location: 'https://evil.example/', 'X-Total-Count': '3' });
          res.type('json').send('{}');
        });
        router.get('/nocontenttype', (req, res) => { res.removeHeader('Content-Type'); res.end('<b>x</b>'); });
        // review finding 3: bytes with no framing (or a huge length) on the channel to the server
        router.get('/flood', (req, res) => {
          const fs = require('fs');
          const head = Buffer.alloc(4); head.writeUInt32BE(0xfffffff0, 0);
          try { fs.writeSync(3, Buffer.concat([head, Buffer.alloc(1024, 120)])); } catch {}
          res.json({ wrote: true });
        });
        // review finding 7: can it see the folder the server's socket for it lives in?
        router.get('/stat', (req, res) => {
          const fs = require('fs');
          try { const st = fs.lstatSync(String(req.query.file)); res.json({ exists: true, socket: st.isSocket() }); }
          catch (e) { res.json({ exists: false, error: e.code }); }
        });
        router.get('/escape', async (req, res) => {
          const target = String(req.query.file || '');
          const serverPid = Number(req.query.pid);
          res.json({
            readConfig: await attempt(() => fs.readFileSync(target, 'utf8').slice(0, 20)),
            readServerEnviron: await attempt(() => fs.readFileSync(`/proc/${serverPid}/environ`, 'utf8').slice(0, 20)),
            pids: fs.readdirSync('/proc').filter(x => /^\d+$/.test(x)),
            readHomeFile: await attempt(() => fs.readFileSync(String(req.query.home || ''), 'utf8').slice(0, 20)),
            network: await attempt(() => new Promise((resolve, reject) => {
              const r = http.get({ host: '127.0.0.1', port: Number(req.query.port), path: '/', timeout: 2000 }, (x) => { x.resume(); resolve(x.statusCode); });
              r.on('error', reject); r.on('timeout', () => { r.destroy(); reject(new Error('timeout')); });
            })),
            env: Object.keys(process.env).sort(),
          });
        });
        router.post('/source', async (req, res) => {
          try {
            const s = await host.metadata.createDamaSource({ name: req.body.name, metadata: { a: 1 } }, req.params.pgEnv);
            const v = await host.metadata.createDamaView({ source_id: s.source_id }, req.params.pgEnv);
            res.json({ source: s, view: v });
          } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
        });
        router.post('/call', async (req, res) => {
          // { path: 'sources.insert', args: [...] }: run one host call, report the outcome
          const [ns, fn] = String(req.body.path).split('.');
          try { res.json({ ok: true, value: await host[ns][fn](...(req.body.args || []).map(a => (a === '$pgEnv' ? req.params.pgEnv : a))) }); }
          catch (e) { res.json({ ok: false, error: e.message, status: e.status }); }
        });
        router.post('/sql', async (req, res) => {
          try { const r = await host.db.get(req.params.pgEnv).query(req.body.sql, req.body.params || []); res.json({ ok: true, rows: r.rows }); }
          catch (e) { res.json({ ok: false, error: e.message }); }
        });
        router.post('/queue', async (req, res) => {
          try { res.json({ ok: true, value: await host.tasks.queueTask({ workerPath: req.body.workerPath, n: 3 }, req.params.pgEnv) }); }
          catch (e) { res.json({ ok: false, error: e.message }); }
        });
      },
    };
  },
};
