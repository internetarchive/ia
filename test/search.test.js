
import { beforeEach, describe, it } from 'https://deno.land/std/testing/bdd.ts'
import { assertEquals, assertInstanceOf, assertThrows } from 'https://deno.land/std@0.171.0/testing/asserts.ts'
import * as Errors from '../lib/errors.js'
import * as Query from '../lib/query.js'
import Search from '../lib/search.js'
import Fields from '../lib/fields.js'
import Result from '../lib/result.js'

describe('Search', () => {
  let query
  beforeEach(() => {
    const any = new Query.QueryString('any', 'dragon')
    const media = new Query.QueryMediaType('etree')
    query = new Query.QueryAnd(any, media)
  })

  it('Any Dragon', async () => {
    const client = new Search(query, Fields, 1, 500, 10000, 3)

    const results = []
    for await (const result of client) {
      results.push(...result)
    }
  })
  it('Callback', async () => {
    const client = new Search(query, Fields, 1, 500, 10000, 3)

    await client.renderCallback((results) => {
      results.forEach((result) => assertInstanceOf(result, Result))
    })
  })
  describe('Bad Query', () => {
    let object
    beforeEach(() => {
      object = {}
    })
    it('Bad Method', () => {
      object.encode = 'hi'
      assertThrows(() => new Search(object, Fields, 1, 500, 10000, 3), TypeError)
    })
    it('Bad Encode', () => {
      object.encode = () => 1
      assertThrows(() => new Search(object, Fields, 1, 500, 10000, 3), TypeError)
    })
  })
  it('Negative', () => {
    assertThrows(() => new Search(query, Fields, -1, -1, -1, -1))
  })
  it('Bad Fields', () => {
    assertThrows(() => new Search(query, {}, 1, 500, 10000, 3))
  })
  it('No Query', () => {
    assertThrows(() => new Search(undefined, Fields, 1, 500, 10000, 3))
  })
  it('Over Max', () => {
    assertThrows(() => new Search(query, Fields, 1, 500, 10001, 3))
  })
  it('Upstream Error', () => {
    const client = new Search(new Query.QueryRaw('-(-'), Fields, 1, 500, 10000, 3)

    const results = []
    assertThrows(Errors.ElasticSearchError, async () => {
      for await (const result of client) {
        results.push(...result)
      }
    })

    assertEquals(results.length, 0)
  })
  it('Bad URL', async () => {
    const client = new Search(query, Fields, 1, 500, 10000, 2)
    client.searchURL = 'https://archive.org/advancedsearch.phps'

    let f
    const results = []
    try {
      for await (const result of client) {
        results.push(...result)
      }
    } catch (e) {
      f = () => { throw e }
    } finally {
      assertThrows(f)
    }

    assertEquals(results.length, 0)
  })

  describe('searchRetry', () => {
    async function withFakeRetryEnv(responses, fn, nowMs = Date.UTC(2026, 0, 1)) {
      const origFetch = globalThis.fetch
      const origSetTimeout = globalThis.setTimeout
      const origDateNow = Date.now
      let calls = 0
      const delays = []

      globalThis.fetch = () => {
        const spec = responses[Math.min(calls, responses.length - 1)]
        calls += 1
        if (spec.error) {
          return Promise.reject(spec.error)
        }
        return Promise.resolve({
          ok: spec.status >= 200 && spec.status < 300,
          status: spec.status,
          headers: new Headers(spec.headers || {}),
          body: spec.noBody ? undefined : { cancel: () => Promise.resolve() },
          json: () => Promise.resolve(spec.body || {
            responseHeader: { status: 0 },
            response: { numFound: 1, docs: [{ identifier: 'ok-item' }] },
          }),
        })
      }
      globalThis.setTimeout = (cb, ms) => {
        delays.push(ms)
        cb()
        return 0
      }
      Date.now = () => nowMs

      try {
        return await fn({
          getCalls: () => calls,
          getDelays: () => delays,
          getTotalWaitMs: () => delays.reduce((sum, ms) => sum + ms, 0),
        })
      } finally {
        globalThis.fetch = origFetch
        globalThis.setTimeout = origSetTimeout
        Date.now = origDateNow
      }
    }

    it('fails immediately on 404 without retrying or waiting', async () => {
      await withFakeRetryEnv([{ status: 404 }], async (env) => {
        const client = new Search(query, Fields, 1, 10, 100, 5)
        let caught
        try {
          await client.searchRetry(1, 10)
        } catch (err) {
          caught = err
        }
        assertEquals(caught.status, 404)
        assertEquals(env.getCalls(), 1)
        assertEquals(env.getDelays(), [])
        assertEquals(env.getTotalWaitMs(), 0)
      })
    })

    it('fails immediately on permanent 4xx errors', async () => {
      for (const status of [400, 401, 403, 410, 422]) {
        await withFakeRetryEnv([{ status }], async (env) => {
          const client = new Search(query, Fields, 1, 10, 100, 5)
          let caught
          try {
            await client.searchRetry(1, 10)
          } catch (err) {
            caught = err
          }
          assertEquals(caught.status, status)
          assertEquals(env.getCalls(), 1)
          assertEquals(env.getDelays(), [])
        })
      }
    })

    it('retries transient 503 with bounded backoff and no trailing wait', async () => {
      await withFakeRetryEnv([{ status: 503 }], async (env) => {
        const client = new Search(query, Fields, 1, 10, 100, 5)
        let caught
        try {
          await client.searchRetry(1, 10)
        } catch (err) {
          caught = err
        }
        assertEquals(caught.status, 503)
        assertEquals(env.getCalls(), 6)
        assertEquals(env.getDelays(), [250, 500, 1000, 2000, 4000])
        assertEquals(env.getTotalWaitMs(), 7750)
      })
    })

    it('stops retrying when the total retry budget would be exceeded', async () => {
      await withFakeRetryEnv([{ status: 500 }], async (env) => {
        const client = new Search(query, Fields, 1, 10, 100, 5)
        client.retryBudgetMs = 2000
        let caught
        try {
          await client.searchRetry(1, 10)
        } catch (err) {
          caught = err
        }
        assertEquals(caught.status, 500)
        assertEquals(env.getCalls(), 4)
        assertEquals(env.getDelays(), [250, 500, 1000])
        assertEquals(env.getTotalWaitMs(), 1750)
      })
    })

    it('respects numeric Retry-After on 429', async () => {
      await withFakeRetryEnv(
        [
          { status: 429, headers: { 'Retry-After': '3' } },
          { status: 200 },
        ],
        async (env) => {
          const client = new Search(query, Fields, 1, 10, 100, 5)
          const docs = await client.searchRetry(1, 10)
          assertEquals(docs.length, 1)
          assertEquals(env.getCalls(), 2)
          assertEquals(env.getDelays(), [3000])
        },
      )
    })

    it('respects HTTP-date Retry-After on 429', async () => {
      const now = Date.UTC(2026, 0, 1, 0, 0, 0)
      const retryDate = new Date(now + 4000).toUTCString()
      await withFakeRetryEnv(
        [
          { status: 429, headers: { 'Retry-After': retryDate } },
          { status: 200 },
        ],
        async (env) => {
          const client = new Search(query, Fields, 1, 10, 100, 5)
          const docs = await client.searchRetry(1, 10)
          assertEquals(docs.length, 1)
          assertEquals(env.getCalls(), 2)
          assertEquals(env.getDelays(), [4000])
        },
        now,
      )
    })

    it('rejects immediately when 429 Retry-After exceeds retry budget', async () => {
      await withFakeRetryEnv(
        [{ status: 429, headers: { 'Retry-After': '60' } }],
        async (env) => {
          const client = new Search(query, Fields, 1, 10, 100, 5)
          let caught
          try {
            await client.searchRetry(1, 10)
          } catch (err) {
            caught = err
          }
          assertEquals(caught.status, 429)
          assertEquals(env.getCalls(), 1)
          assertEquals(env.getDelays(), [])
        },
      )
    })

    it('falls back to exponential backoff for malformed or negative Retry-After', async () => {
      for (const value of ['-5', '+3', 'not-a-date', '   ']) {
        await withFakeRetryEnv(
          [
            { status: 503, headers: { 'Retry-After': value } },
            { status: 200 },
          ],
          async (env) => {
            const client = new Search(query, Fields, 1, 10, 100, 5)
            const docs = await client.searchRetry(1, 10)
            assertEquals(docs.length, 1)
            assertEquals(env.getCalls(), 2)
            assertEquals(env.getDelays(), [250])
          },
        )
      }
    })

    it('fails immediately on non-HTTP errors without retrying', async () => {
      const err = new SyntaxError('Unexpected token')
      await withFakeRetryEnv([{ error: err }], async (env) => {
        const client = new Search(query, Fields, 1, 10, 100, 5)
        let caught
        try {
          await client.searchRetry(1, 10)
        } catch (e) {
          caught = e
        }
        assertEquals(caught, err)
        assertEquals(env.getCalls(), 1)
        assertEquals(env.getDelays(), [])
      })
    })

    it('handles retry = 1 with one retry delay and no trailing wait', async () => {
      await withFakeRetryEnv([{ status: 503 }], async (env) => {
        const client = new Search(query, Fields, 1, 10, 100, 1)
        let caught
        try {
          await client.searchRetry(1, 10)
        } catch (err) {
          caught = err
        }
        assertEquals(caught.status, 503)
        assertEquals(env.getCalls(), 2)
        assertEquals(env.getDelays(), [250])
      })
    })

    it('caps exponential backoff at maxRetryDelayMs', async () => {
      await withFakeRetryEnv([{ status: 502 }], async (env) => {
        const client = new Search(query, Fields, 1, 10, 100, 6)
        let caught
        try {
          await client.searchRetry(1, 10)
        } catch (err) {
          caught = err
        }
        assertEquals(caught.status, 502)
        assertEquals(env.getCalls(), 7)
        assertEquals(env.getDelays(), [250, 500, 1000, 2000, 4000, 5000])
        assertEquals(env.getTotalWaitMs(), 12750)
      })
    })

    it('handles missing response.body on error responses', async () => {
      for (const status of [404, 507]) {
        await withFakeRetryEnv([{ status, noBody: true }], async (env) => {
          const client = new Search(query, Fields, 1, 10, 100, 3)
          let caught
          try {
            await client.searchRetry(1, 10)
          } catch (err) {
            caught = err
          }
          if (status === 507) {
            assertInstanceOf(caught, Errors.OutOfBoundsError)
          } else {
            assertEquals(caught.status, 404)
          }
          assertEquals(env.getCalls(), 1)
          assertEquals(env.getDelays(), [])
        })
      }
    })
  })
})
