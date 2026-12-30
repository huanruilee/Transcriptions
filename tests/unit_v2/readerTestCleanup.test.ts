import { it, expect, vi } from 'vitest';
import { readerTestCleanup } from './helpers/readerTestCleanup';

it('timeout teardown and a late finally share one cancel/drain/restore owner', async () => {
  let release!: () => void;
  const pending = new Promise<void>(done => { release = done; });
  const calls: string[] = [];
  const host = { fetch: () => 'native' };
  const first = vi.spyOn(host, 'fetch').mockReturnValue('first');
  const cleanup = readerTestCleanup(() => calls.push('cancel'), async () => {
    await pending; calls.push('drained');
  }, () => { first.mockRestore(); calls.push('restored'); });
  // Equivalent to Vitest afterEach starting while the timed-out body is suspended.
  const teardown = cleanup();
  expect(host.fetch()).toBe('first');
  expect(calls).toEqual(['cancel']);
  release();
  await teardown;
  const second = vi.spyOn(host, 'fetch').mockReturnValue('second');
  try {
    // A late continuation must never restore globals now owned by the next case.
    await cleanup();
    expect(host.fetch()).toBe('second');
    expect(calls).toEqual(['cancel', 'drained', 'restored']);
  } finally { second.mockRestore(); }
});
