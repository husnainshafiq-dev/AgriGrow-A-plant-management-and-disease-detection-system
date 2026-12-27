import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "../../context/LanguageContext";
import DiseaseGuidance from "../DiseaseGuidance";

vi.mock("../../context/AuthContext", () => ({
    useAuth: () => ({ isAuthenticated: true, authHeaders: () => ({ Authorization: "Bearer test" }) })
}));

test("shows preset disease steps before AI and requests extra advice only on click", async () => {
    localStorage.setItem("agrigrow_lang", "en");
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ data: { isFallback: false, fullAdvisory: "Check moisture and ask an agronomist." } }) }));
    render(<LanguageProvider><DiseaseGuidance result={{ prediction: "Tomato Early Blight", confidence: 94, isHealthy: false, recommendation: "Remove affected leaves." }} isOnline /></LanguageProvider>);
    expect(screen.getByText("First steps after detection")).toBeInTheDocument();
    expect(screen.getByText("Remove affected leaves.")).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Need more detail? Ask AI" }));
    await waitFor(() => expect(screen.getByText("Check moisture and ask an agronomist.")).toBeInTheDocument());
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).disease).toBe("Tomato Early Blight");
});
