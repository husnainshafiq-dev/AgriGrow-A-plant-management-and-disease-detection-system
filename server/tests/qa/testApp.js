// ============================================================
// QA test harness — builds an Express app that mirrors the
// middleware stack in server.js (helmet, mongo-sanitize, hpp,
// JSON parsing, cookies, all /api routes, 404, error handler)
// WITHOUT calling app.listen() or connecting to the real DB.
//
// External services (Gemini AI, OpenWeather, ML service) are
// mocked by each test file with jest.mock() so the suite runs
// offline and deterministically.
// ============================================================
const express = require("express");
const helmet = require("helmet");
const mongoSanitize = require("express-mongo-sanitize");
const hpp = require("hpp");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const config = require("../../config/env");
const { AppError, errorHandler } = require("../../middleware/errorHandler");

const buildApp = () => {
    const app = express();
    app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
    app.use(mongoSanitize());
    app.use(hpp());
    app.use(express.json({ limit: "5mb" }));
    app.use(express.urlencoded({ extended: true, limit: "250kb" }));
    app.use(cookieParser());

    app.use("/api/auth", require("../../routes/authRoutes"));
    app.use("/api/disease", require("../../routes/diseaseRoutes"));
    app.use("/api/advisory", require("../../routes/advisoryRoutes"));
    app.use("/api/farms", require("../../routes/farmRoutes"));
    app.use("/api/cost", require("../../routes/costRoutes"));
    app.use("/api/suitability", require("../../routes/suitabilityRoutes"));
    app.use("/api/dashboard", require("../../routes/dashboardRoutes"));
    app.use("/api/blog", require("../../routes/blogRoutes"));
    app.use("/api/forum", require("../../routes/forumRoutes"));
    app.use("/api/admin", require("../../routes/adminRoutes"));
    app.use("/api/weather", require("../../routes/weatherAlertRoutes"));
    app.use("/api/calendar", require("../../routes/calendarRoutes"));
    app.use("/api/market", require("../../routes/marketPriceRoutes"));
    app.use("/api/questions", require("../../routes/questionRoutes"));
    app.use("/api/bookmarks", require("../../routes/bookmarkRoutes"));

    // Same health endpoint logic as server.js
    const { checkHealth } = require("../../services/mlService");
    app.get("/api/health", async (_req, res) => {
        try {
            const ml = await checkHealth();
            const ready = (ml.status === "available" || ml.status === "healthy") && ml.model_loaded === true;
            res.json({ success: true, status: ready ? "ready" : "loading", ml_service: ml });
        } catch (error) {
            res.json({ success: false, status: "loading", ml_service: { status: "unavailable", error: error.message } });
        }
    });

    const { handleMulterError } = require("../../middleware/upload");
    app.use(handleMulterError);
    app.use((req, _res, next) => next(new AppError(`Route not found: ${req.originalUrl}`, 404)));
    app.use(errorHandler);
    return app;
};

let mongoServer;
const connectMemoryDB = async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
};
const disconnectMemoryDB = async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
};

const tokenFor = (user, opts = {}) =>
    jwt.sign({ id: user._id, role: user.role }, config.JWT_SECRET, { expiresIn: "1d", ...opts });

const bearer = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` });

// Small closed square polygon near Lahore ([lng, lat])
const SQUARE = [[
    [74.30, 31.50],
    [74.31, 31.50],
    [74.31, 31.51],
    [74.30, 31.51],
    [74.30, 31.50],
]];

module.exports = { buildApp, connectMemoryDB, disconnectMemoryDB, tokenFor, bearer, SQUARE };
