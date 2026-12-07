/**
 * Meeting-audio recording, end to end in real Chromium: the sharing picker, the
 * Web Audio mix, MediaRecorder's 30-second chunks, the encrypted IndexedDB
 * outbox and the ordered chunk upload, against a fake recording API.
 *
 * A headless runner has no meeting to share, so `getDisplayMedia` and
 * `getUserMedia` return known tones: 440 Hz stands for the remote participants,
 * 1000 Hz for the user's microphone. The uploaded chunks are decoded back in the
 * browser and checked for both tones, which proves both sides reached the file.
 */
import { expect, test, type Page, type Route } from '@playwright/test'
import { mockApi } from '../../scripts/guide/mock-api'

const SESSION_ID = 'rec-e2e-meeting'
const MEETING_HZ = 440
const MIC_HZ = 1000
const REPLACEMENT_MIC_HZ = 1500
/** A frequency neither source plays: the noise floor the tones are judged against. */
const QUIET_HZ = 3100
/** WebM files start with the EBML magic number; only chunk 0 carries the header. */
const EBML_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3])

interface FakeBackend {
  chunks: Map<number, Buffer>
  created: unknown[]
  completed: number
}

interface MeetingProbe {
  displayOptions: unknown
  getUserMediaCalls: number
}

function json(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
}

function sessionBody(status: string): Record<string, unknown> {
  const now = new Date().toISOString()
  return {
    id: SESSION_ID,
    organization_id: 'org-e2e',
    user_id: '00000000-0000-4000-8000-000000000001',
    status,
    mime_type: 'audio/webm',
    total_duration: 0,
    capture_source: 'mixed_audio',
    created_at: now,
    updated_at: now,
  }
}

/** Pulls `seq` and the file bytes out of a chunk upload's multipart body. */
function parseChunkUpload(contentType: string, body: Buffer): { seq: number; data: Buffer } {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType)
  if (!match) throw new Error(`no multipart boundary in "${contentType}"`)
  const delimiter = Buffer.from(`--${match[1] ?? match[2]}`)
  let seq = -1
  let data: Buffer | null = null
  let start = body.indexOf(delimiter)
  // A chunk upload has two parts; the bound only guards against a malformed body.
  for (let part = 0; part < 8 && start !== -1; part++) {
    const next = body.indexOf(delimiter, start + delimiter.length)
    if (next === -1) break
    // Each part sits between "--boundary\r\n" and "\r\n--boundary".
    const section = body.subarray(start + delimiter.length + 2, next - 2)
    const headerEnd = section.indexOf('\r\n\r\n')
    const headers = section.subarray(0, headerEnd).toString('utf8')
    const content = section.subarray(headerEnd + 4)
    if (/name="seq"/.test(headers)) seq = Number(content.toString('utf8'))
    if (/name="file"/.test(headers)) data = Buffer.from(content)
    start = next
  }
  if (seq < 0 || !data) throw new Error('chunk upload is missing seq or file')
  return { seq, data }
}

/** Answers the recording endpoints and keeps every uploaded chunk. */
async function fakeRecordingBackend(page: Page): Promise<FakeBackend> {
  const backend: FakeBackend = { chunks: new Map(), created: [], completed: 0 }
  // Registered after mockApi, so it answers first for these paths.
  await page.route('**/api/v1/recordings**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, '')
    const method = request.method()

    if (method === 'GET' && path === '/recordings/active') return json(route, { error: 'not_found' }, 404)
    if (method === 'GET' && path === '/recordings/interrupted') return json(route, { items: [] })
    if (method === 'POST' && path === '/recordings') {
      backend.created.push(request.postDataJSON())
      return json(route, sessionBody('recording'), 201)
    }
    if (method === 'POST' && path === `/recordings/${SESSION_ID}/chunks`) {
      const { seq, data } = parseChunkUpload(
        request.headers()['content-type'] ?? '',
        request.postDataBuffer() ?? Buffer.alloc(0),
      )
      backend.chunks.set(seq, data)
      return json(route, { status: 'stored' }, 201)
    }
    if (method === 'POST' && path === `/recordings/${SESSION_ID}/complete`) {
      backend.completed++
      return json(route, sessionBody('completing'))
    }
    if (method === 'POST' && /^\/recordings\/[^/]+\/(heartbeat|pause|resume|release)$/.test(path)) {
      return json(route, sessionBody('recording'))
    }
    return json(route, { error: 'not_found' }, 404)
  })
  return backend
}

/**
 * Replaces the shared meeting and the microphone with tones, and exposes the
 * two things a user does to a running capture: press the browser's "Stop
 * sharing", and lose the microphone. `track.stop()` alone fires no `ended`
 * event, so both dispatch it the way the browser does.
 */
async function fakeMeetingAndMicrophone(page: Page): Promise<void> {
  await page.addInitScript(
    ({ meetingHz, micHz }) => {
      const probe = {
        displayOptions: null as unknown,
        getUserMediaCalls: 0,
        micHz,
        display: null as MediaStream | null,
        mic: null as MediaStream | null,
      }
      let toneContext: AudioContext | null = null
      function tone(hz: number): MediaStream {
        toneContext ??= new AudioContext()
        void toneContext.resume()
        const oscillator = toneContext.createOscillator()
        oscillator.frequency.value = hz
        const gain = toneContext.createGain()
        gain.gain.value = 0.3
        const destination = toneContext.createMediaStreamDestination()
        oscillator.connect(gain).connect(destination)
        oscillator.start()
        return destination.stream
      }
      function end(stream: MediaStream | null) {
        for (const track of stream?.getTracks() ?? []) {
          track.stop()
          track.dispatchEvent(new Event('ended'))
        }
      }

      const devices = navigator.mediaDevices
      devices.enumerateDevices = async () =>
        [{ deviceId: 'e2e-mic', groupId: 'e2e', kind: 'audioinput', label: 'E2E microphone' }] as MediaDeviceInfo[]
      devices.getUserMedia = async () => {
        probe.getUserMediaCalls++
        probe.mic = tone(probe.micHz)
        return probe.mic
      }
      devices.getDisplayMedia = async (options?: DisplayMediaStreamOptions) => {
        probe.displayOptions = options ?? null
        const canvas = document.createElement('canvas')
        canvas.width = 16
        canvas.height = 16
        canvas.getContext('2d')?.fillRect(0, 0, 16, 16)
        const video = canvas.captureStream(1).getVideoTracks()[0]
        const audio = tone(meetingHz).getAudioTracks()[0]
        probe.display = new MediaStream([video, audio])
        return probe.display
      }

      Object.assign(window, {
        __meeting: probe,
        __stopSharing: () => end(probe.display),
        __unplugMicrophone: (nextHz: number) => {
          probe.micHz = nextHz
          end(probe.mic)
        },
      })
    },
    { meetingHz: MEETING_HZ, micHz: MIC_HZ },
  )
}

async function readProbe(page: Page): Promise<MeetingProbe> {
  return page.evaluate(() => {
    const probe = (window as unknown as { __meeting: MeetingProbe }).__meeting
    return { displayOptions: probe.displayOptions, getUserMediaCalls: probe.getUserMediaCalls }
  })
}

async function openRecorder(page: Page): Promise<FakeBackend> {
  await page.addInitScript(() => {
    window.localStorage.setItem('voxis-lang-v2', 'en')
  })
  await mockApi(page)
  const backend = await fakeRecordingBackend(page)
  await fakeMeetingAndMicrophone(page)
  await page.goto('/record')
  await expect(page.getByRole('heading', { name: 'Ready to record' })).toBeVisible()
  return backend
}

async function startMeetingRecording(page: Page): Promise<void> {
  await page.getByRole('radio', { name: /meeting audio/i }).click()
  await page.getByRole('button', { name: 'Start Recording' }).click()
  await page.getByRole('button', { name: /I have consent/ }).click()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
}

/** The uploaded chunks in sequence order; fails on a gap or a duplicate start. */
function stitched(backend: FakeBackend): Buffer {
  const seqs = [...backend.chunks.keys()].sort((a, b) => a - b)
  expect(seqs, 'chunk sequence numbers').toEqual(seqs.map((_, index) => index))
  expect(backend.chunks.get(0)?.subarray(0, 4).equals(EBML_MAGIC), 'chunk 0 is a WebM header').toBe(true)
  return Buffer.concat(seqs.map((seq) => backend.chunks.get(seq) as Buffer))
}

/**
 * Decodes the recording in the browser and measures each frequency with a
 * Goertzel filter over short windows (short, so a slight clock drift between
 * audio contexts cannot walk a tone out of its bin).
 */
async function measureTones(
  page: Page,
  webm: Buffer,
  frequencies: number[],
): Promise<{ seconds: number; levels: Record<number, number> }> {
  return page.evaluate(
    async ({ base64, frequencies }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
      const decoder = new OfflineAudioContext(1, 1, 48_000)
      const buffer = await decoder.decodeAudioData(bytes.buffer)
      const samples = buffer.getChannelData(0)
      const windowSize = 4096
      const windows = Math.floor(samples.length / windowSize)
      const levels: Record<number, number> = {}
      for (const hz of frequencies) {
        const coefficient = 2 * Math.cos((2 * Math.PI * hz) / buffer.sampleRate)
        let total = 0
        for (let w = 0; w < windows; w++) {
          let previous = 0
          let beforePrevious = 0
          for (let i = w * windowSize; i < (w + 1) * windowSize; i++) {
            const current = samples[i] + coefficient * previous - beforePrevious
            beforePrevious = previous
            previous = current
          }
          const power = previous * previous + beforePrevious * beforePrevious - coefficient * previous * beforePrevious
          total += Math.sqrt(Math.max(0, power)) / windowSize
        }
        levels[hz] = windows > 0 ? total / windows : 0
      }
      return { seconds: buffer.duration, levels }
    },
    { base64: webm.toString('base64'), frequencies },
  )
}

function expectTone(levels: Record<number, number>, hz: number) {
  expect(levels[hz], `${hz} Hz should stand well above the ${QUIET_HZ} Hz floor`).toBeGreaterThan(
    10 * levels[QUIET_HZ] + 1e-4,
  )
}

test.describe('meeting audio recording', () => {
  test('records both sides of a meeting across a chunk boundary', async ({ page }) => {
    const backend = await openRecorder(page)
    await startMeetingRecording(page)

    // Past the first 30-second chunk, so the file is stitched from two pieces.
    await page.waitForTimeout(33_000)
    await page.getByRole('button', { name: 'Stop' }).click()
    await expect(page).toHaveURL(/\/library$/, { timeout: 30_000 })

    expect(backend.created).toEqual([expect.objectContaining({ capture_source: 'mixed_audio' })])
    expect(backend.completed).toBe(1)
    expect(backend.chunks.size).toBeGreaterThanOrEqual(2)

    const probe = await readProbe(page)
    expect(probe.displayOptions).toMatchObject({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: { frameRate: { max: 5 } },
      systemAudio: 'include',
    })

    const { seconds, levels } = await measureTones(page, stitched(backend), [MEETING_HZ, MIC_HZ, QUIET_HZ])
    expect(seconds).toBeGreaterThan(30)
    expect(seconds).toBeLessThan(40)
    expectTone(levels, MEETING_HZ)
    expectTone(levels, MIC_HZ)
  })

  test('pressing "Stop sharing" mid-meeting saves what was recorded', async ({ page }) => {
    const backend = await openRecorder(page)
    await startMeetingRecording(page)

    await page.waitForTimeout(4_000)
    await page.evaluate(() => (window as unknown as { __stopSharing: () => void }).__stopSharing())

    await expect(page.getByText('The shared audio source stopped. Voxis is saving the recording.')).toBeVisible()
    await expect(page).toHaveURL(/\/library$/, { timeout: 30_000 })
    expect(backend.completed).toBe(1)

    const { seconds, levels } = await measureTones(page, stitched(backend), [MEETING_HZ, QUIET_HZ])
    expect(seconds).toBeGreaterThan(2)
    expectTone(levels, MEETING_HZ)
  })

  test('a microphone that drops out mid-meeting is re-opened and mixed back in', async ({ page }) => {
    const backend = await openRecorder(page)
    await startMeetingRecording(page)
    await page.waitForTimeout(3_000)
    const callsBefore = (await readProbe(page)).getUserMediaCalls

    await page.evaluate(
      (hz) => (window as unknown as { __unplugMicrophone: (hz: number) => void }).__unplugMicrophone(hz),
      REPLACEMENT_MIC_HZ,
    )
    await expect(page.getByText('Meeting audio will continue without your microphone.')).toBeVisible()
    await expect(page.getByText('Your microphone is back. Your voice is being recorded again.')).toBeVisible()
    expect((await readProbe(page)).getUserMediaCalls).toBe(callsBefore + 1)

    // The meeting kept recording throughout.
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
    await page.waitForTimeout(4_000)
    await page.getByRole('button', { name: 'Stop' }).click()
    await expect(page).toHaveURL(/\/library$/, { timeout: 30_000 })

    const { levels } = await measureTones(page, stitched(backend), [MEETING_HZ, REPLACEMENT_MIC_HZ, QUIET_HZ])
    expectTone(levels, MEETING_HZ)
    expectTone(levels, REPLACEMENT_MIC_HZ)
  })
})
