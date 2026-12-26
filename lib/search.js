import * as Errors from './errors.js'
import Fields from './fields.js'
import Result from './result.js'


const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504])
const DEFAULT_RETRY_BASE_DELAY_MS = 250
const DEFAULT_MAX_RETRY_DELAY_MS = 5000
const DEFAULT_RETRY_BUDGET_MS = 15000

function parseRetryAfter(value, now = Date.now()) {
  if (value == null) return null
  const trimmed = String(value).trim()
  if (trimmed === '') return null
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const ms = Math.round(Number(trimmed) * 1000)
    return Number.isFinite(ms) ? ms : null
  }
  if (/^[+-]/.test(trimmed)) return null
  const dateMs = Date.parse(trimmed)
  if (Number.isNaN(dateMs)) return null
  return Math.max(0, dateMs - now)
}

function isRetryableError(reason) {
  if (
    reason instanceof Errors.ElasticSearchError ||
    reason instanceof Errors.OutOfBoundsError ||
    reason instanceof TypeError
  ) {
    return false
  }
  return RETRYABLE_STATUSES.has(reason?.status)
}


class Search {
  constructor(query = {}, fields = Fields, page = 1, rows = 500, end = 10000, retry = 5) {
    this.end = 10000
    if (end > this.end) {
      throw new Error(`Search: cannot query for results over ${this.end}`)
    }
    if (page < 1 || rows < 1 || end < 1 || retry < 1) {
      throw new Error('Search: cannot use negative integers for interval variables')
    }
    this.page = page
    this.rows = rows
    this.end = end
    if (!(fields instanceof Set)) {
      throw new TypeError('Search: fields passed into parameter must be a type of Set')
    }
    fields.add('identifier')
    if (typeof query.encode !== 'function') {
      throw new TypeError('Search: object passed into query parameter must be callable')
    }
    const encoded = query.encode()
    if (typeof encoded !== 'string') {
      throw new TypeError('Search: query.encode must return a string')
    }
    this.params = new URLSearchParams()
    this.params.append('q', encoded)
    fields.forEach((field) => this.params.append('fl[]', field))
    this.params.append('output', 'json')
    this.retry = retry
    this.retryBaseDelayMs = DEFAULT_RETRY_BASE_DELAY_MS
    this.maxRetryDelayMs = DEFAULT_MAX_RETRY_DELAY_MS
    this.retryBudgetMs = DEFAULT_RETRY_BUDGET_MS
    this.searchURL = 'https://archive.org/advancedsearch.php'
  }

  async search(page = 1, rows = 0) {
    const params = new URLSearchParams(this.params)
    params.set('rows', rows)
    params.set('page', page)

    const response = await fetch(`${this.searchURL}?${params.toString()}`)

    if (response.status === 507) {
      await response.body?.cancel?.()
      throw new Errors.OutOfBoundsError('query has run out of bounds')
    } if (!response.ok) {
      const retryAfter = response.headers?.get?.('Retry-After') ?? null
      await response.body?.cancel?.()
      const error = new Error(`response was not ok: ${response.status}`)
      error.status = response.status
      if (retryAfter !== null) {
        error.retryAfter = retryAfter
      }
      throw error
    }

    const data = await response.json()

    if (data.forensics !== undefined) {
      throw new Errors.ElasticSearchError(data)
    }

    const { status } = data.responseHeader
    if (status !== 0) {
      throw new Error(`IA search responded with bad status: ${data.responseHeader}`)
    }

    this.end = Math.min(data.response.numFound, this.end)

    return data.response.docs
  }

  searchRetry(page = 1, rows = 0, retry = 0, elapsed = 0) {
    const delay = (ms) => new Promise(
      (resolve) => {
        setTimeout(resolve, ms)
      },
    )
    return this.search(page, rows).catch(
      (reason) => {
        if (!isRetryableError(reason) || retry >= this.retry) {
          return Promise.reject(reason)
        }

        const remainingBudget = this.retryBudgetMs - elapsed
        const retryAfterMs = (reason.status === 429 || reason.status === 503)
          ? parseRetryAfter(reason.retryAfter)
          : null
        const waitMs = retryAfterMs !== null
          ? retryAfterMs
          : Math.min(this.retryBaseDelayMs * (2 ** retry), this.maxRetryDelayMs)

        if (waitMs > remainingBudget) {
          return Promise.reject(reason)
        }

        return delay(waitMs).then(
          () => this.searchRetry(page, rows, retry + 1, elapsed + waitMs),
        )
      },
    )
  }


  [Symbol.asyncIterator]() {
    let { page } = this
    return {
      next: async () => {
        const remainRows = this.end - (page - 1) * this.rows
        if (page * this.rows <= this.end || remainRows > 0) {
          const result = await this.searchRetry(
            page,
            Math.min(remainRows, this.rows),
          )
          const results = []
          result.forEach(
            (value) => results.push(
              new Result(value),
            ),
          )
          page += 1
          return {
            value: results,
            done: false,
          }
        }
        return { value: undefined, done: true }
      },
      return: () => ({ value: undefined, done: true }),
    }
  }

  async renderCallback(func = (result = []) => result) {
    for await (const result of this) {
      func(result)
    }
  }
}

export default Search
