import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "../../context/LanguageContext";
import ExpertQA from "../ExpertQA";

vi.mock("../../context/AuthContext", () => ({
    useAuth: () => ({
        isAuthenticated: true,
        user: { id: "farmer-1", role: "farmer" },
        authHeaders: () => ({ Authorization: "Bearer test" })
    })
}));
vi.mock("../../components/BookmarkButton", () => ({ default: () => null }));

test("shows an honest unavailable state for a legacy placeholder and offers retry", async () => {
    localStorage.setItem("agrigrow_lang", "en");
    let answerReady = false;
    const question = () => ({
        _id: "q1", title: "Wheat sowing dates", body: "When should I sow?",
        category: "crop-planning", createdAt: new Date().toISOString(),
        user: { _id: "farmer-1", name: "Farmer" }, answers: [], answersCount: 0, upvotesCount: 0, viewCount: 1,
        aiStatus: answerReady ? "ready" : "unavailable",
        aiAnswer: answerReady ? "Sow after checking local weather and soil moisture." : "Expert AI response is currently pending. An advisor will review your question shortly."
    });
    global.fetch = vi.fn(async (url, options = {}) => {
        if (url === "/api/questions/q1/ai-answer" && options.method === "POST") {
            answerReady = true;
            return { ok: true, json: async () => ({ data: question() }) };
        }
        if (url === "/api/questions/q1") return { ok: true, json: async () => ({ data: question() }) };
        return { ok: true, json: async () => ({ data: { questions: [question()], pages: 1 } }) };
    });

    render(<MemoryRouter><LanguageProvider><ExpertQA /></LanguageProvider></MemoryRouter>);
    fireEvent.click(await screen.findByText("Wheat sowing dates"));
    expect(await screen.findByText("AI answer unavailable")).toBeInTheDocument();
    expect(screen.queryByText("AgriGrow Expert AI")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry AI answer" }));
    await waitFor(() => expect(screen.getByText(/Sow after checking local weather/)).toBeInTheDocument());
    expect(screen.getByText("AgriGrow Expert AI")).toBeInTheDocument();
});
