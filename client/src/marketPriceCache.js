const DB_NAME = "AgriGrowMarketPrices";
const STORE_NAME = "responses";
const LOCAL_KEY_PREFIX = "agrigrow_market_snapshot:";
const DB_TIMEOUT_MS = 1500;
const memorySnapshots = new Map();

export const MARKET_CACHE_URLS = {
    latest: "/api/market/prices/latest",
    trends: "/api/market/prices/trends",
    crops: "/api/market/crops",
    mandis: "/api/market/mandis",
    defaultHistory: "/api/market/prices/crop/wheat?days=30",
};

export function getLocalMarketResponse(key) {
    if (memorySnapshots.has(key)) return memorySnapshots.get(key);
    try {
        const saved = JSON.parse(localStorage.getItem(`${LOCAL_KEY_PREFIX}${key}`) || "null");
        if (Array.isArray(saved?.data)) {
            memorySnapshots.set(key, saved);
            return saved;
        }
    } catch {
        // Browser storage can be disabled or unavailable.
    }
    return null;
}

function keepLocalSnapshot(key, snapshot) {
    memorySnapshots.set(key, snapshot);
    try {
        localStorage.setItem(`${LOCAL_KEY_PREFIX}${key}`, JSON.stringify(snapshot));
        return true;
    } catch {
        return false;
    }
}

function openMarketDb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            resolve(null);
            return;
        }

        const request = indexedDB.open(DB_NAME, 1);
        let settled = false;
        const timer = setTimeout(() => {
            settled = true;
            reject(new Error("Market cache open timed out"));
        }, DB_TIMEOUT_MS);
        const finish = (error, db) => {
            if (settled) {
                db?.close();
                return;
            }
            settled = true;
            clearTimeout(timer);
            if (error) reject(error);
            else resolve(db);
        };
        request.onupgradeneeded = () => {
            if (!request.result.objectStoreNames.contains(STORE_NAME)) {
                request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
            }
        };
        request.onsuccess = () => finish(null, request.result);
        request.onerror = () => finish(request.error);
        request.onblocked = () => finish(new Error("Market cache upgrade blocked"));
    });
}

export async function getCachedMarketResponse(key) {
    const local = getLocalMarketResponse(key);
    if (local) return local;
    let db;
    try {
        db = await openMarketDb();
        if (!db) return null;
        const transaction = db.transaction(STORE_NAME, "readonly");
        const request = transaction.objectStore(STORE_NAME).get(key);

        return await new Promise((resolve) => {
            let settled = false;
            const timer = setTimeout(() => finish(null), DB_TIMEOUT_MS);
            const finish = (snapshot) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                db.close();
                if (snapshot && Array.isArray(snapshot.data)) keepLocalSnapshot(key, snapshot);
                resolve(snapshot || null);
            };
            request.onsuccess = () => finish(request.result);
            request.onerror = () => finish(null);
            transaction.onabort = () => finish(null);
        });
    } catch {
        db?.close();
        return null;
    }
}

export async function saveMarketResponse(key, data) {
    if (!Array.isArray(data)) return false;
    const snapshot = { key, data, savedAt: new Date().toISOString() };
    const locallySaved = keepLocalSnapshot(key, snapshot);

    let db;
    try {
        db = await openMarketDb();
        if (!db) return locallySaved;
        const transaction = db.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).put(snapshot);

        return await new Promise((resolve) => {
            let settled = false;
            const timer = setTimeout(() => finish(false), DB_TIMEOUT_MS);
            const finish = (saved) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                db.close();
                resolve(saved || locallySaved);
            };
            transaction.oncomplete = () => finish(true);
            transaction.onerror = () => finish(false);
            transaction.onabort = () => finish(false);
        });
    } catch {
        db?.close();
        return locallySaved;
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
