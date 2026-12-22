import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, refreshSession, setAccessToken } from './client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
});

describe('api client', () => {
  it('sends the in-memory access token as a Bearer header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('abc');
    await api('/tickets');
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer abc');
  });

  it('shares one refresh request between concurrent callers (rotation-safe)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json(200, { accessToken: 'new', user: { id: 1, email: 'a@b.c', fullName: 'A', role: 'user' } }));
    vi.stubGlobal('fetch', fetchMock);
    const [a, b] = await Promise.all([refreshSession(), refreshSession()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a?.accessToken).toBe('new');
    expect(b).toBe(a);
  });

  it('refreshes once on 401 and retries the request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: { message: 'expired' } }))
      .mockResolvedValueOnce(json(200, { accessToken: 'fresh', user: { id: 1, email: 'a@b.c', fullName: 'A', role: 'user' } }))
      .mockResolvedValueOnce(json(200, { data: [] }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('stale');

    const result = await api<{ data: unknown[] }>('/tickets');
    expect(result).toEqual({ data: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const retryInit = fetchMock.mock.calls[2]![1] as RequestInit;
    expect((retryInit.headers as Record<string, string>).Authorization).toBe('Bearer fresh');
  });

  it('throws an ApiError with the server message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(403, { error: { message: 'Nope' } })));
    await expect(api('/users')).rejects.toMatchObject({ status: 403, message: 'Nope' });
  });
});
