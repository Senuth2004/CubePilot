import { useCallback, useEffect, useRef, useState } from 'react'
import type { RGB } from './editor'

export type CameraStatus = 'idle' | 'starting' | 'live' | 'error'

export function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera permission was denied. Allow camera access for this site in your browser settings, then try again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No suitable camera was found. Check that a webcam is connected.'
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is busy or failed to start. Close other apps using the webcam (video calls, OBS) and retry.'
    default:
      return 'Could not start the camera. You can still enter colours manually.'
  }
}

export function cameraUnsupportedReason(): string | null {
  if (!window.isSecureContext) return 'Camera access needs a secure page (https:// or http://localhost).'
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser does not support camera access.'
  return null
}

const stopAll = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop())

/**
 * Camera lifecycle. Every start() gets a request number; a stream that arrives
 * after stop()/unmount/another start() is stopped immediately, so the webcam
 * light never stays on by accident.
 */
export function useCamera() {
  const [status, setStatus] = useState<CameraStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
  const request = useRef(0)
  const streamRef = useRef<MediaStream | null>(null)

  const release = () => {
    stopAll(streamRef.current)
    streamRef.current = null
    setStream(null)
  }

  const start = useCallback(async (id?: string) => {
    const unsupported = cameraUnsupportedReason()
    if (unsupported) { setStatus('error'); setError(unsupported); return }
    const req = ++request.current
    release()
    setStatus('starting')
    setError(null)
    const size = { width: { ideal: 1280 }, height: { ideal: 720 } }
    const open = (video: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ audio: false, video })
    const listCams = async () => ((await navigator.mediaDevices.enumerateDevices?.()) ?? []).filter((d) => d.kind === 'videoinput')
    let s: MediaStream | null = null
    let lastError: unknown
    try {
      s = await open(id ? { deviceId: { exact: id }, ...size } : { facingMode: { ideal: 'environment' }, ...size })
    } catch (e) {
      lastError = e
    }
    // Default camera busy (e.g. held by another app) or missing: try the other cameras.
    const retryable = ['NotReadableError', 'AbortError', 'NotFoundError', 'OverconstrainedError']
    if (!s && !id && retryable.includes((lastError as { name?: string })?.name ?? '')) {
      for (const cam of await listCams()) {
        if (!cam.deviceId || req !== request.current) continue
        try { s = await open({ deviceId: { exact: cam.deviceId }, ...size }); break } catch (e) { lastError = e }
      }
    }
    if (req !== request.current) { stopAll(s); return }
    // List cameras even after a failure, so the user can pick another one.
    const cams = await listCams().catch(() => [])
    if (req !== request.current) { stopAll(s); return }
    setDevices(cams)
    if (!s) {
      setStatus('error')
      setError(cameraErrorMessage(lastError) + (cams.length > 1 ? ' Or choose another camera from the list.' : ''))
      return
    }
    const live = s
    streamRef.current = live
    setStream(live)
    setStatus('live')
    const track = live.getVideoTracks()[0]
    track?.addEventListener?.('ended', () => {
      if (streamRef.current !== live) return
      release()
      setStatus('error')
      setError('The camera was disconnected.')
    })
    setDeviceId(track?.getSettings?.().deviceId ?? id ?? '')
  }, [])

  const stop = useCallback(() => {
    request.current++
    release()
    setStatus('idle')
  }, [])

  useEffect(() => () => {
    request.current++
    stopAll(streamRef.current)
    streamRef.current = null
  }, [])

  return { status, error, stream, devices, deviceId, start, stop }
}

/** Crop the guide square from the actual video pixels (never mirrored) to a bounded JPEG. */
export function captureFace(video: HTMLVideoElement, rect: { x: number; y: number; size: number }, out = 300): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = out
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('Canvas is not available.'))
  ctx.drawImage(video, rect.x, rect.y, rect.size, rect.size, 0, 0, out, out)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the frame.'))), 'image/jpeg', 0.92))
}

/**
 * Cheap in-browser preview: average a small patch at each cell centre. Nothing leaves the browser.
 * Returns null if the canvas can't be read (e.g. no 2D canvas support).
 */
export function samplePreview(canvas: HTMLCanvasElement, video: HTMLVideoElement, rect: { x: number; y: number; size: number }): RGB[] | null {
  const n = 30
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(video, rect.x, rect.y, rect.size, rect.size, 0, 0, n, n)
  const data = ctx.getImageData(0, 0, n, n).data
  return Array.from({ length: 9 }, (_, i) => {
    const cx = (i % 3) * 10 + 5
    const cy = Math.floor(i / 3) * 10 + 5
    let r = 0, g = 0, b = 0, k = 0
    for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) {
      const o = (y * n + x) * 4
      r += data[o]; g += data[o + 1]; b += data[o + 2]; k++
    }
    return [Math.round(r / k), Math.round(g / k), Math.round(b / k)] as RGB
  })
}
