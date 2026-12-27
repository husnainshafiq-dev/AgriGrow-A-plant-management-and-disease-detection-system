const axios = require("axios");
const config = require("../config/env");
const geminiService = require("./geminiService");

// Q&A uses a model verified for generateContent. An override can be set on the API host.
const QUESTION_AI_MODEL = process.env.QUESTION_AI_MODEL || "gemini-3.5-flash-lite";

const generateQuestionAnswer = async (prompt, userId) => {
    if (config.GEMINI_API_KEY) {
        geminiService.checkRateLimit(userId);
        try {
            const response = await axios.post(
                `https://generativelanguage.googleapis.com/v1beta/models/${QUESTION_AI_MODEL}:generateContent`,
                {
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.4, maxOutputTokens: 1800 }
                },
                {
                    headers: { "x-goog-api-key": config.GEMINI_API_KEY },
                    timeout: 20000
                }
            );
            const text = response.data?.candidates?.[0]?.content?.parts
                ?.map((part) => part.text || "").join("\n").trim();
            if (!text) throw new Error("AI returned an empty answer");
            return text;
        } catch (error) {
            console.warn("Question AI: Gemini unavailable", error.response?.status || error.code || error.message);
            if (!config.OPENROUTER_API_KEY) throw error;
        }
    }

    // The existing advisory service can use OpenRouter when Google is unavailable.
    // The direct request above already counted this user against the AI rate limit.
    const fallback = await geminiService.getAdvisory(
        prompt, {}, config.GEMINI_API_KEY ? undefined : userId
    );
    const text = fallback?.text?.trim();
    if (!text) throw new Error("AI returned an empty answer");
    return text;
};

module.exports = { generateQuestionAnswer };
