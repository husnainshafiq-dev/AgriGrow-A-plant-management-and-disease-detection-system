import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "../../context/LanguageContext";
import ExpertQA from "../ExpertQA";

vi.mock("../../context/AuthContext", () => ({
    useAuth: () => ({ isAuthenticated: true, user: { id: "farmer-1", role: "farmer" }, authHeaders: () => ({ Authorization: "Bearer test" }) })
}));
vi.mock("../../components/BookmarkButton", () => ({ default: () => null }));

test("shows human reply status and never requests an AI answer", async () => {
    localStorage.setItem("agrigrow_lang", "en");
    const question = {
        _id: "q1", title: "Wheat sowing dates", body: "When should I sow?",
        category: "crop-planning", createdAt: new Date().toISOString(),
        user: { _id: "farmer-1", name: "Farmer" }, answers: [], answersCount: 0, upvotesCount: 0, viewCount: 1,
        aiStatus: "unavailable", aiAnswer: "Legacy AI text"
    };
    global.fetch = vi.fn(async (url) => {
        if (url === "/api/questions/q1") return { ok: true, json: async () => ({ data: question }) };
        return { ok: true, json: async () => ({ data: { questions: [question], pages: 1 } }) };
    });
    render(<MemoryRouter><LanguageProvider><ExpertQA /></LanguageProvider></MemoryRouter>);
    fireEvent.click(await screen.findByText("Wheat sowing dates"));
    expect(await screen.findByText("Awaiting an expert answer")).toBeInTheDocument();
    expect(screen.queryByText("Legacy AI text")).not.toBeInTheDocument();
    expect(screen.queryByText("Retry AI answer")).not.toBeInTheDocument();
    await waitFor(() => expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining("ai-answer"), expect.anything()));
});
