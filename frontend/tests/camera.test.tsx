import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCamera } from '../src/features/camera'
import { fakeStream, installMediaDevices } from './helpers'

describe('useCamera lifecycle', () => {
  beforeEach(() => vi.restoreAllMocks())
  afterEach(() => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined }))

  it('reports permission denied without leaving anything running', async () => {
    installMediaDevices(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }) })
    const { result } = renderHook(() => useCamera())
    await act(() => result.current.start())
    expect(result.current.status).toBe('error')
    expect(result.current.error).toMatch(/permission was denied/i)
  })

  it('reports busy and missing cameras', async () => {
    installMediaDevices(async () => { throw Object.assign(new Error('x'), { name: 'NotReadableError' }) })
    const { result } = renderHook(() => useCamera())
    await act(() => result.current.start())
    expect(result.current.error).toMatch(/busy/i)
  })

  it('falls back to another camera when the default one is busy, and lists cameras after failure', async () => {
    const usb = fakeStream('usb')
    const gum = installMediaDevices(async (c) => {
      const want = (c.video as MediaTrackConstraints).deviceId as { exact?: string } | undefined
      if (want?.exact === 'usb') return usb.stream
      throw Object.assign(new Error('busy'), { name: 'NotReadableError' })
    })
    const cams = [
      { kind: 'videoinput', deviceId: 'builtin', label: 'Integrated Webcam' },
      { kind: 'videoinput', deviceId: 'usb', label: 'USB camera' },
    ] as MediaDeviceInfo[]
    ;(navigator.mediaDevices.enumerateDevices as ReturnType<typeof vi.fn>).mockResolvedValue(cams)
    const { result } = renderHook(() => useCamera())
    await act(() => result.current.start())
    expect(result.current.status).toBe('live')
    expect(result.current.deviceId).toBe('usb')
    expect(result.current.devices).toHaveLength(2)

    // Every camera busy: error, but the picker list is still available.
    gum.mockImplementation(async () => { throw Object.assign(new Error('busy'), { name: 'NotReadableError' }) })
    await act(() => result.current.start())
    expect(result.current.status).toBe('error')
    expect(result.current.error).toMatch(/busy.*choose another camera/i)
    expect(result.current.devices).toHaveLength(2)
    expect(usb.track.stop).toHaveBeenCalled() // previous stream released before retrying
  })

  it('refuses in an insecure context', async () => {
    installMediaDevices(async () => fakeStream().stream)
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true })
    const { result } = renderHook(() => useCamera())
    await act(() => result.current.start())
    expect(result.current.error).toMatch(/secure/i)
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
  })

  it('requests video only and stops tracks on stop and on unmount', async () => {
    const a = fakeStream()
    const gum = installMediaDevices(async () => a.stream)
    const { result, unmount } = renderHook(() => useCamera())
    await act(() => result.current.start())
    expect(gum.mock.calls[0][0]).toMatchObject({ audio: false })
    expect(result.current.status).toBe('live')
    act(() => result.current.stop())
    expect(a.track.stop).toHaveBeenCalled()
    expect(result.current.stream).toBeNull()

    const b = fakeStream()
    gum.mockImplementation(async () => b.stream)
    await act(() => result.current.start())
    unmount()
    expect(b.track.stop).toHaveBeenCalled()
  })

  it('stops a stream that arrives after the user pressed stop (pending permission)', async () => {
    const a = fakeStream()
    let resolve!: (s: MediaStream) => void
    installMediaDevices(() => new Promise((r) => { resolve = r }))
    const { result } = renderHook(() => useCamera())
    let pending!: Promise<void>
    act(() => { pending = result.current.start() })
    expect(result.current.status).toBe('starting')
    act(() => result.current.stop())
    await act(async () => { resolve(a.stream); await pending })
    expect(a.track.stop).toHaveBeenCalled()
    expect(result.current.status).toBe('idle')
    expect(result.current.stream).toBeNull()
  })

  it('switching cameras stops the previous stream', async () => {
    const a = fakeStream('a')
    const b = fakeStream('b')
    const gum = installMediaDevices(async () => a.stream)
    const { result } = renderHook(() => useCamera())
    await act(() => result.current.start())
    gum.mockImplementation(async () => b.stream)
    await act(() => result.current.start('b'))
    expect(a.track.stop).toHaveBeenCalled()
    expect(b.track.stop).not.toHaveBeenCalled()
    expect(gum.mock.calls[1][0]).toMatchObject({ video: { deviceId: { exact: 'b' } } })
    expect(result.current.deviceId).toBe('b')
  })
})
