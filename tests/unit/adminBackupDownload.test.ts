import type { PayloadRequest } from 'payload'

import { gzipSync, zstdCompressSync } from 'node:zlib'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BackupPluginOptions } from '../../src/types'

const mocks = vi.hoisted(() => ({
  getResolvedCronBackupSettings: vi.fn(),
  isBackupStorageConfigured: vi.fn(),
  openDownloadStream: vi.fn(),
  requireBackupAdmin: vi.fn(),
  resolveBackupBlobAccess: vi.fn(),
  resolveBackupBlobToken: vi.fn(),
  resolveBackupStorage: vi.fn(),
}))

vi.mock('../../src/core/backupSettings', () => ({
  getResolvedCronBackupSettings: mocks.getResolvedCronBackupSettings,
  resolveBackupBlobAccess: mocks.resolveBackupBlobAccess,
  resolveBackupBlobToken: mocks.resolveBackupBlobToken,
}))

vi.mock('../../src/core/storage', () => ({
  isBackupStorageConfigured: mocks.isBackupStorageConfigured,
  resolveBackupStorage: mocks.resolveBackupStorage,
}))

vi.mock('../../src/endpoints/shared', () => ({
  requireBackupAdmin: mocks.requireBackupAdmin,
}))

import { createAdminBackupDownloadEndpoint } from '../../src/endpoints/paths/admin-backup-download'

describe('admin backup download', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getResolvedCronBackupSettings.mockResolvedValue({})
    mocks.isBackupStorageConfigured.mockReturnValue(true)
    mocks.requireBackupAdmin.mockResolvedValue({})
    mocks.resolveBackupBlobAccess.mockReturnValue('private')
    mocks.resolveBackupBlobToken.mockReturnValue('test-token')
    mocks.resolveBackupStorage.mockReturnValue({ openDownloadStream: mocks.openDownloadStream })
  })

  it('decompresses .json.gz downloads and names them .json', async () => {
    const json = '{"format":"backup"}'
    mocks.openDownloadStream.mockResolvedValue({
      contentType: 'application/gzip',
      stream: new Response(gzipSync(Buffer.from(json))).body,
    })
    const endpoint = createAdminBackupDownloadEndpoint({} as BackupPluginOptions)
    const req = {
      headers: new Headers(),
      payload: { logger: { warn: vi.fn() } },
      searchParams: new URLSearchParams({
        pathname: 'backups/manual---db---host---1.json.gz',
      }),
    }

    const response = await endpoint.handler(req as unknown as PayloadRequest)

    expect(await response.text()).toBe(json)
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="manual---db---host---1.json"',
    )
    expect(response.headers.get('content-type')).toBe('application/json')
  })

  it('decompresses .json.zst downloads and names them .json', async () => {
    const json = '{"format":"backup"}'
    mocks.openDownloadStream.mockResolvedValue({
      contentType: 'application/zstd',
      stream: new Response(zstdCompressSync(Buffer.from(json))).body,
    })
    const endpoint = createAdminBackupDownloadEndpoint({} as BackupPluginOptions)
    const req = {
      headers: new Headers(),
      payload: { logger: { warn: vi.fn() } },
      searchParams: new URLSearchParams({
        pathname: 'backups/manual---db---host---1.json.zst',
      }),
    }

    const response = await endpoint.handler(req as unknown as PayloadRequest)

    expect(await response.text()).toBe(json)
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="manual---db---host---1.json"',
    )
  })

  it('leaves tar.gz downloads compressed', async () => {
    const archive = Buffer.from('tar archive')
    mocks.openDownloadStream.mockResolvedValue({
      contentType: 'application/gzip',
      stream: new Response(archive).body,
    })
    const endpoint = createAdminBackupDownloadEndpoint({} as BackupPluginOptions)
    const req = {
      headers: new Headers(),
      payload: { logger: { warn: vi.fn() } },
      searchParams: new URLSearchParams({ pathname: 'backups/manual---db---host---1.tar.gz' }),
    }

    const response = await endpoint.handler(req as unknown as PayloadRequest)

    expect(Buffer.from(await response.arrayBuffer())).toEqual(archive)
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="manual---db---host---1.tar.gz"',
    )
  })
})
