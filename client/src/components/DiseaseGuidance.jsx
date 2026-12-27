import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import "./DiseaseGuidance.css";

export default function DiseaseGuidance({ result, isOnline }) {
    const { authHeaders, isAuthenticated } = useAuth();
    const { t } = useLanguage();
    const [advice, setAdvice] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const prediction = result?.mlResult || result;
    const name = typeof prediction?.prediction === "string" ? prediction.prediction : prediction?.prediction?.disease || "";
    const healthy = prediction?.is_healthy ?? prediction?.isHealthy ?? result?.prediction?.isHealthy;
    const confidence = Number(prediction?.confidence ?? result?.prediction?.confidence ?? 0);
    const recommendation = prediction?.recommendation || result?.recommendation || "";
    const canRequest = !healthy && name && confidence >= 60 && !prediction?.isBelowThreshold;

    const requestAdvice = async () => {
        setBusy(true);
        setError("");
        try {
            const response = await fetch("/api/advisory/disease", {
                method: "POST",
                headers: { "Content-Type": "application/json", ...authHeaders() },
                credentials: "include",
                body: JSON.stringify({
                    diseaseReportId: result?.id || undefined,
                    disease: name,
                    confidence,
                    confidenceLevel: prediction?.confidenceLevel || result?.confidenceLevel || "unknown",
                    isHealthy: false,
                    description: prediction?.description || result?.description || "",
                    recommendation,
                    location: result?.locationName || "Pakistan"
                })
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || payload?.data?.isFallback || !payload?.data?.fullAdvisory) throw new Error("AI unavailable");
            setAdvice(payload.data.fullAdvisory);
        } catch {
            setError(t("diseaseAdvice.aiUnavailable"));
        } finally {
            setBusy(false);
        }
    };

    if (!result || healthy) return null;
    return (
        <div className="disease-guidance">
            <h3>{t("diseaseAdvice.firstSteps")}</h3>
            <ol>
                {recommendation && <li>{recommendation}</li>}
                <li>{t("diseaseAdvice.isolate")}</li>
                <li>{t("diseaseAdvice.check")}</li>
                <li>{t("diseaseAdvice.localExpert")}</li>
            </ol>
            {canRequest && !advice && isAuthenticated && isOnline && (
                <button type="button" className="disease-guidance-button" onClick={requestAdvice} disabled={busy}>
                    {busy ? t("diseaseAdvice.loading") : t("diseaseAdvice.askAi")}
                </button>
            )}
            {canRequest && !isOnline && <p>{t("diseaseAdvice.onlineNeeded")}</p>}
            {canRequest && isOnline && !isAuthenticated && <p>{t("diseaseAdvice.signIn")}</p>}
            {error && <p role="alert">{error}</p>}
            {advice && <div className="disease-guidance-ai"><h3>{t("diseaseAdvice.aiTitle")}</h3><p>{advice}</p></div>}
        </div>
    );
}
