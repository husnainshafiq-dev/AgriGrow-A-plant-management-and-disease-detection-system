import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadOfflineAssets } from '../offlineInstaller';

beforeEach(() => {
    localStorage.clear();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

it('does not mark the offline detector installed when a required file fails to download', async () => {
    const cache = { match: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) };
    vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue(cache) });
    vi.stubGlobal('fetch', vi.fn((url) => {
        if (url.includes('model.json')) {
            return Promise.resolve(new Response(JSON.stringify({
                weightsManifest: [{ paths: ['group1-shard1of1.bin'] }],
            }), { status: 200 }));
        }
        return Promise.resolve(new Response('Missing', { status: 404 }));
    }));

    await expect(downloadOfflineAssets()).rejects.toThrow('Download failed');
    expect(localStorage.getItem('agrigrow_model_version')).toBeNull();
});
