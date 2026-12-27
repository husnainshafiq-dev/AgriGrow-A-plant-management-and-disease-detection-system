const Question = require("../models/Question");
const { generateQuestionAnswer } = require("../services/questionAiService");
const asyncHandler = require("express-async-handler");
const { sendSuccess, sendError } = require("../utils/apiResponse");

const hasRealAiAnswer = (answer) => Boolean(
    typeof answer === "string" && answer.trim() &&
    !/^Expert AI response is currently pending\b/i.test(answer.trim())
);

const serializeQuestion = (question) => {
    const doc = question.toObject ? question.toObject() : { ...question };
    if (!hasRealAiAnswer(doc.aiAnswer)) {
        doc.aiAnswer = "";
        doc.aiStatus = doc.aiStatus === "pending" ? "pending" : "unavailable";
    } else {
        doc.aiStatus = "ready";
    }
    return doc;
};

const buildQuestionPrompt = (question) => `
You are AgriGrow Expert AI. Help this farmer in Pakistan with the question below.
Title: "${question.title}"
Category: "${question.category}"
Crop: "${question.cropName || "unspecified"}"
Location: ${question.location?.province || "unspecified"}, ${question.location?.district || "unspecified"}

Farmer's question details:
"${question.body}"

Give a clear, practical answer in the language used by the farmer when possible. Explain likely causes without pretending to have inspected the crop. List safe next steps, when to consult a local agronomist, and prevention tips. If discussing pesticides, avoid unverified dosages and advise following the local product label. Keep it under 350 words.
`;

const answerQuestionWithAi = async (question, userId) => {
    question.aiStatus = "pending";
    question.aiAnswer = "";
    await question.save();
    try {
        const answer = await generateQuestionAnswer(buildQuestionPrompt(question), userId);
        if (!answer?.trim()) throw new Error("AI returned an empty answer");
        question.aiAnswer = answer.trim();
        question.aiStatus = "ready";
    } catch (error) {
        console.error("AI Expert consultation generation failed:", error.response?.status || error.message);
        question.aiAnswer = "";
        question.aiStatus = "unavailable";
    }
    await question.save();
    return question.aiStatus === "ready";
};

// @desc    Get all questions with filters, search, and pagination
// @route   GET /api/questions
// @access  Public
const getQuestions = asyncHandler(async (req, res) => {
    const { category, status, search, sort, page = 1, limit = 10 } = req.query;
    const filter = {};

    if (category) filter.category = category;
    if (status) filter.status = status;
    
    if (search) {
        filter.$text = { $search: search };
    }

    const skip = (page - 1) * limit;
    if (sort === "unanswered") filter.status = "open";

    const queryBuilder = Question.find(filter)
        .populate("user", "name avatar role")
        .select("-answers.upvotes"); // Hide voter sub-arrays to optimize payload

    // Sort order logic
    if (sort === "popular") {
        queryBuilder.sort({ upvotesCount: -1, createdAt: -1 });
    } else if (sort === "unanswered") {
        queryBuilder.sort({ createdAt: -1 });
    } else {
        // default: recent
        queryBuilder.sort({ createdAt: -1 });
    }

    const questions = await queryBuilder.skip(skip).limit(Number(limit));
    const total = await Question.countDocuments(filter);

    // Map to include total upvotes / replies count
    const formatted = questions.map(q => {
        const doc = serializeQuestion(q);
        doc.upvotesCount = q.upvotes.length;
        doc.answersCount = q.answers.length;
        delete doc.upvotes;
        return doc;
    });

    sendSuccess(res, 200, "Questions list retrieved", {
        questions: formatted,
        total,
        page: Number(page),
        pages: Math.ceil(total / limit)
    });
});

// @desc    Create new question & get AI expert response
// @route   POST /api/questions
// @access  Private
const createQuestion = asyncHandler(async (req, res) => {
    const { title, body, category, tags, cropName, province, district, isUrgent } = req.body;

    if (!title || !body || !category) {
        return sendError(res, 400, "Please provide title, body, and category");
    }

    const question = await Question.create({
        user: req.user._id,
        title,
        body,
        category,
        tags: tags || [],
        cropName,
        location: { province, district },
        isUrgent: isUrgent || false,
        aiStatus: "pending"
    });

    await answerQuestionWithAi(question, req.user._id);

    sendSuccess(res, 201, "Question submitted successfully", serializeQuestion(question));
});

// @desc    Get questions asked by the logged-in user
// @route   GET /api/questions/my
// @access  Private
const getMyQuestions = asyncHandler(async (req, res) => {
    const questions = await Question.find({ user: req.user._id })
        .sort({ createdAt: -1 });
    sendSuccess(res, 200, "My questions retrieved", questions.map(serializeQuestion));
});

// @desc    Get single question detail & increment views
// @route   GET /api/questions/:id
// @access  Public
const getQuestion = asyncHandler(async (req, res) => {
    const question = await Question.findByIdAndUpdate(
        req.params.id,
        { $inc: { viewCount: 1 } },
        { new: true }
    )
    .populate("user", "name avatar role experience specializations")
    .populate("answers.user", "name avatar role experience specializations");

    if (!question) {
        return sendError(res, 404, "Question not found");
    }

    sendSuccess(res, 200, "Question details retrieved", serializeQuestion(question));
});

// @desc    Retry AI generation for a question whose answer is unavailable
// @route   POST /api/questions/:id/ai-answer
// @access  Author or admin
const retryAiAnswer = asyncHandler(async (req, res) => {
    const question = await Question.findById(req.params.id);
    if (!question) return sendError(res, 404, "Question not found");

    const isOwner = question.user.toString() === req.user._id.toString();
    const isAdmin = ["admin", "superadmin"].includes(req.user.role);
    if (!isOwner && !isAdmin) return sendError(res, 403, "Only the author or an admin can retry this AI answer");

    if (hasRealAiAnswer(question.aiAnswer)) {
        return sendSuccess(res, 200, "AI answer already available", serializeQuestion(question));
    }
    if (question.aiStatus === "pending") {
        return sendError(res, 409, "AI answer is already being generated");
    }

    const succeeded = await answerQuestionWithAi(question, req.user._id);
    if (!succeeded) return sendError(res, 503, "AI answer is unavailable right now. Please try again later.");
    sendSuccess(res, 200, "AI answer generated", serializeQuestion(question));
});

// @desc    Submit an answer to a question
// @route   POST /api/questions/:id/answers
// @access  Private
const postAnswer = asyncHandler(async (req, res) => {
    const { body } = req.body;

    if (!body) {
        return sendError(res, 400, "Please provide answer body");
    }

    const question = await Question.findById(req.params.id);
    if (!question) {
        return sendError(res, 404, "Question not found");
    }

    const isExpert = ["superadmin", "admin", "editor"].includes(req.user.role) || (req.user.experience && req.user.experience > 5);

    question.answers.push({
        user: req.user._id,
        authorName: req.user.name,
        body,
        isExpert: !!isExpert
    });

    question.status = "answered";
    await question.save();

    const updated = await Question.findById(req.params.id)
        .populate("answers.user", "name avatar role experience specializations");

    sendSuccess(res, 201, "Answer posted successfully", updated.answers[updated.answers.length - 1]);
});

// @desc    Accept an answer (by question owner)
// @route   PATCH /api/questions/:id/answers/:answerId/accept
// @access  Private
const acceptAnswer = asyncHandler(async (req, res) => {
    const question = await Question.findById(req.params.id);
    
    if (!question) {
        return sendError(res, 404, "Question not found");
    }

    if (question.user.toString() !== req.user._id.toString()) {
        return sendError(res, 403, "Only the author of the question can accept an answer");
    }

    let found = false;
    question.answers.forEach(ans => {
        if (ans._id.toString() === req.params.answerId) {
            ans.isAccepted = true;
            found = true;
        } else {
            ans.isAccepted = false; // Reset others
        }
    });

    if (!found) {
        return sendError(res, 404, "Answer not found");
    }

    question.status = "resolved";
    await question.save();

    sendSuccess(res, 200, "Answer accepted successfully", question);
});

// @desc    Upvote a question
// @route   POST /api/questions/:id/upvote
// @access  Private
const upvoteQuestion = asyncHandler(async (req, res) => {
    const question = await Question.findById(req.params.id);

    if (!question) {
        return sendError(res, 404, "Question not found");
    }

    const voterId = req.user._id;
    const index = question.upvotes.indexOf(voterId);

    if (index > -1) {
        // Already upvoted, so toggle/remove
        question.upvotes.splice(index, 1);
    } else {
        // Add upvote
        question.upvotes.push(voterId);
    }

    await question.save();
    sendSuccess(res, 200, "Upvote toggled", { upvotesCount: question.upvotes.length });
});

// @desc    Upvote an answer
// @route   POST /api/questions/:id/answers/:answerId/upvote
// @access  Private
const upvoteAnswer = asyncHandler(async (req, res) => {
    const question = await Question.findById(req.params.id);

    if (!question) {
        return sendError(res, 404, "Question not found");
    }

    const answer = question.answers.id(req.params.answerId);
    if (!answer) {
        return sendError(res, 404, "Answer not found");
    }

    const voterId = req.user._id;
    const index = answer.upvotes.indexOf(voterId);

    if (index > -1) {
        answer.upvotes.splice(index, 1);
    } else {
        answer.upvotes.push(voterId);
    }

    await question.save();
    sendSuccess(res, 200, "Answer upvote toggled", { upvotesCount: answer.upvotes.length });
});

module.exports = {
    getQuestions,
    createQuestion,
    getMyQuestions,
    getQuestion,
    retryAiAnswer,
    postAnswer,
    acceptAnswer,
    upvoteQuestion,
    upvoteAnswer
};
