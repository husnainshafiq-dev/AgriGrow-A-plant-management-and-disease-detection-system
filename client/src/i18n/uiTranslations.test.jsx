import { fireEvent, render, screen } from "@testing-library/react";
import { useLanguage, LanguageProvider } from "../context/LanguageContext";
import { uiTranslations } from "./uiTranslations";

const leaves = (object, prefix = "") => Object.entries(object).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : leaves(value, path);
});

function Example() {
    const { t, setLanguage } = useLanguage();
    return <>
        <h1>{t("homeUi.detector")}</h1>
        <p>{t("communityUi.noGuides")}</p>
        <button onClick={() => setLanguage("pa")}>Punjabi</button>
        <button onClick={() => setLanguage("ur")}>Urdu</button>
    </>;
}

it("has the same UI translation keys in English, Urdu and Punjabi", () => {
    const english = leaves(uiTranslations.en).sort();
    expect(leaves(uiTranslations.ur).sort()).toEqual(english);
    expect(leaves(uiTranslations.pa).sort()).toEqual(english);
});

it("changes visible copy as well as direction when a language is selected", () => {
    localStorage.setItem("agrigrow_lang", "en");
    render(<LanguageProvider><Example /></LanguageProvider>);
    expect(screen.getByRole("heading")).toHaveTextContent("Plant Disease Detector");
    fireEvent.click(screen.getByRole("button", { name: "Punjabi" }));
    expect(screen.getByRole("heading")).toHaveTextContent(uiTranslations.pa.homeUi.detector);
    expect(screen.getByText(uiTranslations.pa.communityUi.noGuides)).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    fireEvent.click(screen.getByRole("button", { name: "Urdu" }));
    expect(screen.getByRole("heading")).toHaveTextContent(uiTranslations.ur.homeUi.detector);
});
