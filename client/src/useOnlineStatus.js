import { useEffect, useState } from "react";

const PROBE_URL = "https://www.google.com/favicon.ico";
const PROBE_TIMEOUT_MS = 2000;
const ONLINE_CHECK_INTERVAL_MS = 5000;
const OFFLINE_CHECK_INTERVAL_MS = 3000;

export default function useOnlineStatus(onReconnect) {
    const [isOnline, setIsOnline] = useState(() => navigator.onLine);

    useEffect(() => {
        let stopped = false;
        let lastOnline = navigator.onLine;
        let pollTimer;
        let probeController;
        let probeVersion = 0;

        const setStatus = (online) => {
            if (stopped) return;
            setIsOnline(online);
            if (online && !lastOnline && onReconnect) {
                Promise.resolve().then(onReconnect).catch(() => {});
            }
            lastOnline = online;
        };

        const scheduleCheck = () => {
            clearTimeout(pollTimer);
            if (!stopped) {
                pollTimer = setTimeout(checkConnection, lastOnline
                    ? ONLINE_CHECK_INTERVAL_MS
                    : OFFLINE_CHECK_INTERVAL_MS);
            }
        };

        const cancelProbe = () => {
            probeVersion++;
            probeController?.abort();
            probeController = null;
        };

        const checkConnection = async () => {
            if (stopped) return;
            if (document.visibilityState === "hidden") {
                scheduleCheck();
                return;
            }
            if (!navigator.onLine) {
                cancelProbe();
                setStatus(false);
                scheduleCheck();
                return;
            }
            if (probeController) return;

            const version = ++probeVersion;
            const controller = new AbortController();
            probeController = controller;
            const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
            try {
                await fetch(PROBE_URL, {
                    mode: "no-cors",
                    cache: "no-store",
                    signal: controller.signal,
                });
                if (version === probeVersion && navigator.onLine) setStatus(true);
            } catch {
                if (version === probeVersion) setStatus(false);
            } finally {
                clearTimeout(timeout);
                if (version === probeVersion) {
                    probeController = null;
                    scheduleCheck();
                }
            }
        };

        const onOffline = () => {
            cancelProbe();
            setStatus(false);
            scheduleCheck();
        };
        const onOnline = () => {
            cancelProbe();
            checkConnection();
        };
        const onVisible = () => {
            if (document.visibilityState === "visible") {
                cancelProbe();
                checkConnection();
            }
        };

        checkConnection();
        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
        window.addEventListener("focus", onVisible);
        document.addEventListener("visibilitychange", onVisible);

        return () => {
            stopped = true;
            clearTimeout(pollTimer);
            cancelProbe();
            window.removeEventListener("online", onOnline);
            window.removeEventListener("offline", onOffline);
            window.removeEventListener("focus", onVisible);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [onReconnect]);

    return isOnline;
}
