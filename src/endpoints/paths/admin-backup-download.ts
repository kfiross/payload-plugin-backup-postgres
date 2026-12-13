import type { Endpoint, PayloadRequest } from 'payload'
import { zstdDecompressSync } from 'node:zlib'

import type { BackupPluginOptions } from '../../types'

import {
  getResolvedCronBackupSettings,
  resolveBackupBlobAccess,
  resolveBackupBlobToken,
} from '../../core/backupSettings'
import { isBackupStorageConfigured, resolveBackupStorage } from '../../core/storage'
import { requireBackupAdmin } from '../shared'

function queryParam(req: PayloadRequest, key: string): string {
  const fromPayload = req.searchParams.get(key)
  if (fromPayload) {
    return fromPayload.trim()
  }
  try {
    return new URL((req as unknown as Request).url).searchParams.get(key)?.trim() || ''
  } catch {
    return ''
  }
}

function decompressGzipStream(stream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const decompression = new DecompressionStream('gzip')
  const writer = decompression.writable.getWriter()
  return stream.pipeThrough({
    readable: decompression.readable,
    writable: new WritableStream<Uint8Array>({
      write(chunk) {
        return writer.write(new Uint8Array(chunk))
      },
      close() {
        return writer.close()
      },
      abort(reason) {
        return writer.abort(reason)
      },
    }),
  })
}

/**
 * Authenticated download of a backup archive. Streams via Vercel Blob `get` (private + public) and
 * optionally anonymous `fetch` of the list `downloadUrl` for public blobs. Pass `url` and
 * `downloadUrl` from `list()` so the correct public/private hostname is used.
 */
export function createAdminBackupDownloadEndpoint(options: BackupPluginOptions): Endpoint {
  return {
    handler: async (req) => {
      const auth = await requireBackupAdmin(req, options)
      if (auth instanceof Response) {
        return auth
      }

      const { payload } = req
      const settings = await getResolvedCronBackupSettings(payload)
      const token = resolveBackupBlobToken(settings).trim()
      if (!isBackupStorageConfigured(token)) {
        return new Response('Service unavailable', { status: 503 })
      }

      const pathname = queryParam(req, 'pathname')
      if (!pathname.startsWith('backups/')) {
        return new Response('Invalid pathname', { status: 400 })
      }

      const blobUrl = queryParam(req, 'url')
      const downloadUrl = queryParam(req, 'downloadUrl')

      const storage = resolveBackupStorage({
        blobAccess: resolveBackupBlobAccess(settings),
        blobToken: token,
      })
      const opened = await storage.openDownloadStream({
        downloadUrl: downloadUrl || undefined,
        pathname,
        url: blobUrl || undefined,
      })

      if (!opened) {
        payload.logger.warn({ pathname }, '[backup-download] Blob not found or unreadable')
        return new Response('Backup not found', { status: 404 })
      }

      const isCompressedJson = pathname.endsWith('.json.gz')
      const isZstdJson = pathname.endsWith('.json.zst')
      if (isZstdJson) {
        const compressed = Buffer.from(await new Response(opened.stream).arrayBuffer())
        const decompressed = zstdDecompressSync(compressed)
        const filename = pathname.split('/').pop() || 'backup'
        const downloadFilename = filename.slice(0, -'.zst'.length)
        const safeName = downloadFilename.replace(/["\r\n]/g, '_')
        return new Response(decompressed, {
          headers: {
            'Content-Disposition': `attachment; filename="${safeName}"`,
            'Content-Type': 'application/json',
          },
        })
      }
      const downloadStream = isCompressedJson ? decompressGzipStream(opened.stream) : opened.stream
      const filename = pathname.split('/').pop() || 'backup'
      const downloadFilename = isCompressedJson ? filename.slice(0, -'.gz'.length) : filename
      const safeName = downloadFilename.replace(/["\r\n]/g, '_')
      return new Response(downloadStream, {
        headers: {
          'Content-Disposition': `attachment; filename="${safeName}"`,
          'Content-Type':
            isCompressedJson ? 'application/json' : (
              opened.contentType || 'application/octet-stream'
            ),
        },
      })
    },
    method: 'get',
    path: '/backup-postgres/admin/backup-download',
  }
}
