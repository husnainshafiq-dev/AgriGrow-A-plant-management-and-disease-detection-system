// ============================================================
// 🗺️ Dashboard Controller — Precision Agriculture Endpoints
// ============================================================
//
// ENDPOINTS:
//   POST   /api/dashboard/fields          — Save a new field (polygon + area)
//   GET    /api/dashboard/fields          — List user's fields
//   GET    /api/dashboard/fields/:id      — Get single field details
//   DELETE /api/dashboard/fields/:id      — Delete a field
//   GET    /api/dashboard/weather         — Fetch weather for coordinates
//   POST   /api/dashboard/analyze/crops   — AI crop advice from farmer inputs
//   POST   /api/dashboard/scan            — Upload image for disease scan within a field
//
// ============================================================

const mongoose = require("mongoose");
const asyncHandler = require("express-async-handler");
const GeoField = require("../models/GeoField");
const { AppError } = require("../middleware/errorHandler");
const logger = require("../utils/logger");

const {
    calculateCentroid,
    calculateArea,
    fetchWeather,
    fetchForecast,
    getMockWeather,
    detectSeason,
    buildCropsPrompt,
} = require("../services/dashboardService");

const { callGemini } = require("../services/geminiService");

const buildFallbackCropRecommendation = ({ locationName, soilType, waterAccess, plantingSeason, cropGroup, goal, areaAcres }) => {
    const cropByGroup = {
        grains: ["Wheat", "Maize", "Barley"],
        vegetables: ["Tomato", "Okra", "Onion"],
        pulses: ["Chickpea", "Lentil", "Mung bean"],
        oilseeds: ["Mustard", "Sunflower", "Canola"],
        any: ["Wheat", "Chickpea", "Mustard"],
    };
    const crops = cropByGroup[cropGroup] || cropByGroup.any;
    const waterNote = waterAccess === "low-water"
        ? "Prefer drip or carefully timed irrigation and mulch where practical."
        : `Plan irrigation around the available ${waterAccess || "water"} source and local rainfall.`;
    const lines = crops.map((crop, index) => `${index + 1}. **${crop}** — suitable starting option for ${locationName} in the ${plantingSeason} season on ${soilType} soil. ${waterNote} Goal: ${goal}. Verify seed variety, soil test, and local market conditions with an agronomist before planting.`);
    return ["## 🌾 Best Crops to Grow", `Built-in guidance for ${areaAcres} acres in ${locationName}. It is a planning baseline and does not replace a local soil test or live market check.`, ...lines].join("\n\n");
};

// ============================================================
// POST /api/dashboard/fields — Save a new field
// ============================================================
/**
 * Save a user-drawn polygon as a GeoField document.
 *
 * Request body:
 *   {
 *     name: "North Field",
 *     description: "Wheat field near river",
 *     boundary: {
 *       type: "Polygon",
 *       coordinates: [[[lng,lat], [lng,lat], ...]]
 *     }
 *   }
 *
 * The controller automatically:
 *   1. Calculates the centroid from the polygon
 *   2. Calculates the area in acres
 *   3. Detects the current season
 *   4. Fetches weather for the centroid
 */
const saveField = asyncHandler(async (req, res) => {
    const { name, description, locationName, season, boundary } = req.body;

    // Validate polygon
    if (
        !boundary ||
        !boundary.coordinates ||
        !boundary.coordinates[0] ||
        boundary.coordinates[0].length < 4 // Min 3 points + closing point
    ) {
        throw new AppError(
            "Invalid polygon: must have at least 3 points (4 coordinates including closing point)",
            400
        );
    }

    if (!name || !name.trim()) {
        throw new AppError("Field name is required", 400);
    }

    // 1. Calculate centroid
    const centroid = calculateCentroid(boundary.coordinates);

    // 2. Calculate area in acres
    const areaAcres = calculateArea(boundary.coordinates, "acres");

    if (areaAcres <= 0) {
        throw new AppError("Could not calculate a valid area from the polygon", 400);
    }

    // 3. Detect season
    const seasonInfo = detectSeason();

    // 4. Fetch weather (non-blocking — don't fail if weather API is down)
    let weather = null;
    try {
        weather = await fetchWeather(centroid.lat, centroid.lng);
    } catch (err) {
        logger.warn(`Weather fetch failed for field save: ${err.message}`);
    }

    // 5. Save to MongoDB
    const geoField = await GeoField.create({
        user: req.user?._id || req.user?.id || "000000000000000000000000", // Fallback for demo
        name: name.trim(),
        description: description?.trim() || "",
        boundary: {
            type: "Polygon",
            coordinates: boundary.coordinates,
        },
        centroid: {
            type: "Point",
            coordinates: [centroid.lng, centroid.lat],
        },
        area: {
            value: areaAcres,
            unit: "acres",
        },
        locationName: locationName?.trim() || weather?.locationName || `Farmland (${centroid.lat.toFixed(4)}°, ${centroid.lng.toFixed(4)}°)`,
        weather: weather || undefined,
        season: season || seasonInfo.season,
    });

    logger.info(
        `New field saved: "${name}" — ${areaAcres.toFixed(2)} acres at [${centroid.lat.toFixed(4)}, ${centroid.lng.toFixed(4)}]`
    );

    res.status(201).json({
        success: true,
        data: geoField,
    });
});

// ============================================================
// GET /api/dashboard/fields — List user's fields
// ============================================================
const getFields = asyncHandler(async (req, res) => {
    const userId = req.user?._id || req.user?.id;

    // Anonymous visitors have no saved fields — never list other users' fields
    if (!userId) {
        return res.json({ success: true, count: 0, data: [] });
    }

    const fields = await GeoField.find({ user: userId, isActive: true })
        .sort({ createdAt: -1 })
        .select("-diseasePoints") // Exclude embedded disease points for list view
        .lean();

    res.json({
        success: true,
        count: fields.length,
        data: fields,
    });
});

// ============================================================
// GET /api/dashboard/fields/:id — Get single field
// ============================================================
const getField = asyncHandler(async (req, res) => {
    const userId = req.user?._id || req.user?.id;
    if (!userId) {
        throw new AppError("Please log in to view this field", 401);
    }

    // Owner-only: another user's field is reported as "not found"
    const field = await GeoField.findOne({ _id: req.params.id, user: userId }).lean();

    if (!field) {
        throw new AppError("Field not found", 404);
    }

    res.json({
        success: true,
        data: field,
    });
});

// ============================================================
// DELETE /api/dashboard/fields/:id — Delete a field
// ============================================================
const deleteField = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const userId = req.user?._id || req.user?.id;

    if (!userId) {
        throw new AppError("Please log in to delete a field", 401);
    }

    // Owner-only delete: never remove a field that belongs to someone else
    const field = mongoose.Types.ObjectId.isValid(id)
        ? await GeoField.findOneAndDelete({ _id: id, user: userId })
        : null;

    if (!field) {
        throw new AppError("Field not found", 404);
    }

    res.json({
        success: true,
        message: "Field deleted successfully",
    });
});

// ============================================================
// GET /api/dashboard/weather?lat=x&lng=y — Fetch weather
// ============================================================
const getWeather = asyncHandler(async (req, res) => {
    const { lat, lng } = req.query;

    if (!lat || !lng) {
        throw new AppError("Latitude (lat) and longitude (lng) are required", 400);
    }

    const latitude = parseFloat(lat);
    const longitude = parseFloat(lng);

    if (isNaN(latitude) || isNaN(longitude)) {
        throw new AppError("Invalid latitude or longitude values", 400);
    }

    // Fetch current weather and forecast in parallel
    const [weather, forecast] = await Promise.all([
        fetchWeather(latitude, longitude).catch((err) => {
            logger.warn(`Weather fetch failed in getWeather: ${err.message}`);
            return getMockWeather();
        }),
        fetchForecast(latitude, longitude).catch((err) => {
            logger.warn(`Forecast fetch failed in getWeather: ${err.message}`);
            return [];
        }),
    ]);

    const seasonInfo = detectSeason();

    res.json({
        success: true,
        data: {
            current: weather || getMockWeather(),
            forecast: forecast || [],
            season: seasonInfo,
        },
    });
});

// ============================================================
// POST /api/dashboard/analyze/crops
// ============================================================
const analyzeCrops = asyncHandler(async (req, res) => {
    const { areaAcres, locationName, soilType, waterAccess, plantingSeason, cropGroup, goal, language = "en" } = req.body;
    const area = Number(areaAcres);
    if (!Number.isFinite(area) || area <= 0 || area > 100000) throw new AppError("Enter a valid field area in acres", 400);
    if (typeof locationName !== "string" || !locationName.trim() || locationName.length > 120) throw new AppError("Enter the farm location", 400);
    const choices = { soilType, waterAccess, plantingSeason, cropGroup, goal, language };
    const allowed = {
        soilType: ["loam", "clay", "sandy", "silt", "unknown"],
        waterAccess: ["canal", "tube-well", "rainfed", "limited"],
        plantingSeason: ["rabi", "kharif", "zaid"],
        cropGroup: ["grains", "vegetables", "pulses", "oilseeds", "any"],
        goal: ["low-water", "income", "food", "soil-health"],
        language: ["en", "ur", "pa"]
    };
    if (Object.entries(allowed).some(([key, values]) => !values.includes(choices[key]))) throw new AppError("Complete all crop planning choices", 400);

    const prompt = buildCropsPrompt(null, { seasonName: plantingSeason }, area, locationName.trim(), choices);

    try {
        const aiResult = await callGemini(prompt, { temperature: 0.5, maxTokens: 2300 });
        if (!aiResult?.text?.trim() || ["MAX_TOKENS", "length"].includes(aiResult.finishReason)) throw new Error("Incomplete AI response");
        res.json({ success: true, data: { recommendation: { fullResponse: aiResult.text }, source: "ai" } });
    } catch (err) {
        logger.error(`Gemini crops error; using deterministic fallback: ${err.message}`);
        res.json({ success: true, data: { recommendation: { fullResponse: buildFallbackCropRecommendation({ locationName: locationName.trim(), areaAcres: area, soilType, waterAccess, plantingSeason, cropGroup, goal }) }, source: "fallback" } });
    }
});

// ============================================================
// POST /api/dashboard/scan — Disease scan within a field
// ============================================================
/**
 * Upload a crop image for disease prediction and link it
 * to a field as a GeoJSON Point disease report.
 *
 * Uses the existing ML service for disease detection (or accepts client prediction),
 * then links the scan to a field with weather telemetry.
 */
const scanDisease = asyncHandler(async (req, res) => {
    if (!req.file) {
        throw new AppError("Please upload an image file", 400);
    }

    const { fieldId, lat, lng } = req.body;

    const latitude = parseFloat(lat) || 0;
    const longitude = parseFloat(lng) || 0;

    // 1. Get the image URL
    const imageUrl = `/uploads/disease/${req.file.filename}`;

    // 2. Check if client provided prediction (from browser TensorFlow.js model)
    let mlResult = null;
    if (req.body.prediction) {
        try {
            const parsed = typeof req.body.prediction === "string"
                ? JSON.parse(req.body.prediction)
                : req.body.prediction;
            mlResult = {
                prediction: parsed.prediction || parsed.disease || "Unknown",
                confidence: Number(parsed.confidence) || 0,
                is_healthy: Boolean(parsed.is_healthy ?? parsed.isHealthy),
                description: parsed.description || "",
                recommendation: parsed.recommendation || "",
                top_predictions: parsed.top_predictions || parsed.topPredictions || [],
            };
        } catch (_) {
            mlResult = {
                prediction: String(req.body.prediction),
                confidence: Number(req.body.confidence) || 0,
                is_healthy: req.body.isHealthy === "true" || req.body.is_healthy === "true",
                description: req.body.description || "",
                recommendation: req.body.recommendation || "",
                top_predictions: [],
            };
        }
    }

    // 3. If no client prediction, call the Python ML microservice
    if (!mlResult) {
        const { predictDisease } = require("../services/mlService");
        try {
            mlResult = await predictDisease(req.file.path);
        } catch (err) {
            logger.warn(`ML prediction error: ${err.message}`);
            // Return 503 so client knows to fall back to browser model
            return res.status(503).json({
                success: false,
                error: "ML service unavailable",
                message: "Online disease detection service is temporarily unavailable",
            });
        }
    }

    // 4. Fetch weather for context
    let weather = null;
    if (latitude && longitude) {
        try {
            weather = await fetchWeather(latitude, longitude);
        } catch (err) {
            logger.warn(`Weather fetch failed during scan: ${err.message}`);
        }
    }

    // 5. Build disease point
    const diseasePoint = {
        location: {
            type: "Point",
            coordinates: [longitude, latitude],
        },
        imageUrl,
        imageOriginalName: req.file.originalname,
        prediction: {
            disease: mlResult.prediction || "Unknown",
            confidence: mlResult.confidence || 0,
            isHealthy: Boolean(mlResult.is_healthy ?? mlResult.isHealthy),
        },
        weatherAtScan: weather || undefined,
        scannedAt: new Date(),
    };

    // 6. If linked to a field, add the disease point
    if (fieldId && mongoose.Types.ObjectId.isValid(fieldId)) {
        try {
            await GeoField.findByIdAndUpdate(fieldId, {
                $push: { diseasePoints: diseasePoint },
            });
        } catch (err) {
            logger.warn(`Failed to add disease point to field: ${err.message}`);
        }
    }

    res.json({
        success: true,
        data: {
            ...diseasePoint,
            mlResult,
        },
    });
});

module.exports = {
    saveField,
    getFields,
    getField,
    deleteField,
    getWeather,
    analyzeCrops,
    scanDisease,
};
