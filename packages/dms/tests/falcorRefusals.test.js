// A refused Falcor write reaches the component with the server's words, not "[object Object]"
// (utils/falcorRefusals.js; planning: starter-first-hour-fixes.md, section C).
import { describe, it, expect } from 'vitest'
import { readableError, readRefusals } from '../src/utils/falcorRefusals.js'

// a data source shaped like avl-falcor's: methods return an observable, onBeforeRequest sees the request config
const fakeSource = (fail) => ({
  configs: [],
  onBeforeRequest(config) { this.configs.push(config) },
  call() {
    return { subscribe: (onNext, onError) => { setTimeout(() => onError(fail), 0); return { dispose() {} } } }
  },
  get() {
    return { subscribe: (onNext, onError, onCompleted) => { setTimeout(() => { onNext({ jsonGraph: {} }); onCompleted() }, 0); return { dispose() {} } } }
  },
})
const errorOf = (observable) => new Promise(resolve => observable.subscribe(() => {}, resolve, () => {}))

describe('readableError', () => {
  it('reads the server message out of the transport error a text response makes', () => {
    const e = readableError(new Error('{"error":"Not authorized: missing create-note"}'))
    expect(e).toBeInstanceOf(Error)
    expect(e.message).toBe('Not authorized: missing create-note')
  })
  it('reads a parsed body, with its status', () => {
    const e = readableError({ error: 'Sign in to do this', status: 401 })
    expect(e.message).toBe('Sign in to do this')
    expect(e.status).toBe(401)
  })
  it('leaves any other error as it was', () => {
    const plain = new Error('timeout error')
    expect(readableError(plain)).toBe(plain)
    const notJson = new Error('{not json')
    expect(readableError(notJson)).toBe(notJson)
    expect(readableError('Response code 500').message).toBe('Response code 500')
  })
})

describe('readRefusals', () => {
  it('a write asks for text, a read is left alone, and an existing hook still runs', () => {
    const source = fakeSource()
    readRefusals({ _source: source })
    const post = { method: 'POST', responseType: 'json', headers: {} }
    const get = { method: 'GET', responseType: 'json', headers: {} }
    source.onBeforeRequest(post)
    source.onBeforeRequest(get)
    expect(post.responseType).toBe('text')
    expect(get.responseType).toBe('json')
    expect(source.configs).toEqual([post, get])
  })
  it("a refused call's error carries the server's message", async () => {
    const source = fakeSource(new Error('{"error":"Sign in to do this"}'))
    const model = readRefusals({ _source: source })
    const e = await errorOf(model._source.call(['dms', 'data', 'create'], []))
    expect(e.message).toBe('Sign in to do this')
  })
  it('an observer object is served too, and a second call wraps nothing again', async () => {
    const source = fakeSource()
    const model = readRefusals(readRefusals({ _source: source }))
    const got = await new Promise(resolve => model._source.get([]).subscribe({ onNext: resolve, onError() {}, onCompleted() {} }))
    expect(got).toEqual({ jsonGraph: {} })
  })
})
