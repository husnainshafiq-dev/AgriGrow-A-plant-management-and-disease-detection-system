import { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import en from "../i18n/en.json";
import ur from "../i18n/ur.json";
import pa from "../i18n/pa.json";
import { uiTranslations } from "../i18n/uiTranslations";

const LanguageContext = createContext(null);
const baseTranslations = { en, ur, pa };

/* ── dot-path resolver ─────────────────────────────────────────── */
function resolve(obj, path, fallback) {
    const keys = path.split(".");
    let current = obj;
    for (const key of keys) {
        if (current == null || typeof current !== "object") return fallback;
        current = current[key];
    }
    return current ?? fallback;
}

export function LanguageProvider({ children }) {
    const [language, setLanguageState] = useState(() => {
        const saved = localStorage.getItem("agrigrow_lang");
        return baseTranslations[saved] ? saved : "en";
    });

    /* Keep document direction and language in sync with the selected copy. */
    useEffect(() => {
        const rtlLangs = ["ur", "pa"];
        document.documentElement.dir = rtlLangs.includes(language) ? "rtl" : "ltr";
        document.documentElement.lang = language;
        document.body.classList.toggle("rtl", rtlLangs.includes(language));
    }, [language]);

    /* ── change language ──────────────────────────────────── */
    const setLanguage = useCallback((lang) => {
        localStorage.setItem("agrigrow_lang", lang);
        setLanguageState(lang);
    }, []);

    /* ── translation function ────────────────────────────── */
    const t = useCallback(
        (key, fallback) => {
            return resolve(uiTranslations[language], key, resolve(baseTranslations[language], key, fallback ?? key));
        },
        [language]
    );

    const isRtl = language === "ur" || language === "pa";

    const value = useMemo(
        () => ({ language, setLanguage, t, isRtl, ready: true }),
        [language, setLanguage, t, isRtl]
    );

    return (
        <LanguageContext.Provider value={value}>
            {children}
        </LanguageContext.Provider>
    );
}

export function useLanguage() {
    const ctx = useContext(LanguageContext);
    if (!ctx) throw new Error("useLanguage must be used within LanguageProvider");
    return ctx;
}

export default LanguageContext;
