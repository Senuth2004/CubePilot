import type { Lab } from '../cube/colors'
import type { Move } from '../cube/model'
import { isMove } from '../cube/model'
import type { RGB } from '../features/editor'

export interface Issue { code: string; message: string }
export interface SolveResponse {
  moves: Move[]
  moveCount: number
  alreadySolved: boolean
  algorithm: string
  metric: string
}
export interface ScanCell { index: number; rgb: RGB; lab: Lab; quality: number }
export interface ScanResponse {
  version: number
  width: number
  height: number
  cells: ScanCell[]
  warnings: Issue[]
}

export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly issues: Issue[]
  constructor(code: string, message: string, status = 0, issues: Issue[] = []) {
    super(message)
    this.code = code
    this.status = status
    this.issues = issues
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, init)
  } catch {
    throw new ApiError('NETWORK', 'Cannot reach the CubePilot backend. Is it running on port 8000?')
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const e = body?.error
    throw new ApiError(e?.code ?? 'HTTP_ERROR', e?.message ?? `Request failed (${res.status}).`, res.status, e?.issues ?? [])
  }
  return body as T
}

export const health = () => request<{ status: string }>('/api/health')

export async function solveCube(state: string): Promise<SolveResponse> {
  const r = await request<SolveResponse>('/api/solve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state }),
  })
  if (!Array.isArray(r.moves) || !r.moves.every(isMove)) {
    throw new ApiError('BAD_RESPONSE', 'The backend returned an unexpected move list.')
  }
  return r
}

export async function scanFace(image: Blob): Promise<ScanResponse> {
  const form = new FormData()
  form.append('image', image, 'face.jpg')
  const r = await request<ScanResponse>('/api/scan-face', { method: 'POST', body: form })
  if (r.cells?.length !== 9) throw new ApiError('BAD_RESPONSE', 'The backend returned an incomplete scan.')
  return r
}
