import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const latestUrl = '/api/market/prices/latest';
const savedRate = { cropName: 'wheat', market: 'Vehari Mandi', price: { average: 4000 } };

describe('market price snapshot storage', () => {
    beforeEach(() => {
        localStorage.clear();
        vi.resetModules();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('restores saved AMIS data after a module reload without IndexedDB', async () => {
        vi.stubGlobal('indexedDB', undefined);
        const first = await import('../marketPriceCache');
        expect(await first.saveMarketResponse(latestUrl, [savedRate])).toBe(true);

        vi.resetModules();
        const reopened = await import('../marketPriceCache');
        expect(reopened.getLocalMarketResponse(latestUrl)?.data).toEqual([savedRate]);
        expect((await reopened.getCachedMarketResponse(latestUrl))?.data).toEqual([savedRate]);
    });

    it('finishes an offline cache read when IndexedDB never opens', async () => {
        vi.useFakeTimers();
        vi.stubGlobal('indexedDB', { open: vi.fn(() => ({})) });
        const cache = await import('../marketPriceCache');
        const read = cache.getCachedMarketResponse(latestUrl);
        await vi.advanceTimersByTimeAsync(1500);
        expect(await read).toBeNull();
    });

    it('copies an older IndexedDB snapshot into immediate storage for later page visits', async () => {
        const snapshot = { key: latestUrl, data: [savedRate], savedAt: '2026-12-25T10:00:00.000Z' };
        const db = {
            close: vi.fn(),
            transaction: vi.fn(() => ({
                objectStore: () => ({
                    get: () => {
                        const request = { result: snapshot };
                        queueMicrotask(() => request.onsuccess());
                        return request;
                    }
                })
            }))
        };
        vi.stubGlobal('indexedDB', {
            open: vi.fn(() => {
                const request = { result: db };
                queueMicrotask(() => request.onsuccess());
                return request;
            })
        });
        const oldCache = await import('../marketPriceCache');
        expect((await oldCache.getCachedMarketResponse(latestUrl))?.data).toEqual([savedRate]);

        vi.resetModules();
        vi.stubGlobal('indexedDB', undefined);
        const reopened = await import('../marketPriceCache');
        expect(reopened.getLocalMarketResponse(latestUrl)?.data).toEqual([savedRate]);
    });
});
