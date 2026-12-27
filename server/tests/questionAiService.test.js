jest.mock("axios", () => ({ post: jest.fn() }));
jest.mock("../config/env", () => ({
    GEMINI_API_KEY: "test-gemini-key",
    OPENROUTER_API_KEY: "test-router-key"
}));
jest.mock("../services/geminiService", () => ({
    checkRateLimit: jest.fn(),
    getAdvisory: jest.fn()
}));

const axios = require("axios");
const geminiService = require("../services/geminiService");
const { generateQuestionAnswer } = require("../services/questionAiService");

beforeEach(() => jest.clearAllMocks());

test("uses Gemini for a real answer without exposing the key in the URL", async () => {
    axios.post.mockResolvedValue({ data: { candidates: [{ content: { parts: [{ text: "Water the wheat after checking soil moisture." }] } }] } });

    await expect(generateQuestionAnswer("How should I water wheat?", "farmer-1"))
        .resolves.toContain("soil moisture");
    expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining("gemini-3.5-flash-lite:generateContent"),
        expect.any(Object),
        expect.objectContaining({ headers: { "x-goog-api-key": "test-gemini-key" } })
    );
    expect(axios.post.mock.calls[0][0]).not.toContain("test-gemini-key");
    expect(geminiService.getAdvisory).not.toHaveBeenCalled();
});

test("tries the configured secondary provider when Gemini fails", async () => {
    axios.post.mockRejectedValue(Object.assign(new Error("Unavailable"), { response: { status: 503 } }));
    geminiService.getAdvisory.mockResolvedValue({ text: "Use a soil moisture test." });

    await expect(generateQuestionAnswer("Wheat irrigation", "farmer-1"))
        .resolves.toBe("Use a soil moisture test.");
    expect(geminiService.getAdvisory).toHaveBeenCalledWith("Wheat irrigation", {}, undefined);
});
