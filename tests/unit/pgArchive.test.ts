import { gzipSync, zstdCompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { createTarGzip, createTarZstd } from '../../src/core/archive'
import {
  ARCHIVE_FORMAT,
  DATABASE_FILE_NAME,
  loadPgArchive,
  type PgBackupDocument,
} from '../../src/core/pgArchive'

const document: PgBackupDocument = {
  createdAt: '2026-12-05T00:00:00.000Z',
  format: ARCHIVE_FORMAT,
  schema: 'public',
  serverVersion: '17',
  tables: {
    users: { rowCount: 1, rows: '[{"id":1}]' },
  },
  version: 1,
}

const json = JSON.stringify(document)

describe('loadPgArchive', () => {
  it('continues to load legacy raw JSON backups', async () => {
    const archive = await loadPgArchive(Buffer.from(json), 'backup.json')

    expect(archive).toEqual({ doc: document, fileKind: 'json', media: [] })
  })

  it('loads gzipped JSON backups without treating them as tar archives', async () => {
    const archive = await loadPgArchive(gzipSync(Buffer.from(json)), 'backup.json.gz')

    expect(archive).toEqual({ doc: document, fileKind: 'json', media: [] })
  })

  it('loads Zstandard JSON backups', async () => {
    const archive = await loadPgArchive(zstdCompressSync(Buffer.from(json)), 'backup.json.zst')

    expect(archive).toEqual({ doc: document, fileKind: 'json', media: [] })
  })

  it('continues to load tar.gz backups containing database JSON and media', async () => {
    const media = { name: 'media/image.png', content: Buffer.from('image') }
    const bytes = await createTarGzip([
      { name: DATABASE_FILE_NAME, content: Buffer.from(json) },
      media,
    ])
    const archive = await loadPgArchive(bytes, 'backup.tar.gz')

    expect(archive).toEqual({
      doc: document,
      fileKind: 'tar-gzip',
      media: [{ name: 'image.png', content: media.content }],
    })
  })

  it('loads tar.zst backups containing database JSON and media', async () => {
    const media = { name: 'media/image.png', content: Buffer.from('image') }
    const bytes = await createTarZstd([
      { name: DATABASE_FILE_NAME, content: Buffer.from(json) },
      media,
    ])
    const archive = await loadPgArchive(bytes, 'backup.tar.zst')

    expect(archive).toEqual({
      doc: document,
      fileKind: 'tar-zstd',
      media: [{ name: 'image.png', content: media.content }],
    })
  })
})
