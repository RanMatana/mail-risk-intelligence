import type { ApiError, EmailDetail, EmailSummary, Graph, Health } from '../../../shared/schema.ts'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, init)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new Error('The server is not responding. Check that it is running.')
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok || body === null) {
    // A proxy in front of a stopped server answers with an empty 500.
    throw new Error((body as ApiError | null)?.error?.message ?? 'The server is not responding. Check that it is running.')
  }
  return body as T
}

export const api = {
  health: (signal?: AbortSignal) => request<Health>('/health', { signal }),
  emails: (signal?: AbortSignal) => request<EmailSummary[]>('/emails', { signal }),
  email: (id: string, signal?: AbortSignal) => request<EmailDetail>(`/emails/${encodeURIComponent(id)}`, { signal }),
  graph: (signal?: AbortSignal) => request<Graph>('/graph', { signal }),
  addText: (text: string) =>
    request<EmailSummary>('/emails', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }),
  addFile: (file: File) =>
    request<EmailSummary>('/emails/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
      body: file,
    }),
  reprocess: (id: string) => request<EmailDetail>(`/emails/${encodeURIComponent(id)}/reprocess`, { method: 'POST' }),
}
