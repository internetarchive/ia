

import { beforeEach, describe, it } from 'https://deno.land/std/testing/bdd.ts'
import {
  assertEquals, assertExists, assertInstanceOf, assertThrows,
} from 'https://deno.land/std@0.171.0/testing/asserts.ts'
import * as Errors from '../lib/errors.js'
import File from '../lib/file.js'
import Result from '../lib/result.js'

const ID = 'twitter-894946694244204545'

describe('Result', () => {
  describe('Identifier', () => {
    let result
    beforeEach(() => {
      result = new Result(ID)
    })

    it('MetadataURL', () => {
      assertEquals(result.metadataURL, `https://archive.org/metadata/${ID}`)
    })
    it('DetailsURL', () => {
      assertEquals(result.detailsURL, `https://archive.org/details/${ID}`)
    })
    it('DownloadURL', () => {
      assertEquals(result.downloadURL, undefined)
    })

    describe('Metadata/Download', () => {
      beforeEach(async () => {
        await result.metadata()
      })

      it('DownloadURL', () => {
        assertExists(result.downloadURL)
      })
      it('Files', () => {
        result.files.forEach((file) => {
          assertInstanceOf(file, File)
        })
      })
      it('Parenthood', () => {
        result.files.forEach((file) => {
          assertEquals(file.parent, result)
        })
      })
      it('Download', async () => {
        for (let x = 0; x < result.files.length; x++) {
          const file = result.files[x]
          if (file.format === 'MPEG4') {
            const { stream, md5 } = await file.download()
            let size = 0
            for await (const chunk of stream) size += chunk.byteLength
            assertEquals(size, Number(file.size))
            assertEquals(await md5, true)
          }
        }
      })
    })
  })

  describe('Bad Identifier', () => {
    let result
    beforeEach(() => {
      result = new Result('nineteenhundredfiftyeightthoursand')
    })

    it('Metadata', async () => {
      let f
      try {
        await result.metadata()
      } catch (e) {
        f = () => { throw e }
      } finally {
        assertThrows(f, Errors.NullMetadataError)
      }
    })
  })

  describe('Upstream Error', () => {
    let result
    beforeEach(() => {
      result = new Result('night_of_the_living_dead')
      result.metadataURL.substring(0, result.metadataURL.length - 5)
    })

    it('Metadata', async () => {
      let f
      try {
        await result.metadata()
      } catch (e) {
        f = () => { throw e }
      } finally {
        assertThrows(f)
      }
    })
  })

  it('Type', () => {
    assertThrows(() => new Result(undefined))
  })
})
