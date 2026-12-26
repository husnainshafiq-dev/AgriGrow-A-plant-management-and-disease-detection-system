import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import PriceChart from "../components/PriceChart";
import { getCachedMarketResponse, getLocalMarketResponse, saveMarketResponse, MARKET_CACHE_URLS } from "../marketPriceCache";
import "./MarketPrices.css";

const { latest: LATEST_URL, trends: TRENDS_URL, crops: CROPS_URL, mandis: MANDIS_URL } = MARKET_CACHE_URLS;
const MARKET_REQUEST_TIMEOUT_MS = 12000;

async function fetchMarketWithTimeout(url, options = {}) {
    const controller = new AbortController();
    let timeout;
    try {
        return await Promise.race([
            fetch(url, { ...options, signal: controller.signal }),
            new Promise((_, reject) => {
                timeout = setTimeout(() => {
                    controller.abort();
                    reject(new Error("Market request timed out"));
                }, MARKET_REQUEST_TIMEOUT_MS);
            }),
        ]);
    } finally {
        clearTimeout(timeout);
    }
}

async function loadMarketList(url, setData, { allowNetwork = true, onCached, isCurrent = () => true } = {}) {
    const cached = await getCachedMarketResponse(url);
    if (Array.isArray(cached?.data) && isCurrent()) {
        setData(cached.data);
        onCached?.();
    }

    if (!allowNetwork) return { live: false, cached };

    try {
        const response = await fetchMarketWithTimeout(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`Market request failed: ${response.status}`);
        const payload = await response.json();
        if (!Array.isArray(payload.data)) throw new Error("Invalid market response");

        if (isCurrent()) {
            setData(payload.data);
            // Keep the last useful snapshot when the server has no records yet.
            if (payload.data.length > 0) await saveMarketResponse(url, payload.data);
        }
        return { live: true, cached };
    } catch {
        return { live: false, cached };
    }
}

export default function MarketPrices({ isOnline }) {
    const { authHeaders, isAuthenticated, user } = useAuth();
    const { t } = useLanguage();
    const [prices, setPrices] = useState(() => getLocalMarketResponse(LATEST_URL)?.data || []);
    const [trends, setTrends] = useState(() => getLocalMarketResponse(TRENDS_URL)?.data || []);
    const [crops, setCrops] = useState(() => getLocalMarketResponse(CROPS_URL)?.data || []);
    const [mandis, setMandis] = useState(() => getLocalMarketResponse(MANDIS_URL)?.data || []);
    const [loading, setLoading] = useState(() => isOnline !== false && navigator.onLine && !getLocalMarketResponse(LATEST_URL));
    const [marketConnection, setMarketConnection] = useState(isOnline === false || !navigator.onLine ? "offline" : "loading");
    const [savedAt, setSavedAt] = useState(() => getLocalMarketResponse(LATEST_URL)?.savedAt || null);
    const previousAppOnline = useRef(isOnline);
    const dataRequestId = useRef(0);
    const historyRequestId = useRef(0);

    // Filters
    const [selectedCrop, setSelectedCrop] = useState("all");
    const [graphCrop, setGraphCrop] = useState("wheat");
    const [selectedProvince, setSelectedProvince] = useState("all");
    const [selectedMandi, setSelectedMandi] = useState("all");
    const [priceHistory, setPriceHistory] = useState(() => getLocalMarketResponse(MARKET_CACHE_URLS.defaultHistory)?.data || []);
    const [historyLoading, setHistoryLoading] = useState(false);

    // Report Rate Form
    const [reportOpen, setReportOpen] = useState(false);
    const [reportCrop, setReportCrop] = useState("wheat");
    const [reportMandi, setReportMandi] = useState("");
    const [reportProvince, setReportProvince] = useState("Punjab");
    const [reportAvg, setReportAvg] = useState("");
    const [reportUnit, setReportUnit] = useState("per_40kg");
    const [reportMessage, setReportMessage] = useState("");
    const [submitting, setSubmitting] = useState(false);

    // Tabs & Management
    const isAdmin = Boolean(isAuthenticated && ["superadmin", "admin"].includes(user?.role));
    const [activeTab, setActiveTab] = useState("all"); // "all" | "moderation" | "my-reports"
    const [myPrices, setMyPrices] = useState([]);
    const [myPricesLoading, setMyPricesLoading] = useState(false);
    const [moderationQueue, setModerationQueue] = useState([]);
    const [moderationLoading, setModerationLoading] = useState(false);
    const [moderationFilter, setModerationFilter] = useState("pending"); // "pending" | "all" | "approved" | "rejected"
    const [modActionId, setModActionId] = useState(null);
    const [deletingId, setDeletingId] = useState(null);
    const [actionFeedback, setActionFeedback] = useState(null);
    const [refreshing, setRefreshing] = useState(false);
    const [scrapingLive, setScrapingLive] = useState(false);
    const [lastRefreshed, setLastRefreshed] = useState(null);

    const INITIAL_VISIBLE_COUNT = 10;
    const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);

    useEffect(() => {
        setVisibleCount(INITIAL_VISIBLE_COUNT);
    }, [selectedCrop, selectedProvince, selectedMandi, activeTab]);

    const fetchData = async ({ silent = false, offline = false } = {}) => {
        const requestId = ++dataRequestId.current;
        const isCurrent = () => requestId === dataRequestId.current;
        const allowNetwork = !offline && isOnline !== false && navigator.onLine;
        if (!silent) setLoading(allowNetwork && !getLocalMarketResponse(LATEST_URL));
        try {
            const [latest] = await Promise.all([
                loadMarketList(LATEST_URL, setPrices, {
                    allowNetwork, isCurrent,
                    onCached: () => setLoading(false),
                }),
                loadMarketList(TRENDS_URL, setTrends, { allowNetwork, isCurrent }),
                loadMarketList(CROPS_URL, setCrops, { allowNetwork, isCurrent }),
                loadMarketList(MANDIS_URL, setMandis, { allowNetwork, isCurrent }),
            ]);
            if (!isCurrent()) return false;
            setSavedAt(latest.cached?.savedAt || null);
            setMarketConnection(latest.live ? "live" : allowNetwork ? "unavailable" : "offline");
            if (latest.live) setLastRefreshed(new Date());
            return latest.live;
        } finally {
            if (isCurrent()) setLoading(false);
        }
    };

    const fetchMyPrices = async () => {
        if (!isAuthenticated || isOnline === false || !navigator.onLine) return;
        setMyPricesLoading(true);
        try {
            const res = await fetchMarketWithTimeout("/api/market/my-prices", {
                headers: {
                    ...authHeaders()
                },
                credentials: "include"
            });
            if (res.ok) {
                const data = await res.json();
                setMyPrices(data.data || []);
            }
        } catch (err) {
            console.error("Failed to fetch user reported prices:", err);
        } finally {
            setMyPricesLoading(false);
        }
    };

    const fetchModerationQueue = async (filterStatus = moderationFilter) => {
        if (!isAdmin || isOnline === false || !navigator.onLine) return;
        setModerationLoading(true);
        try {
            const query = filterStatus && filterStatus !== "all" ? `?status=${filterStatus}` : "";
            const res = await fetchMarketWithTimeout(`/api/market/moderation-queue${query}`, {
                headers: {
                    ...authHeaders()
                },
                credentials: "include"
            });
            if (res.ok) {
                const data = await res.json();
                setModerationQueue(data.data || []);
            }
        } catch (err) {
            console.error("Failed to fetch moderation queue:", err);
        } finally {
            setModerationLoading(false);
        }
    };

    const fetchHistory = async ({ offline = false } = {}) => {
        const requestId = ++historyRequestId.current;
        const isCurrent = () => requestId === historyRequestId.current;
        const allowNetwork = !offline && isOnline !== false && navigator.onLine;
        const cropToFetch = graphCrop || "wheat";
        try {
            let url = `/api/market/prices/crop/${cropToFetch}?days=30`;
            if (selectedProvince !== "all") url += `&province=${selectedProvince}`;
            if (selectedMandi !== "all") url += `&market=${encodeURIComponent(selectedMandi)}`;
            const local = getLocalMarketResponse(url);
            setPriceHistory(local?.data || []);
            setHistoryLoading(allowNetwork && !local);
            await loadMarketList(url, setPriceHistory, {
                allowNetwork, isCurrent,
                onCached: () => setHistoryLoading(false),
            });
        } finally {
            if (isCurrent()) setHistoryLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        if (isAuthenticated) {
            fetchMyPrices();
            if (isAdmin) {
                fetchModerationQueue("pending");
            }
        }
    }, [isAuthenticated, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        fetchHistory();
    }, [graphCrop, selectedProvince, selectedMandi]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (isOnline !== previousAppOnline.current) {
            if (isOnline === false) {
                setMyPricesLoading(false);
                setModerationLoading(false);
                fetchData({ silent: true, offline: true });
                fetchHistory({ offline: true });
            } else if (isOnline === true && previousAppOnline.current === false) {
                fetchData({ silent: true });
                fetchHistory();
            }
        }
        previousAppOnline.current = isOnline;
    }, [isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const reloadMarket = () => {
            fetchData();
            fetchHistory();
        };
        window.addEventListener("online", reloadMarket);
        window.addEventListener("offline", reloadMarket);
        return () => {
            window.removeEventListener("online", reloadMarket);
            window.removeEventListener("offline", reloadMarket);
        };
    }, [graphCrop, selectedProvince, selectedMandi]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (marketConnection !== "offline" && marketConnection !== "unavailable") return;

        let active = true;
        let retrying = false;
        const retryMarket = async () => {
            if (!active || retrying || isOnline === false || !navigator.onLine || document.visibilityState === "hidden") return;
            retrying = true;
            try {
                const live = await fetchData({ silent: true });
                if (active && live) await fetchHistory();
            } finally {
                retrying = false;
            }
        };

        const interval = setInterval(retryMarket, 15000);
        const onVisible = () => {
            if (document.visibilityState === "visible") retryMarket();
        };
        window.addEventListener("focus", retryMarket);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            active = false;
            clearInterval(interval);
            window.removeEventListener("focus", retryMarket);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [marketConnection, graphCrop, selectedProvince, selectedMandi, isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

    const newestPriceTime = prices.reduce((latest, price) => Math.max(latest, Date.parse(price.date) || 0), 0);
    useEffect(() => {
        if (marketConnection !== "live" || isOnline === false || !newestPriceTime) return;
        if (Date.now() - newestPriceTime < 24 * 60 * 60 * 1000) return;

        // The server may be completing a missed AMIS scrape after waking up.
        const timer = setTimeout(() => {
            fetchData({ silent: true });
            fetchHistory();
        }, 12000);
        return () => clearTimeout(timer);
    }, [marketConnection, newestPriceTime, isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleReportPriceSubmit = async (e) => {
        e.preventDefault();
        if (!reportMandi || !reportAvg) return;
        setSubmitting(true);
        setReportMessage("");

        try {
            const res = await fetch("/api/market/prices", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...authHeaders()
                },
                credentials: "include",
                body: JSON.stringify({
                    cropName: reportCrop,
                    market: reportMandi,
                    province: reportProvince,
                    price: {
                        average: Number(reportAvg),
                        unit: reportUnit
                    }
                })
            });

            const data = await res.json();
            if (res.ok) {
                setReportMessage(data.message || (isAdmin ? "Market price published directly" : "Price report submitted for admin approval"));
                setReportMandi("");
                setReportAvg("");
                fetchData();
                fetchMyPrices();
                if (isAdmin) fetchModerationQueue();
                setTimeout(() => {
                    setReportOpen(false);
                    setReportMessage("");
                }, 3000);
            } else {
                setReportMessage(data.error || "Submission failed");
            }
        } catch (err) {
            console.error("Price reporting failed:", err);
            setReportMessage("Network error. Try again.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleApprovePrice = async (priceId, cropName, market) => {
        if (!isAdmin || !priceId) return;
        setModActionId(priceId);
        setActionFeedback(null);
        try {
            const res = await fetch(`/api/market/prices/${priceId}/approve`, {
                method: "PATCH",
                headers: {
                    ...authHeaders()
                },
                credentials: "include"
            });
            const data = await res.json();
            if (res.ok) {
                setActionFeedback({ type: "success", text: `Approved price report for ${cropName?.toUpperCase()} in ${market}. It is now live on the app!` });
                fetchData();
                fetchModerationQueue();
                fetchMyPrices();
            } else {
                setActionFeedback({ type: "error", text: data.error || data.message || "Failed to approve price." });
            }
        } catch (err) {
            console.error("Approve price error:", err);
            setActionFeedback({ type: "error", text: "Network error while approving price." });
        } finally {
            setModActionId(null);
            setTimeout(() => setActionFeedback(null), 5000);
        }
    };

    const handleRejectPrice = async (priceId, cropName, market) => {
        if (!isAdmin || !priceId) return;
        const reason = window.prompt(`Optional: Enter rejection reason for ${cropName?.toUpperCase()} in ${market}:`, "Unrealistic price or invalid mandi details");
        if (reason === null) return; // User cancelled prompt

        setModActionId(priceId);
        setActionFeedback(null);
        try {
            const res = await fetch(`/api/market/prices/${priceId}/reject`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    ...authHeaders()
                },
                credentials: "include",
                body: JSON.stringify({ reason })
            });
            const data = await res.json();
            if (res.ok) {
                setActionFeedback({ type: "success", text: `Rejected price submission for ${cropName?.toUpperCase()} in ${market}. It will not appear on the app.` });
                fetchData();
                fetchModerationQueue();
                fetchMyPrices();
            } else {
                setActionFeedback({ type: "error", text: data.error || data.message || "Failed to reject price." });
            }
        } catch (err) {
            console.error("Reject price error:", err);
            setActionFeedback({ type: "error", text: "Network error while rejecting price." });
        } finally {
            setModActionId(null);
            setTimeout(() => setActionFeedback(null), 5000);
        }
    };

    const handleDeletePrice = async (priceId, cropName, market) => {
        if (!isAdmin || !priceId) return;
        const cropLabel = cropName ? cropName.toUpperCase() : "item";
        const marketLabel = market ? ` in ${market}` : "";
        const confirmed = window.confirm(`Admin Action: Are you sure you want to permanently delete the rate record for ${cropLabel}${marketLabel}? This cannot be undone.`);
        if (!confirmed) return;

        setDeletingId(priceId);
        setActionFeedback(null);

        try {
            const res = await fetch(`/api/market/prices/${priceId}`, {
                method: "DELETE",
                headers: {
                    ...authHeaders()
                },
                credentials: "include"
            });

            const data = await res.json();
            if (res.ok) {
                setActionFeedback({ type: "success", text: data.message || "Market price record deleted successfully." });
                setPrices(prev => prev.filter(p => (p.id || p._id) !== priceId));
                setMyPrices(prev => prev.filter(p => (p._id || p.id) !== priceId));
                setModerationQueue(prev => prev.filter(p => (p._id || p.id) !== priceId));
                fetchHistory();
            } else {
                setActionFeedback({ type: "error", text: data.error || data.message || "Failed to delete price record." });
            }
        } catch (err) {
            console.error("Delete price error:", err);
            setActionFeedback({ type: "error", text: "Network error while deleting price record." });
        } finally {
            setDeletingId(null);
            setTimeout(() => setActionFeedback(null), 5000);
        }
    };

    const handleManualRefresh = async () => {
        setRefreshing(true);
        setActionFeedback(null);
        try {
            const [live] = await Promise.all([
                fetchData(),
                fetchHistory(),
                isAuthenticated ? fetchMyPrices() : Promise.resolve(),
                isAdmin ? fetchModerationQueue() : Promise.resolve(),
            ]);
            setActionFeedback({
                type: live ? "success" : "error",
                text: live
                    ? "Market prices updated! Checked latest mandi logs."
                    : "Live prices are unavailable. Showing saved rates if available; turn on data and try again."
            });
        } catch (err) {
            console.error("Refresh failed:", err);
            setActionFeedback({
                type: "error",
                text: "Failed to refresh market prices. Please check your network connection."
            });
        } finally {
            setRefreshing(false);
            setTimeout(() => setActionFeedback(null), 4000);
        }
    };

    const handleSyncLiveData = async () => {
        if (!navigator.onLine) return;
        setScrapingLive(true);
        setActionFeedback(null);
        try {
            let syncedSuccess = false;
            if (isAuthenticated) {
                const res = await fetch("/api/market/scrape-now", {
                    method: "POST",
                    headers: {
                        ...authHeaders()
                    },
                    credentials: "include"
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    const uniqueCount = data.data?.unique || 0;
                    syncedSuccess = true;
                    setActionFeedback({
                        type: "success",
                        text: `AMIS live sync complete! Scraped & verified ${uniqueCount} commodity rates.`
                    });
                }
            }
            const [live] = await Promise.all([
                fetchData(), 
                fetchHistory(), 
                isAdmin ? fetchModerationQueue() : Promise.resolve()
            ]);
            if (!syncedSuccess || !live) {
                setActionFeedback({
                    type: live ? "success" : "error",
                    text: live
                        ? "Market prices updated! Checked latest mandi records."
                        : "Live prices are unavailable. Showing saved rates if available."
                });
            }
        } catch (err) {
            console.error("Live sync error:", err);
            setActionFeedback({
                type: "error",
                text: "Live sync timed out; loaded cached mandi rates."
            });
            await Promise.all([fetchData(), fetchHistory()]);
        } finally {
            setScrapingLive(false);
            setTimeout(() => setActionFeedback(null), 5000);
        }
    };

    const canDeletePrice = isAdmin;
    const canDeleteAny = isAdmin;
    const pendingModCount = moderationQueue.filter(p => p.moderationStatus === "pending" || (!p.isVerified && p.moderationStatus !== "rejected")).length;

    const getTrendColorClass = (pct) => {
        if (pct > 0) return "trend-up";
        if (pct < 0) return "trend-down";
        return "trend-stable";
    };

    const getTrendIcon = (pct) => {
        if (pct > 0) return "📈";
        if (pct < 0) return "📉";
        return "➡️";
    };

    const formatPriceUnitName = (u) => {
        switch (u) {
            case "per_kg": return "/ kg";
            case "per_maund": return "/ maund (37.3 kg)";
            case "per_100kg": return "/ 100 kg (govt)";
            default: return "/ 40 kg";
        }
    };

    const formatPriceRange = (price) => {
        if (!price) return "—";
        const avg = price.average || 0;
        const min = price.min && price.min > 0 ? price.min : Math.round(avg * 0.95);
        const max = price.max && price.max > 0 ? price.max : Math.round(avg * 1.05);
        if (!min && !max) return "—";
        return `₨ ${min.toLocaleString()} - ${max.toLocaleString()}`;
    };

    const filteredPrices = prices.filter(p => {
        const matchesCrop = selectedCrop === "all" || p.cropName?.toLowerCase() === selectedCrop.toLowerCase();
        const matchesProvince = selectedProvince === "all" || p.province === selectedProvince;
        const matchesMandi = selectedMandi === "all" || p.market === selectedMandi;
        return matchesCrop && matchesProvince && matchesMandi;
    });

    const displayedPrices = filteredPrices.slice(0, visibleCount);
    const hasMore = filteredPrices.length > visibleCount;
    const isExpanded = visibleCount > INITIAL_VISIBLE_COUNT;
    const savedAtLabel = savedAt ? new Date(savedAt).toLocaleString() : null;
    const historyLatestTime = priceHistory.reduce((latest, entry) => Math.max(latest, Date.parse(entry.date) || 0), 0);
    const historyIsOld = historyLatestTime && Date.now() - historyLatestTime > 30 * 24 * 60 * 60 * 1000;

    if (!isAuthenticated) {
        return (
            <div className="market-page">
                <div className="bg-blobs">
                    <div className="blob blob-1"></div>
                    <div className="blob blob-3"></div>
                </div>
                <div className="market-container auth-gate-container">
                    <div className="auth-gate-card glass-panel">
                        <div className="auth-gate-icon">💰</div>
                        <h2>{t("nav.market")} — Mandi Tracker</h2>
                        <p className="auth-gate-desc">
                            Live mandi rates, crop price history graphs, commodity trends, and farmer rate submissions are available for registered AgriGrow members. Please log in to view current market prices.
                        </p>
                        <div className="auth-gate-actions">
                            <Link to="/login?redirect=/market" className="btn-primary auth-gate-btn">
                                🔐 Log In to View Market Prices
                            </Link>
                            <Link to="/register?redirect=/market" className="btn-secondary auth-gate-btn">
                                🌱 Create Free Account
                            </Link>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="market-page">
            <div className="bg-blobs">
                <div className="blob blob-1"></div>
                <div className="blob blob-3"></div>
            </div>

            <div className="market-content container">
                <div className="market-header">
                    <div>
                        <h2>{t("market.title")}</h2>
                        <div className="header-meta">
                            <p className="text-dim">Mandi prices tracking across Pakistan</p>
                            {newestPriceTime > 0 && (
                                <span className="text-dim">Latest recorded rate: {new Date(newestPriceTime).toLocaleDateString()}</span>
                            )}
                            {marketConnection === "live" && lastRefreshed && (
                                <span className="live-sync-indicator" title="Time of last price update check">
                                    <span className="pulse-dot"></span>
                                    Updated: {lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="market-header-actions">
                        <button
                            type="button"
                            onClick={handleSyncLiveData}
                            disabled={scrapingLive || refreshing || !navigator.onLine}
                            className="btn-sync-live admin-sync-btn"
                            title="Trigger live web scrape from AMIS Punjab (Government Portal)"
                            aria-label="Sync Live AMIS"
                        >
                            <span className={`sync-icon ${scrapingLive ? "spin-animation" : ""}`}>🔄</span>
                            <span>{scrapingLive ? "Syncing Live Data..." : "Sync Live AMIS"}</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleManualRefresh}
                            disabled={refreshing || loading || marketConnection === "offline"}
                            className="refresh-prices-btn"
                            title="Check for any price updates"
                            aria-label="Refresh Prices"
                        >
                            <span className={`refresh-icon ${refreshing ? "spin-animation" : ""}`}>📋</span>
                            <span>{refreshing ? "Checking..." : "Refresh"}</span>
                        </button>
                        <button 
                            onClick={() => {
                                if (isAuthenticated) {
                                    setReportOpen(true);
                                } else {
                                    window.location.href = "/login?redirect=/market";
                                }
                            }} 
                            className="btn-primary report-price-btn"
                            disabled={marketConnection !== "live"}
                        >
                            📢 {t("market.reportPrice")}
                        </button>
                    </div>
                </div>

                {(marketConnection === "offline" || marketConnection === "unavailable") && (
                    <div className="market-offline-banner" role="status">
                        <strong>{marketConnection === "offline" ? "Offline mode" : "Live market data unavailable"}</strong>
                        <span>
                            {prices.length > 0
                                ? `${savedAtLabel ? `Showing mandi rates saved on this device on ${savedAtLabel}` : "Showing mandi rates last loaded in this session"}. ${marketConnection === "offline" ? "Turn on mobile data or Wi-Fi to get the latest AMIS prices." : "The app is retrying automatically for the latest AMIS prices."}`
                                : marketConnection === "offline"
                                    ? "No mandi rates have been saved on this device yet. Turn on mobile data or Wi-Fi, then open Market Prices to save them for offline use."
                                    : "No saved mandi rates are available on this device. The app is retrying the market server automatically."}
                        </span>
                    </div>
                )}

                {/* Report Rate Modal */}
                {reportOpen && (
                    <div style={{
                        position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
                        backgroundColor: "rgba(3, 7, 18, 0.8)", backdropFilter: "blur(8px)",
                        zIndex: 9999, display: "flex", justifyContent: "center", alignItems: "center",
                        padding: "16px"
                    }}>
                        <div className="glass-panel" style={{ width: "100%", maxWidth: "450px", padding: "24px" }}>
                            <h3 style={{ fontSize: "18px", color: "#f8fafc", marginBottom: "16px" }}>Report Mandi Price</h3>
                            
                            {reportMessage && <div className="status-banner" style={{ marginBottom: "16px" }}>{reportMessage}</div>}
                            
                            <form onSubmit={handleReportPriceSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                                <div className="form-group">
                                    <label>Crop</label>
                                    <select value={reportCrop} onChange={(e) => setReportCrop(e.target.value)} style={{ padding: "8px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)", background: "#0f172a", color: "white" }}>
                                        <option value="wheat">Wheat (گندم)</option>
                                        <option value="cotton">Cotton (کپاس)</option>
                                        <option value="rice">Rice (چاول)</option>
                                        <option value="sugarcane">Sugarcane (گنا)</option>
                                        <option value="maize">Maize (مکئی)</option>
                                        <option value="potato">Potato (آلو)</option>
                                        <option value="onion">Onion (پیاز)</option>
                                        <option value="tomato">Tomato (ٹماٹر)</option>
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label>Province</label>
                                    <select value={reportProvince} onChange={(e) => setReportProvince(e.target.value)} style={{ padding: "8px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)", background: "#0f172a", color: "white" }}>
                                        <option value="Punjab">Punjab</option>
                                        <option value="Sindh">Sindh</option>
                                        <option value="KPK">KPK</option>
                                        <option value="Balochistan">Balochistan</option>
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label>Mandi / City</label>
                                    <input
                                        type="text" required placeholder="e.g. Sargodha Mandi" value={reportMandi}
                                        onChange={(e) => setReportMandi(e.target.value)}
                                        style={{ padding: "8px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)", background: "#0f172a", color: "white" }}
                                    />
                                </div>
                                <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                                    <div className="form-group">
                                        <label>Avg Price (₨)</label>
                                        <input
                                            type="number" required placeholder="e.g. 4200" value={reportAvg}
                                            onChange={(e) => setReportAvg(e.target.value)}
                                            style={{ padding: "8px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)", background: "#0f172a", color: "white" }}
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label>Unit</label>
                                        <select value={reportUnit} onChange={(e) => setReportUnit(e.target.value)} style={{ padding: "8px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)", background: "#0f172a", color: "white" }}>
                                            <option value="per_40kg">Per 40 kg</option>
                                            <option value="per_kg">Per kg</option>
                                            <option value="per_maund">Per maund</option>
                                        </select>
                                    </div>
                                </div>
                                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "10px" }}>
                                    <button type="button" onClick={() => setReportOpen(false)} style={{ padding: "8px 16px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.05)", color: "white", cursor: "pointer" }}>Cancel</button>
                                    <button type="submit" disabled={submitting} style={{ padding: "8px 20px", borderRadius: "8px", border: "none", background: "#10b981", color: "#030712", fontWeight: 600, cursor: "pointer" }}>
                                        {submitting ? "Submitting..." : "Submit Rate"}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* Top Trends Cards */}
                {trends.length > 0 && (
                    <div className="trends-container">
                        <h3>{t("market.trends")}</h3>
                        <div className="trends-grid">
                            {trends.slice(0, 4).map((tr, idx) => (
                                <div key={idx} className="trend-card glass-panel">
                                    <div className="trend-card-header">
                                        <h4>{tr.cropName.toUpperCase()}</h4>
                                        <span className={`trend-pct-badge ${getTrendColorClass(tr.changePct)}`}>
                                            {getTrendIcon(tr.changePct)} {tr.changePct}%
                                        </span>
                                    </div>
                                    <div className="trend-price-val">
                                        ₨ {tr.price} <span className="price-unit">{formatPriceUnitName(tr.unit)}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Filters section */}
                <div className="market-filters glass-panel">
                    <div className="filter-group">
                        <label>Filter Crop</label>
                        <select value={selectedCrop} onChange={(e) => {
                            const val = e.target.value;
                            setSelectedCrop(val);
                            if (val !== "all") {
                                setGraphCrop(val);
                            }
                        }}>
                            <option value="all">All Crops</option>
                            {crops.length > 0 ? (
                                crops.map((c, i) => (
                                    <option key={i} value={c}>{c.toUpperCase()}</option>
                                ))
                            ) : (
                                <>
                                    <option value="wheat">WHEAT</option>
                                    <option value="cotton">COTTON</option>
                                    <option value="rice">RICE</option>
                                    <option value="sugarcane">SUGARCANE</option>
                                    <option value="maize">MAIZE</option>
                                    <option value="potato">POTATO</option>
                                    <option value="onion">ONION</option>
                                    <option value="tomato">TOMATO</option>
                                </>
                            )}
                        </select>
                    </div>

                    <div className="filter-group">
                        <label>Filter Province</label>
                        <select value={selectedProvince} onChange={(e) => setSelectedProvince(e.target.value)}>
                            <option value="all">All Provinces</option>
                            <option value="Punjab">Punjab</option>
                            <option value="Sindh">Sindh</option>
                            <option value="KPK">KPK</option>
                            <option value="Balochistan">Balochistan</option>
                        </select>
                    </div>

                    <div className="filter-group">
                        <label>Filter Market</label>
                        <select value={selectedMandi} onChange={(e) => setSelectedMandi(e.target.value)}>
                            <option value="all">All Markets</option>
                            {mandis.map((m, i) => (
                                <option key={i} value={m}>{m}</option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Main Graph Card */}
                <div className="price-chart-card glass-panel">
                    <div className="chart-header">
                        <h3>Price Fluctuation History</h3>
                        <span className="crop-details-lbl">
                            {graphCrop.toUpperCase()} history ({historyIsOld
                                ? `last recorded ${new Date(historyLatestTime).toLocaleDateString()}`
                                : "Last 30 days"})
                        </span>
                    </div>

                    {historyLoading ? (
                        <div className="loading-state">
                            <div className="spinner" />
                            <p>Loading historical price logs...</p>
                        </div>
                    ) : (
                        <PriceChart data={priceHistory} height={250} />
                    )}
                </div>

                {/* Mandi Rates Table */}
                <div className="rates-table-card glass-panel">
                    <div className="rates-table-header">
                        <div className="rates-tabs">
                            <button
                                type="button"
                                className={`rate-tab-btn ${activeTab === "all" ? "active" : ""}`}
                                onClick={() => setActiveTab("all")}
                            >
                                🌐 {t("market.latestPrices")}
                            </button>
                            {isAdmin && (
                                <button
                                    type="button"
                                    className={`rate-tab-btn ${activeTab === "moderation" ? "active" : ""}`}
                                    onClick={() => {
                                        setActiveTab("moderation");
                                        fetchModerationQueue(moderationFilter);
                                    }}
                                >
                                    🛡️ Moderation Queue {pendingModCount > 0 && <span className="tab-badge-pending">{pendingModCount}</span>}
                                </button>
                            )}
                            {isAuthenticated && (
                                <button
                                    type="button"
                                    className={`rate-tab-btn ${activeTab === "my-reports" ? "active" : ""}`}
                                    onClick={() => {
                                        setActiveTab("my-reports");
                                        fetchMyPrices();
                                    }}
                                >
                                    📝 My Reported Rates {myPrices.length > 0 && <span className="tab-badge">{myPrices.length}</span>}
                                </button>
                            )}
                        </div>

                        {isAdmin && activeTab === "moderation" && (
                            <div className="mod-filter-group">
                                {["pending", "all", "approved", "rejected"].map((st) => (
                                    <button
                                        key={st}
                                        type="button"
                                        className={`mod-pill-btn ${moderationFilter === st ? "active" : ""}`}
                                        onClick={() => {
                                            setModerationFilter(st);
                                            fetchModerationQueue(st);
                                        }}
                                    >
                                        {st.charAt(0).toUpperCase() + st.slice(1)}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {actionFeedback && (
                        <div className={`action-alert ${actionFeedback.type === "success" ? "alert-success" : "alert-error"}`}>
                            <span>{actionFeedback.type === "success" ? "✓" : "⚠️"}</span>
                            <span>{actionFeedback.text}</span>
                        </div>
                    )}

                    {activeTab === "all" ? (
                        loading ? (
                            <div className="loading-state">
                                <div className="spinner" />
                                <p>Fetching local mandi prices...</p>
                            </div>
                        ) : filteredPrices.length === 0 ? (
                            <div className="empty-state">
                                <p>{prices.length === 0 ? "No mandi rates available yet." : "No mandi rate logs match your current filter selection."}</p>
                            </div>
                        ) : (
                            <>
                                <div className="table-responsive">
                                    <table className="prices-table">
                                        <thead>
                                            <tr>
                                                <th>Crop</th>
                                                <th>Mandi / City</th>
                                                <th>Province</th>
                                                <th>Price Range</th>
                                                <th>Average</th>
                                                <th>As of Date</th>
                                                {canDeleteAny && <th>Admin Action</th>}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {displayedPrices.map((p) => {
                                                const pId = p.id || p._id;
                                                return (
                                                    <tr key={pId}>
                                                        <td className="crop-cell"><strong>{p.cropName.toUpperCase()}</strong></td>
                                                        <td>{p.market}</td>
                                                        <td><span className="province-tag">{p.province}</span></td>
                                                        <td>{formatPriceRange(p.price)}</td>
                                                        <td className="price-avg-cell">₨ {(p.price?.average || 0).toLocaleString()} <span className="unit-label">{formatPriceUnitName(p.price?.unit)}</span></td>
                                                        <td>{new Date(p.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</td>
                                                        {canDeleteAny && (
                                                            <td className="action-cell">
                                                                <button
                                                                    type="button"
                                                                    className="delete-price-btn"
                                                                    onClick={() => handleDeletePrice(pId, p.cropName, p.market)}
                                                                    disabled={deletingId === pId}
                                                                    title="Delete this price entry (Admin Only)"
                                                                    aria-label={`Delete reported price for ${p.cropName}`}
                                                                >
                                                                    {deletingId === pId ? "Deleting..." : "🗑️ Delete"}
                                                                </button>
                                                            </td>
                                                        )}
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                {filteredPrices.length > INITIAL_VISIBLE_COUNT && (
                                    <div className="table-footer-controls">
                                        <div className="table-showing-text">
                                            Showing <span className="highlight-count">{displayedPrices.length}</span> of <span className="highlight-count">{filteredPrices.length}</span> prices
                                        </div>
                                        <div className="show-more-actions">
                                            {hasMore && (
                                                <button
                                                    type="button"
                                                    className="show-more-btn"
                                                    onClick={() => setVisibleCount(prev => Math.min(prev + 10, filteredPrices.length))}
                                                    title={`Show next 10 mandi rates (${filteredPrices.length - visibleCount} remaining)`}
                                                    aria-label="Show More Prices"
                                                >
                                                    <span>Show More</span>
                                                    <span className="dropdown-arrow">▾</span>
                                                </button>
                                            )}
                                            <div className="show-more-dropdown-container">
                                                <select
                                                    className="show-batch-select"
                                                    value={visibleCount >= filteredPrices.length ? "all" : visibleCount}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        if (val === "all") {
                                                            setVisibleCount(filteredPrices.length);
                                                        } else {
                                                            setVisibleCount(Number(val));
                                                        }
                                                    }}
                                                    title="Select how many prices to display"
                                                    aria-label="Select number of prices to display"
                                                >
                                                    <option value={10}>Show 10</option>
                                                    {filteredPrices.length > 20 && <option value={20}>Show 20</option>}
                                                    {filteredPrices.length > 50 && <option value={50}>Show 50</option>}
                                                    <option value="all">Show All ({filteredPrices.length})</option>
                                                </select>
                                            </div>
                                            {isExpanded && (
                                                <button
                                                    type="button"
                                                    className="show-less-btn"
                                                    onClick={() => setVisibleCount(INITIAL_VISIBLE_COUNT)}
                                                    title="Collapse back to top 10 prices"
                                                    aria-label="Show Less Prices"
                                                >
                                                    <span>Show Less</span>
                                                    <span className="dropdown-arrow">▴</span>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </>
                        )
                    ) : activeTab === "moderation" ? (
                        /* Moderation Queue Tab (Admin Only) */
                        moderationLoading ? (
                            <div className="loading-state">
                                <div className="spinner" />
                                <p>Loading submissions for moderation...</p>
                            </div>
                        ) : moderationQueue.length === 0 ? (
                            <div className="empty-state">
                                <p>No reported prices found for filter: <strong>{moderationFilter}</strong>.</p>
                            </div>
                        ) : (
                            <div className="table-responsive">
                                <table className="prices-table">
                                    <thead>
                                        <tr>
                                            <th>Crop</th>
                                            <th>Mandi / City</th>
                                            <th>Province</th>
                                            <th>Avg Price</th>
                                            <th>Submitted By</th>
                                            <th>Status</th>
                                            <th>Date</th>
                                            <th>Moderation Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {moderationQueue.map((p) => {
                                            const pId = p._id || p.id;
                                            const isApproved = p.isVerified || p.moderationStatus === "approved";
                                            const isRejected = p.moderationStatus === "rejected";
                                            const submitterName = p.submittedBy?.name || p.submittedBy?.email || "Farmer";
                                            return (
                                                <tr key={pId}>
                                                    <td className="crop-cell"><strong>{p.cropName?.toUpperCase()}</strong></td>
                                                    <td>{p.market}</td>
                                                    <td><span className="province-tag">{p.province}</span></td>
                                                    <td className="price-avg-cell">
                                                        ₨ {p.price?.average} <span className="unit-label">{formatPriceUnitName(p.price?.unit)}</span>
                                                    </td>
                                                    <td>
                                                        <div className="submitter-info">
                                                            <strong>{submitterName}</strong>
                                                            {p.submittedBy?.email && <div className="submitter-email">{p.submittedBy.email}</div>}
                                                        </div>
                                                    </td>
                                                    <td>
                                                        {isApproved ? (
                                                            <span className="status-badge verified">✓ Live on App</span>
                                                        ) : isRejected ? (
                                                            <span className="status-badge rejected" title={p.rejectionReason || "Rejected by admin"}>
                                                                ❌ Rejected
                                                            </span>
                                                        ) : (
                                                            <span className="status-badge pending">⏳ Pending Review</span>
                                                        )}
                                                    </td>
                                                    <td>{new Date(p.date || p.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</td>
                                                    <td className="action-cell">
                                                        <div className="mod-actions-group">
                                                            {!isApproved && (
                                                                <button
                                                                    type="button"
                                                                    className="approve-price-btn"
                                                                    onClick={() => handleApprovePrice(pId, p.cropName, p.market)}
                                                                    disabled={modActionId === pId}
                                                                    title="Approve and show rate on the app"
                                                                >
                                                                    {modActionId === pId ? "..." : "✅ Approve"}
                                                                </button>
                                                            )}
                                                            {!isRejected && (
                                                                <button
                                                                    type="button"
                                                                    className="reject-price-btn"
                                                                    onClick={() => handleRejectPrice(pId, p.cropName, p.market)}
                                                                    disabled={modActionId === pId}
                                                                    title="Reject rate from showing on app"
                                                                >
                                                                    {modActionId === pId ? "..." : "❌ Reject"}
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                className="delete-price-btn"
                                                                onClick={() => handleDeletePrice(pId, p.cropName, p.market)}
                                                                disabled={deletingId === pId}
                                                                title="Permanently delete price record"
                                                            >
                                                                {deletingId === pId ? "..." : "🗑️ Delete"}
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )
                    ) : (
                        /* My Reported Rates Tab */
                        myPricesLoading ? (
                            <div className="loading-state">
                                <div className="spinner" />
                                <p>Loading your reported rates...</p>
                            </div>
                        ) : myPrices.length === 0 ? (
                            <div className="empty-state">
                                <p>You haven't reported any mandi prices yet.</p>
                                <button
                                    type="button"
                                    onClick={() => setReportOpen(true)}
                                    className="btn-primary"
                                    style={{ marginTop: "12px", padding: "8px 16px", borderRadius: "8px" }}
                                >
                                    📢 Report a Mandi Price
                                </button>
                            </div>
                        ) : (
                            <div className="table-responsive">
                                <table className="prices-table">
                                    <thead>
                                        <tr>
                                            <th>Crop</th>
                                            <th>Mandi / City</th>
                                            <th>Province</th>
                                            <th>Avg Price</th>
                                            <th>Status</th>
                                            <th>Reported Date</th>
                                            {isAdmin && <th>Admin Action</th>}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {myPrices.map((p) => {
                                            const pId = p._id || p.id;
                                            const isApproved = p.isVerified || p.moderationStatus === "approved";
                                            const isRejected = p.moderationStatus === "rejected";
                                            return (
                                                <tr key={pId}>
                                                    <td className="crop-cell"><strong>{p.cropName?.toUpperCase()}</strong></td>
                                                    <td>{p.market}</td>
                                                    <td><span className="province-tag">{p.province}</span></td>
                                                    <td className="price-avg-cell">
                                                        ₨ {p.price?.average} <span className="unit-label">{formatPriceUnitName(p.price?.unit)}</span>
                                                    </td>
                                                    <td>
                                                        {isApproved ? (
                                                            <span className="status-badge verified">✓ Live on App (Approved)</span>
                                                        ) : isRejected ? (
                                                            <span className="status-badge rejected" title={p.rejectionReason || "Rejected by admin"}>
                                                                ❌ Rejected by Admin {p.rejectionReason ? `— ${p.rejectionReason}` : ""}
                                                            </span>
                                                        ) : (
                                                            <span className="status-badge pending">⏳ Pending Admin Approval</span>
                                                        )}
                                                    </td>
                                                    <td>{new Date(p.date || p.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</td>
                                                    {isAdmin && (
                                                        <td className="action-cell">
                                                            <button
                                                                type="button"
                                                                className="delete-price-btn"
                                                                onClick={() => handleDeletePrice(pId, p.cropName, p.market)}
                                                                disabled={deletingId === pId}
                                                                title="Delete this reported price (Admin Only)"
                                                                aria-label={`Delete reported price for ${p.cropName}`}
                                                            >
                                                                {deletingId === pId ? "Deleting..." : "🗑️ Delete"}
                                                            </button>
                                                        </td>
                                                    )}
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )
                    )}
                </div>
            </div>
        </div>
    );
}
