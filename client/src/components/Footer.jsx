import { useLocation } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";

export default function Footer({ isOnline, isModelLoaded }) {
    const { t } = useLanguage();
    const location = useLocation();
    const isDashboard = location.pathname === "/dashboard";
    const isOfflineActive = !isOnline && isModelLoaded;

    return (
        <footer className={`landing-footer glass-panel ${isDashboard ? "dashboard-footer" : ""}`}>
            <div className="footer-content">
                <div className="footer-logo">
                    <span className="logo-icon">🌿</span>
                    <h3 className="footer-brand">AgriGrow</h3>
                </div>
                <p className="footer-tech-note">
                    {t("shell.footerTech")}
                </p>
                {isOfflineActive ? (
                    <span className="footer-offline-badge">📡 {t("shell.offlineMode")}</span>
                ) : (
                    <p className="footer-tagline">{t("shell.footerTagline")}</p>
                )}
            </div>
        </footer>
    );
}
