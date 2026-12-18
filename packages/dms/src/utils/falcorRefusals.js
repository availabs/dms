// A refused write reaches the caller with the server's words.
//
// The server answers a refused Falcor call with HTTP 401 (not signed in) or 403 (not allowed) and a body
// `{ error: "Not authorized: missing create-note" }` (starter-first-hour-fixes.md § C). avl-falcor's transport
// asks for a JSON response and hands the parsed body to `new Error(body)`, so the error a component catches
// reads "[object Object]". So: a write (a POST: call or set) asks for text instead, which the transport parses
// the same way on success and puts into the Error's message on failure, and the model's data source turns
// that message back into the server's words. Reads (GET) are untouched. Every other error passes through.
// Applied once per model; a second call does nothing.

const MARK = Symbol.for('dms.falcorRefusals')

/** The error the transport reported, as an Error with the server's message when the body named one. */
export function readableError(err) {
  if (err instanceof Error) {
    if (!err.message || err.message[0] !== '{') return err
    try {
      const body = JSON.parse(err.message)
      return body && typeof body.error === 'string' ? Object.assign(new Error(body.error), { body }) : err
    } catch { return err }
  }
  if (err && typeof err === 'object' && typeof err.error === 'string') {
    return Object.assign(new Error(err.error), err.status ? { status: err.status } : {}, { body: err })
  }
  if (typeof err === 'string') {
    try {
      const body = JSON.parse(err)
      if (body && typeof body.error === 'string') return Object.assign(new Error(body.error), { body })
    } catch { /* not JSON: an ordinary message */ }
    return new Error(err)
  }
  return err
}

/** An observable like `inner` whose error is passed through `readableError`. */
function mapError(inner) {
  if (!inner || typeof inner.subscribe !== 'function') return inner
  return {
    ...inner,
    subscribe(onNextOrObserver, onError, onCompleted) {
      const o = onNextOrObserver && typeof onNextOrObserver === 'object'
        ? onNextOrObserver
        : { onNext: onNextOrObserver, onError, onCompleted }
      return inner.subscribe(
        v => o.onNext?.(v),
        e => o.onError?.(readableError(e)),
        () => o.onCompleted?.(),
      )
    },
  }
}

/**
 * Wraps `model`'s data source (get, set, call) so refusals read as the server wrote them.
 * @param {object} model - a falcor Model (from avl-falcor's falcorGraph)
 * @returns {object} the same model
 */
export function readRefusals(model) {
  const source = model?._source
  if (!source || source[MARK]) return model
  const before = source.onBeforeRequest?.bind(source)
  source.onBeforeRequest = (config) => {
    before?.(config)
    if (config && config.method === 'POST') config.responseType = 'text'
  }
  for (const method of ['get', 'set', 'call']) {
    if (typeof source[method] !== 'function') continue
    const original = source[method].bind(source)
    source[method] = (...args) => mapError(original(...args))
  }
  source[MARK] = true
  return model
}
