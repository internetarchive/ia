

import { beforeEach, describe, it } from 'https://deno.land/std/testing/bdd.ts'
import {
  assert, assertEquals, assertInstanceOf, assertThrows,
} from 'https://deno.land/std@0.171.0/testing/asserts.ts'
import * as Queue from '../lib/queue.js'
import * as Errors from '../lib/errors.js'
import File from '../lib/file.js'
import Result from '../lib/result.js'

const JPG = 'twitter-894946694244204545/894946694244204545.jpg'

describe('Queue', () => {
  let results
  beforeEach(() => {
    results = [
      new Result('twitter-894946694244204545'),
    ]
  })

  describe('Metadata', () => {
    it('Simple', async () => {
      const queue = new Queue.MetaQueue(10, 5, (metadata) => {
        assertInstanceOf(metadata, Result)
      }, ...results)
      await queue.update()
      assertEquals(queue.metaErrorMap.size, 0)
    })
    it('Bad Numbers', () => {
      assertThrows(() => new Queue.MetaQueue(-1, -1))
    })
    it('Bad Callback', () => {
      assertThrows(() => new Queue.MetaQueue(1, 1, 'string'))
    })
    it('Bad Results', () => {
      assertThrows(() => new Queue.MetaQueue(1, 1, () => {}, ...[]))
    })
    it('Bad Object in Results', async () => {
      results.push('what am I doing here')
      const queue = new Queue.MetaQueue(10, 5, (metadata) => {
        assertInstanceOf(metadata, Result)
      }, ...results)
      await queue.update()
      assert(queue.metaErrorMap.size > 0)
    })
    it('Retry', async () => {
      const queue = new Queue.MetaQueue(10, 2, () => {}, new Result('nineteenhundredfiftyeightthoursand'))
      await queue.update()
      assert(queue.metaErrorMap.size > 0)
    })
  })

  describe('Download', () => {
    it('Simple', async () => {
      const queue = new Queue.DownloadQueue(10, 5, (file, stream) => {
        console.log(file.name)
        stream.cancel()
      }, ...results)
      await queue.download()
      assertEquals(queue.downloadErrorMap.size, 0)
    })
    it('Resume', async () => {
      const queue = new Queue.DownloadQueue(10, 5, (file, stream) => {
        console.log(file.name)
        stream.cancel()
      }, ...results)
      await queue.download({
        'twitter-894946694244204545/894946694244204545.jpg': 5,
      })
      assertEquals(queue.downloadErrorMap.size, 0)
    })
    it('Less than 0 Resume', async () => {
      const queue = new Queue.DownloadQueue(10, 7, (file, stream) => {
        console.log(file.name)
        stream.cancel()
      }, ...results)
      await queue.download({
        'twitter-894946694244204545/894946694244204545.jpg': -5,
      })
      assertThrows(() => { throw queue.downloadErrorMap.get(JPG) }, Errors.ResumeError)
    })
    it('Bad Resume', async () => {
      const queue = new Queue.DownloadQueue(10, 7, (file, stream) => {
        console.log(file.name)
        stream.cancel()
      }, ...results)
      await queue.download({
        'twitter-894946694244204545/894946694244204545.jpg': 500000000000,
      })
      assertThrows(() => { throw queue.downloadErrorMap.get(JPG) }, Errors.ResumeError)
    })
    it('Bad Numbers', () => {
      assertThrows(() => new Queue.DownloadQueue(-1, -1))
    })
    it('Bad Callback', () => {
      assertThrows(() => new Queue.DownloadQueue(1, 1, 'not a func', ...[]))
    })
    // NOTE: only verify original files -- derivative/metadata files (eg: _files.xml, _meta.sqlite)
    // can lack a `size` or change after the md5 was recorded
    const verify = async (file, stream, md5) => {
      assertInstanceOf(file, File)
      let size = 0
      for await (const chunk of stream) size += chunk.byteLength
      assertEquals(size, Number(file.size))
      assertEquals(await md5, true)
    }
    it('Small Verification', async () => {
      const queue = new Queue.DownloadQueue(10, 5, verify, ...results)
      await queue.download({}, (file) => file.format === 'JPEG')
      assertEquals(queue.downloadErrorMap.size, 0)
    })
    it('Large Verification', async () => {
      const queue = new Queue.DownloadQueue(10, 5, verify, ...results)
      await queue.download({}, (file) => file.format === 'MPEG4')
      assertEquals(queue.downloadErrorMap.size, 0)
    })
  })
})
