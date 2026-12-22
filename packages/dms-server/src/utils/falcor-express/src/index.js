"use strict";
var requestToContext = require("./requestToContext");
var { captureQueryError } = require("../../../middleware/request-logger");
var writeJson = require("../../stream-json");
var FalcorEndpoint = module.exports = {};

// A refusal is an Error carrying the status it is answered with (routes/auth/requestUser.js `refusal`):
// 401 nobody is signed in, 403 the signed-in user may not do it. It is the server working, so it is
// answered with that status and one log line, not a 500 with a stack in the error log.
function isRefusal(err) {
    return err instanceof Error && (err.status === 401 || err.status === 403);
}
// A 500 answer, with why, kept on the request for telemetry/http.js: its error sample for a /graph 5xx carries it.
function fail(req, res, body) {
    req.telemetryGraphError = body.message && body.message !== body.error ? body.error + ': ' + body.message : body.error;
    return res.status(500).json(body);
}
function refuse(res, context, err) {
    console.log('[falcor-express] refused %d %s: %s', err.status, JSON.stringify(context.callPath || context.method), err.message);
    if (!res.headersSent) res.status(err.status).json({ error: err.message });
}

FalcorEndpoint.expressMiddleware = function(getDataSource) {
    console.warn("expressMiddleware is deprecated, use dataSourceRoute instead");
    this.dataSourceRoute(getDataSource);
};

FalcorEndpoint.dataSourceRoute = function(getDataSource) {
    return function(req, res, next) {
        var obs;
        var dataSource;
        try {
            dataSource = getDataSource(req, res);
        } catch (e) {
            console.error('[falcor-express] getDataSource threw:', e);
            captureQueryError({ sql: 'getDataSource', error: e });
            return fail(req, res, { error: 'Error creating data source', message: e.message });
        }
        if (!dataSource) {
            console.error('[falcor-express] getDataSource returned falsy value');
            return fail(req, res, { error: 'No data source available' });
        }
        var context = requestToContext(req);
        req._falcorContext = context; // for request logger
        // probably this should be sanity check function?
        if (Object.keys(context).length === 0) {
            return fail(req, res, { error: "Request not supported" });
        }
        if (typeof context.method === "undefined" || context.method.length === 0) {
            return fail(req, res, { error: "No query method provided" });
        }
        if (typeof dataSource[context.method] === "undefined") {
            return fail(req, res, { error: "Data source does not implement the requested method" });
        }

        if (context.method === "call") {
            console.log('[falcor-express] CALL', JSON.stringify(context.callPath), 'args:', JSON.stringify(context.arguments)?.slice(0, 200));
        }

        try {
            if (context.method === "set") {
                obs = dataSource[context.method](context.jsonGraph);
            } else if (context.method === "call") {
                obs = dataSource[context.method](context.callPath, context.arguments, context.pathSuffixes, context.paths);
            } else {
                obs = dataSource[context.method]([].concat(context.paths));
            }
        } catch (e) {
            if (isRefusal(e)) return refuse(res, context, e);
            console.error('[falcor-express] Error creating observable:', e);
            captureQueryError({ sql: 'falcor-dispatch:' + context.method, error: e });
            return fail(req, res, { error: e.message });
        }

        if (!obs || typeof obs.subscribe !== 'function') {
            console.error('[falcor-express] dataSource.' + context.method + ' did not return an observable');
            return fail(req, res, { error: 'Internal error: no observable' });
        }

        var subscription = obs.subscribe(function(jsonGraphEnvelope) {
            if (context.method === "call") {
                console.log('[falcor-express] CALL response ready:', JSON.stringify(context.callPath), 'headersSent=%s t=%d', res.headersSent, Date.now());
            }
            if (res.headersSent) {
                console.error('[falcor-express] Headers already sent, cannot send response');
                return;
            }
            try {
                res.status(200).json(jsonGraphEnvelope);
            } catch (e) {
                // res.json() stringifies the whole envelope, so a response over
                // V8's max string length (512 MiB) throws RangeError: Invalid
                // string length. This handler is NOT the observable's error
                // callback below — rxjs's SafeSubscriber rethrows a synchronous
                // throw from here via a bare setTimeout, which nothing catches
                // and which therefore killed the process.
                //
                // express stringifies before it sets any header, so nothing has
                // been written yet and the same envelope can still go out the
                // door — streamed in chunks, the way /sync/bootstrap sends its
                // 1.19GB payload (routes/sync/sync.js).
                console.error('[falcor-express] res.json() failed (' + e.message + '), streaming envelope instead');
                captureQueryError({ sql: 'falcor-serialise:' + (context.method || 'unknown'), error: e });
                try {
                    res.status(200);
                    res.setHeader('Content-Type', 'application/json; charset=utf-8');
                    var written = writeJson(res, jsonGraphEnvelope);
                    res.end();
                    console.log('[falcor-express] Streamed oversized response: %d chars', written);
                } catch (streamErr) {
                    console.error('[falcor-express] Streaming fallback failed:', streamErr.message);
                    if (streamErr.stack) console.error(streamErr.stack);
                    if (!res.headersSent) {
                        fail(req, res, { error: 'Response too large to serialise', message: e.message });
                    } else {
                        res.end();
                    }
                }
            }
        }, function(err) {
            if (isRefusal(err)) return refuse(res, context, err);
            var message = err instanceof Error ? err.message : String(err);
            var stack = err instanceof Error ? err.stack : undefined;
            console.error('[falcor-express] Route error:', message);
            if (stack) console.error(stack);
            captureQueryError({ sql: 'falcor-route:' + (context.method || 'unknown'), error: err });
            // Guard against headers-already-sent (e.g., client disconnected)
            if (!res.headersSent) {
              fail(req, res, { error: message });
            }
        });

        // If the client disconnects before we send a response, tear down
        // the Observable chain so we don't keep running DB queries.
        // Use res 'close' (not req 'close') — in Node.js v15+ req emits
        // 'close' after the request body is consumed, which is before async
        // routes finish. res 'close' fires when the connection actually ends.
        res.on('close', function() {
            if (subscription && !subscription.isDisposed && !res.writableFinished) {
                console.log('[falcor-express] Client disconnected, disposing subscription t=%d', Date.now());
                subscription.dispose();
            }
        });
    };
};
