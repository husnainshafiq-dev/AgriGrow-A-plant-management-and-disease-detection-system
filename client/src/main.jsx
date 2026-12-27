import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { LanguageProvider } from "./context/LanguageContext";
import { BookmarkProvider } from "./context/BookmarkContext";
import App from "./App.jsx";
import { registerSW } from "virtual:pwa-register";
import "./index.css";

registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const checkForUpdate = () => {
            if (navigator.onLine) registration.update().catch(() => {});
        };
        window.setInterval(checkForUpdate, 5 * 60 * 1000);
        window.addEventListener("online", checkForUpdate);
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) checkForUpdate();
        });
    },
});

// Resolve backend API URL from VITE_API_URL or localStorage or live Render production backend
export const getApiBaseUrl = () => {
    let raw = (import.meta.env.VITE_API_URL || "").trim();
    if (!raw && typeof window !== "undefined") {
        raw = (localStorage.getItem("agrigrow_api_url") || "").trim();
    }
    if (!raw && typeof window !== "undefined") {
        const host = window.location.hostname;
        if (host && !host.includes("localhost") && !host.includes("127.0.0.1")) {
            return "https://agrigrow-a-plant-management-and-disease.onrender.com";
        }
    }
    if (!raw) return "";

    // Automatically strip markdown link format [url](url) if pasted accidentally
    const urlMatch = raw.match(/https?:\/\/[^\s\)\'\"\]]+/i);
    if (urlMatch) {
        return urlMatch[0].replace(/\/$/, "");
    }
    return raw.replace(/\/$/, "");
};

// Helper: resolve full URL for user avatars (handles relative /uploads, data URIs, and external URLs)
export const getAvatarUrl = (url) => {
    if (!url) return "";
    if (url.startsWith("data:") || url.startsWith("http://") || url.startsWith("https://")) {
        return url;
    }
    const base = getApiBaseUrl();
    const cleanUrl = url.startsWith("/") ? url : `/${url}`;
    return base ? `${base}${cleanUrl}` : cleanUrl;
};

if (typeof window !== "undefined" && window.fetch) {
    const originalFetch = window.fetch;
    window.fetch = function (input, init) {
        const apiBase = getApiBaseUrl();
        if (apiBase) {
            if (typeof input === "string") {
                if (input.startsWith("/api") || input.startsWith("/uploads")) {
                    return originalFetch(`${apiBase}${input}`, init);
                }
            } else if (input && typeof input.url === "string") {
                if (input.url.startsWith("/api") || input.url.startsWith("/uploads")) {
                    return originalFetch(new Request(`${apiBase}${input.url}`, input), init);
                }
            }
        }
        return originalFetch(input, init);
    };
}

if (import.meta.env.DEV && "serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistrations()
        .then((registrations) => {
            registrations.forEach((registration) => registration.unregister());
        })
        .catch(() => {});

    if ("caches" in window) {
        caches.keys()
            .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
            .catch(() => {});
    }
}

// Automatically reload when a dynamic chunk fails due to a new deployment
if (typeof window !== "undefined") {
    window.addEventListener("vite:preloadError", (event) => {
        console.warn("Vite chunk failed to load (new deployment detected). Reloading page...", event);
        const lastReload = Number(sessionStorage.getItem("agrigrow_chunk_reload") || 0);
        if (Date.now() - lastReload > 10000) {
            sessionStorage.setItem("agrigrow_chunk_reload", String(Date.now()));
            window.location.reload();
        }
    });
}

const rootEl = document.getElementById("root");
if (rootEl) {
    createRoot(rootEl).render(
        <BrowserRouter>
            <AuthProvider>
                <LanguageProvider>
                    <BookmarkProvider>
                        <App />
                    </BookmarkProvider>
                </LanguageProvider>
            </AuthProvider>
        </BrowserRouter>
    );
}
