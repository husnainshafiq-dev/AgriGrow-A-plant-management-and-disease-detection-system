const DB_NAME = "AgriGrowMarketPrices";
const STORE_NAME = "responses";

export const MARKET_CACHE_URLS = {
    latest: "/api/market/prices/latest",
    trends: "/api/market/prices/trends",
    crops: "/api/market/crops",
    mandis: "/api/market/mandis",
    defaultHistory: "/api/market/prices/crop/wheat?days=30",
};

function openMarketDb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            resolve(null);
            return;
        }

        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function getCachedMarketResponse(key) {
    try {
        const db = await openMarketDb();
        if (!db) return null;

        return await new Promise((resolve) => {
            const transaction = db.transaction(STORE_NAME, "readonly");
            const request = transaction.objectStore(STORE_NAME).get(key);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => resolve(null);
            transaction.oncomplete = () => db.close();
            transaction.onabort = () => { db.close(); resolve(null); };
        });
    } catch {
        return null;
    }
}

export async function saveMarketResponse(key, data) {
    if (!Array.isArray(data)) return false;

    try {
        const db = await openMarketDb();
        if (!db) return false;

        return await new Promise((resolve) => {
            const transaction = db.transaction(STORE_NAME, "readwrite");
            transaction.objectStore(STORE_NAME).put({
                key,
                data,
                savedAt: new Date().toISOString(),
            });
            transaction.oncomplete = () => { db.close(); resolve(true); };
            transaction.onerror = () => { db.close(); resolve(false); };
            transaction.onabort = () => { db.close(); resolve(false); };
        });
    } catch {
        return false;
    }
}

// Keep public market data ready even when the farmer has not opened the market page yet.
export async function prefetchMarketSnapshot() {
    if (!navigator.onLine) return;

    await Promise.all(Object.values(MARKET_CACHE_URLS).map(async (url) => {
        try {
            const response = await fetch(url, { cache: "no-store" });
            if (!response.ok) return;
            const payload = await response.json();
            if (Array.isArray(payload.data) && payload.data.length > 0) {
                await saveMarketResponse(url, payload.data);
            }
        } catch {
            // The market page will use the last successful snapshot.
        }
    }));
}
