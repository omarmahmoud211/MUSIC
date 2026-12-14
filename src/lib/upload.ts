import { Upload } from 'tus-js-client'
import { NO_ANSWER, NO_SERVER } from './errors.ts'
import { MEDIA_BUCKET } from './media.ts'
import { supabase, supabaseUrl } from './supabase.ts'

// Uploads a big file (a song) in pieces. A piece that fails is sent again by
// itself, so a shaky connection does not start the whole upload over, and the
// screen can show how far along it is. Small files (covers) do not need this.

// The storage service takes pieces of exactly this size.
const PIECE_BYTES = 6 * 1024 * 1024
// How long to wait before each new try of a failed piece, in milliseconds.
const TRY_AGAIN_AFTER = [0, 3000, 5000, 10000, 20000]

// Big uploads go to the storage service's own address, as its documentation
// asks. (The project's normal address takes them too.)
const uploadAddress = `${supabaseUrl.replace('.supabase.co', '.storage.supabase.co')}/storage/v1/upload/resumable`

// What an upload fails with when it was stopped on purpose.
export class UploadStopped extends Error {
  constructor() {
    super('The upload was stopped.')
    this.name = 'UploadStopped'
  }
}

class LoggedOut extends Error {
  constructor() {
    super('You are logged out. Log in again, then upload the file once more.')
    this.name = 'LoggedOut'
  }
}

export interface LargeUploadOptions {
  contentType: string
  // How many seconds a browser may keep its copy of the file.
  cacheControl: string
  // Called with a number from 0 to 1 as the upload moves along.
  onProgress?: (done: number) => void
  // Stops the upload when it fires.
  signal?: AbortSignal
  // What is being uploaded, for the words of a failure. "the song" when left out.
  what?: string
}

// What the upload library reports: the request that failed and the server's
// answer to it, when there was one.
interface UploadFailure extends Error {
  causingError?: Error | null
  originalResponse?: { getStatus(): number; getBody(): string } | null
}

function explainUpload(error: UploadFailure, what: string): Error {
  if (error.causingError instanceof LoggedOut) return error.causingError
  if (!('originalResponse' in error)) return new Error(`Could not upload ${what}. ${error.message}`)
  const response = error.originalResponse
  // No answer at all: the connection dropped and the new tries did not help.
  if (!response) return new Error(NO_ANSWER)
  const status = response.getStatus()
  const body = response.getBody().trim()
  if (status === 401 || status === 403) return new Error(`Could not upload ${what}. Only the admin may do this.`)
  if (status === 413 || /maximum|too large|exceed/i.test(body)) return new Error(`Could not upload ${what}. The file is too big.`)
  return new Error(`Could not upload ${what}. The server answered: ${body || status}`)
}

// Puts `file` at `path` in the media bucket. The path must be new: a file that
// is already there is never replaced.
export function uploadLarge(path: string, file: Blob, options: LargeUploadOptions): Promise<void> {
  const client = supabase
  if (!client) return Promise.reject(new Error(NO_SERVER))
  const { signal } = options
  if (signal?.aborted) return Promise.reject(new UploadStopped())

  return new Promise((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: uploadAddress,
      chunkSize: PIECE_BYTES,
      retryDelays: TRY_AGAIN_AFTER,
      uploadDataDuringCreation: true,
      // Every upload goes to a new place, so an unfinished one from an earlier
      // visit must never be picked up again.
      storeFingerprintForResuming: false,
      metadata: {
        bucketName: MEDIA_BUCKET,
        objectName: path,
        contentType: options.contentType,
        cacheControl: options.cacheControl,
      },
      // A login lasts an hour and renews itself, so each piece is sent with
      // the login of that moment.
      async onBeforeRequest(request) {
        const { data } = await client.auth.getSession()
        if (!data.session) throw new LoggedOut()
        request.setHeader('authorization', `Bearer ${data.session.access_token}`)
      },
      onShouldRetry(error) {
        const failure = error as UploadFailure
        if (failure.causingError instanceof LoggedOut) return false
        const status = failure.originalResponse?.getStatus() ?? 0
        // A plain "no" is not asked again. 409 and 423 mean "busy, ask again".
        return status < 400 || status >= 500 || status === 409 || status === 423
      },
      onProgress(sent, total) {
        options.onProgress?.(total > 0 ? sent / total : 0)
      },
      onSuccess() {
        signal?.removeEventListener('abort', stop)
        resolve()
      },
      onError(error) {
        signal?.removeEventListener('abort', stop)
        reject(explainUpload(error, options.what ?? 'the song'))
      },
    })

    function stop() {
      // true: the server also throws away the pieces it already has.
      void upload.abort(true).catch(() => undefined)
      reject(new UploadStopped())
    }
    signal?.addEventListener('abort', stop, { once: true })
    upload.start()
  })
}
