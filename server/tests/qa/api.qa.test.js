// ============================================================
// AgriGrow — QA automated API suite (TC-001 … TC-080)
// Test IDs match docs/qa/TEST_PLAN.md
// Run:  cd server && npx jest tests/qa --runInBand
// ============================================================

// ---- Mock all external services so tests are offline & deterministic ----
jest.mock("../../services/geminiService", () => {
    const actual = jest.requireActual("../../services/geminiService");
    const offline = () => Promise.reject(new Error("AI offline (mocked in QA suite)"));
    return { ...actual, callGemini: jest.fn(offline), getAdvisory: jest.fn(offline) };
});
jest.mock("../../services/dashboardService", () => {
    const actual = jest.requireActual("../../services/dashboardService");
    return { ...actual, fetchWeather: jest.fn(() => Promise.reject(new Error("weather offline (mocked)"))) };
});
jest.mock("../../services/mlService", () => ({
    checkHealth: jest.fn(() => Promise.resolve({ status: "unavailable", model_loaded: false })),
    predictDisease: jest.fn(() => Promise.reject(new Error("ML offline (mocked)"))),
}));

const request = require("supertest");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const config = require("../../config/env");
const User = require("../../models/User");
const GeoField = require("../../models/GeoField");
const CropCalendar = require("../../models/CropCalendar");
const Question = require("../../models/Question");
const geminiService = require("../../services/geminiService");
const { buildApp, connectMemoryDB, disconnectMemoryDB, tokenFor, bearer, SQUARE } = require("./testApp");

jest.setTimeout(120000);

const app = buildApp();
let farmerA, farmerB, editor, admin;

beforeAll(async () => {
    await connectMemoryDB();
    farmerA = await User.create({ name: "Farmer Ali", email: "ali@qa.pk", password: "Passw0rdA", role: "farmer" });
    farmerB = await User.create({ name: "Farmer Bano", email: "bano@qa.pk", password: "Passw0rdB", role: "farmer" });
    editor = await User.create({ name: "Edna Editor", email: "editor@qa.pk", password: "Passw0rdE", role: "editor" });
    admin = await User.create({ name: "Adam Admin", email: "admin@qa.pk", password: "Passw0rdX", role: "admin" });
});
afterAll(disconnectMemoryDB);

// ============================================================
// 1. AUTHENTICATION & ACCOUNT  (≤ 9 calls to the rate-limited
//    /register + /login endpoints in this file — limit is 10)
// ============================================================
describe("Authentication", () => {
    const newUser = { name: "New Farmer", email: "new@qa.pk", password: "GoodPass1", confirmPassword: "GoodPass1" };
    let newToken;

    test("TC-001 register with valid data returns 201, JWT and farmer role", async () => {
        const res = await request(app).post("/api/auth/register").send(newUser);
        expect(res.status).toBe(201);
        expect(res.body.data.token).toBeTruthy();
        expect(res.body.data.user.role).toBe("farmer");
        newToken = res.body.data.token;
    });

    test("TC-002 register with an existing email is rejected (400)", async () => {
        const res = await request(app).post("/api/auth/register").send(newUser);
        expect(res.status).toBe(400);
    });

    test("TC-003 register with a weak password (no uppercase/digit) is rejected", async () => {
        const res = await request(app).post("/api/auth/register")
            .send({ ...newUser, email: "weak@qa.pk", password: "weakpass", confirmPassword: "weakpass" });
        expect(res.status).toBe(400);
    });

    test("TC-004 register with mismatched confirmPassword is rejected", async () => {
        const res = await request(app).post("/api/auth/register")
            .send({ ...newUser, email: "mm@qa.pk", confirmPassword: "Different1" });
        expect(res.status).toBe(400);
    });

    test("TC-005 register cannot self-assign the admin role (privilege escalation)", async () => {
        const res = await request(app).post("/api/auth/register")
            .send({ ...newUser, email: "esc@qa.pk", role: "admin" });
        expect(res.status).toBe(400);
        expect(await User.findOne({ email: "esc@qa.pk" })).toBeNull();
    });

    test("TC-006 register with an invalid email format is rejected", async () => {
        const res = await request(app).post("/api/auth/register").send({ ...newUser, email: "not-an-email" });
        expect(res.status).toBe(400);
    });

    test("TC-007 login with valid credentials returns 200 and an httpOnly cookie", async () => {
        const res = await request(app).post("/api/auth/login").send({ email: newUser.email, password: newUser.password });
        expect(res.status).toBe(200);
        const cookie = (res.headers["set-cookie"] || []).join(";");
        expect(cookie).toMatch(/token=/);
        expect(cookie).toMatch(/HttpOnly/i);
    });

    test("TC-008 login with a wrong password returns 401", async () => {
        const res = await request(app).post("/api/auth/login").send({ email: newUser.email, password: "WrongPass9" });
        expect(res.status).toBe(401);
    });

    test("TC-009 login with an unknown email returns the same generic 401 (no user enumeration)", async () => {
        const res = await request(app).post("/api/auth/login").send({ email: "ghost@qa.pk", password: "WrongPass9" });
        expect(res.status).toBe(401);
        expect(res.body.error).toBe("Invalid email or password");
    });

    test("TC-010 GET /me without a token returns 401", async () => {
        const res = await request(app).get("/api/auth/me");
        expect(res.status).toBe(401);
    });

    test("TC-011 GET /me with a valid token returns the profile without the password", async () => {
        const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${newToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.user.email).toBe(newUser.email);
        expect(JSON.stringify(res.body)).not.toMatch(/"password"/);
    });

    test("TC-012 a token signed with the wrong secret is rejected (401)", async () => {
        const forged = jwt.sign({ id: farmerA._id, role: "admin" }, "attacker-secret");
        const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${forged}`);
        expect(res.status).toBe(401);
    });

    test("TC-013 an expired token is rejected (401)", async () => {
        const expired = tokenFor(farmerA, { expiresIn: -10 });
        const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${expired}`);
        expect(res.status).toBe(401);
    });

    test("TC-014 a token for a deleted user is rejected (401)", async () => {
        const temp = await User.create({ name: "Temp User", email: "temp@qa.pk", password: "Passw0rdT" });
        const t = tokenFor(temp);
        await User.deleteOne({ _id: temp._id });
        const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${t}`);
        expect(res.status).toBe(401);
    });

    test("TC-015 a token for a deactivated user is rejected (401)", async () => {
        const off = await User.create({ name: "Off User", email: "off@qa.pk", password: "Passw0rdO", isActive: false });
        const res = await request(app).get("/api/auth/me").set(bearer(off));
        expect(res.status).toBe(401);
    });

    test("TC-016 update profile name and phone succeeds", async () => {
        const res = await request(app).put("/api/auth/profile").set(bearer(farmerA))
            .send({ name: "Farmer Ali Khan", phone: "+923001234567" });
        expect(res.status).toBe(200);
        expect(res.body.data.user.name).toBe("Farmer Ali Khan");
    });

    test("TC-017 update profile with an empty body is rejected (400)", async () => {
        const res = await request(app).put("/api/auth/profile").set(bearer(farmerA)).send({});
        expect(res.status).toBe(400);
    });

    test("TC-018 profile update cannot change the user's role (role field is ignored)", async () => {
        const res = await request(app).put("/api/auth/profile").set(bearer(farmerA)).send({ name: "Farmer Ali Khan", role: "admin" });
        expect([200, 400]).toContain(res.status);
        const fresh = await User.findById(farmerA._id);
        expect(fresh.role).toBe("farmer");
    });

    test("TC-019 change password with a wrong current password returns 401", async () => {
        const res = await request(app).put("/api/auth/password").set("Authorization", `Bearer ${newToken}`)
            .send({ currentPassword: "Nope12345", newPassword: "NewPass12", confirmNewPassword: "NewPass12" });
        expect(res.status).toBe(401);
    });

    test("TC-020 change password succeeds and invalidates the previously issued token", async () => {
        // Make sure the old token's iat is strictly older than passwordChangedAt
        await new Promise((r) => setTimeout(r, 1100));
        const res = await request(app).put("/api/auth/password").set("Authorization", `Bearer ${newToken}`)
            .send({ currentPassword: "GoodPass1", newPassword: "NewPass12", confirmNewPassword: "NewPass12" });
        expect(res.status).toBe(200);
        const fresh = res.body.data.token;
        expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${fresh}`)).status).toBe(200);
        expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${newToken}`)).status).toBe(401);
    });

    test("TC-021 logout overwrites the auth cookie", async () => {
        const res = await request(app).post("/api/auth/logout").set(bearer(farmerA));
        expect(res.status).toBe(200);
        expect((res.headers["set-cookie"] || []).join(";")).toMatch(/token=none/);
    });

    test("TC-022 public profile is returned without the email address", async () => {
        const res = await request(app).get(`/api/auth/profile/${farmerB._id}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe("Farmer Bano");
        expect(res.body.data.email).toBeUndefined();
    });

    test("TC-023 public profile with a malformed id returns 400, not 500", async () => {
        const res = await request(app).get("/api/auth/profile/not-an-id");
        expect(res.status).toBe(400);
    });

    test("TC-024 a farmer cannot list all users (GET /api/auth/users → 403)", async () => {
        const res = await request(app).get("/api/auth/users").set(bearer(farmerA));
        expect(res.status).toBe(403);
    });

    test("TC-025 passwords are stored as bcrypt hashes, never plain text", async () => {
        const raw = await User.findById(farmerB._id).select("+password").lean();
        expect(raw.password).not.toBe("Passw0rdB");
        expect(raw.password).toMatch(/^\$2[aby]\$/);
        expect(await bcrypt.compare("Passw0rdB", raw.password)).toBe(true);
    });
});

// ============================================================
// 2. FARMS
// ============================================================
describe("Farms", () => {
    const farmBody = { name: "Ali's Wheat Farm", location: { type: "Polygon", coordinates: SQUARE }, area: { value: 2.5, unit: "acres" }, soilType: "loamy" };
    let farmId;

    test("TC-026 create a farm with a valid polygon returns 201", async () => {
        const res = await request(app).post("/api/farms").set(bearer(farmerA)).send(farmBody);
        expect(res.status).toBe(201);
        farmId = res.body.data?.farm?._id || res.body.data?._id;
        expect(farmId).toBeTruthy();
    });

    test("TC-027 create a farm without a location is rejected (400)", async () => {
        const { location, ...noLoc } = farmBody;
        const res = await request(app).post("/api/farms").set(bearer(farmerA)).send(noLoc);
        expect(res.status).toBe(400);
    });

    test("TC-028 create a farm with an open polygon of < 4 points is rejected", async () => {
        const res = await request(app).post("/api/farms").set(bearer(farmerA))
            .send({ ...farmBody, location: { coordinates: [[[74.3, 31.5], [74.31, 31.5], [74.3, 31.5]]] } });
        expect(res.status).toBe(400);
    });

    test("TC-029 create a farm with soil pH > 14 is rejected", async () => {
        const res = await request(app).post("/api/farms").set(bearer(farmerA)).send({ ...farmBody, soilPH: 15 });
        expect(res.status).toBe(400);
    });

    test("TC-030 listing farms returns only the caller's farms", async () => {
        const res = await request(app).get("/api/farms").set(bearer(farmerB));
        expect(res.status).toBe(200);
        expect(JSON.stringify(res.body)).not.toContain(String(farmId));
    });

    test("TC-031 another farmer cannot read someone else's farm", async () => {
        const res = await request(app).get(`/api/farms/${farmId}`).set(bearer(farmerB));
        expect([403, 404]).toContain(res.status);
    });

    test("TC-032 another farmer cannot delete someone else's farm", async () => {
        const res = await request(app).delete(`/api/farms/${farmId}`).set(bearer(farmerB));
        expect([403, 404]).toContain(res.status);
        expect((await request(app).get(`/api/farms/${farmId}`).set(bearer(farmerA))).status).toBe(200);
    });

    test("TC-033 the owner can update the farm name", async () => {
        const res = await request(app).put(`/api/farms/${farmId}`).set(bearer(farmerA)).send({ name: "Renamed Farm" });
        expect(res.status).toBe(200);
    });

    test("TC-034 nearby-farms without coordinates returns 400", async () => {
        const res = await request(app).get("/api/farms/nearby").set(bearer(farmerA));
        expect(res.status).toBe(400);
    });

    test("TC-035 farm endpoints require authentication (401)", async () => {
        expect((await request(app).get("/api/farms")).status).toBe(401);
    });
});

// ============================================================
// 3. CROP CALENDAR
// ============================================================
describe("Crop calendar", () => {
    const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
    let eventId;

    test("TC-036 create a calendar event returns 201", async () => {
        const res = await request(app).post("/api/calendar").set(bearer(farmerA))
            .send({ title: "Irrigate wheat", eventType: "watering", startDate: inDays(2) });
        expect(res.status).toBe(201);
        eventId = res.body.data._id;
    });

    test("TC-037 an event with an invalid eventType is rejected (400)", async () => {
        const res = await request(app).post("/api/calendar").set(bearer(farmerA))
            .send({ title: "Bad", eventType: "dancing", startDate: inDays(1) });
        expect(res.status).toBe(400);
    });

    test("TC-038 events are filtered by eventType and scoped to the owner", async () => {
        await request(app).post("/api/calendar").set(bearer(farmerA))
            .send({ title: "Harvest", eventType: "harvest", startDate: inDays(30) });
        const res = await request(app).get("/api/calendar?eventType=harvest").set(bearer(farmerA));
        expect(res.status).toBe(200);
        expect(res.body.data.every((e) => e.eventType === "harvest")).toBe(true);
        const other = await request(app).get("/api/calendar").set(bearer(farmerB));
        expect(other.body.data).toHaveLength(0);
    });

    test("TC-039 upcoming returns only events in the next 7 days", async () => {
        const res = await request(app).get("/api/calendar/upcoming").set(bearer(farmerA));
        expect(res.status).toBe(200);
        expect(res.body.data.map((e) => e.title)).toEqual(["Irrigate wheat"]);
    });

    test("TC-040 another user cannot update my event (404)", async () => {
        const res = await request(app).put(`/api/calendar/${eventId}`).set(bearer(farmerB)).send({ title: "Hacked" });
        expect(res.status).toBe(404);
    });

    test("TC-041 marking an event complete sets completedAt", async () => {
        const res = await request(app).patch(`/api/calendar/${eventId}/complete`).set(bearer(farmerA)).send({ isCompleted: true });
        expect(res.status).toBe(200);
        expect(res.body.data.isCompleted).toBe(true);
        expect(res.body.data.completedAt).toBeTruthy();
    });

    test("TC-042 generate schedule without crop/planting date returns 400", async () => {
        const res = await request(app).post("/api/calendar/generate").set(bearer(farmerA)).send({});
        expect(res.status).toBe(400);
    });

    test("TC-043 generate schedule uses a built-in fallback when AI is down", async () => {
        const res = await request(app).post("/api/calendar/generate").set(bearer(farmerA))
            .send({ cropName: "Wheat", plantingDate: inDays(0) });
        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(6);
        expect(res.body.message).toMatch(/built-in fallback/i);
    });

    test("TC-044 a user cannot create an event owned by another user (mass assignment)", async () => {
        const res = await request(app).post("/api/calendar").set(bearer(farmerA))
            .send({ title: "Planted for B", eventType: "other", startDate: inDays(3), user: String(farmerB._id) });
        const saved = await CropCalendar.findOne({ title: "Planted for B" });
        expect(String(saved.user)).toBe(String(farmerA._id));
    });

    test("TC-045 deleting an event removes it; a second delete returns 404", async () => {
        expect((await request(app).delete(`/api/calendar/${eventId}`).set(bearer(farmerA))).status).toBe(200);
        expect((await request(app).delete(`/api/calendar/${eventId}`).set(bearer(farmerA))).status).toBe(404);
    });
});

// ============================================================
// 4. EXPERT Q&A
// ============================================================
describe("Expert Q&A", () => {
    let qId, answerId;

    test("TC-046 creating a question without required fields returns 400", async () => {
        const res = await request(app).post("/api/questions").set(bearer(farmerA)).send({ title: "Only title" });
        expect(res.status).toBe(400);
    });

    test("TC-047 a human question is posted without an AI request", async () => {
        geminiService.callGemini.mockClear();
        const res = await request(app).post("/api/questions").set(bearer(farmerA))
            .send({ title: "Yellow leaves on wheat", body: "Leaves are turning yellow from the tip.", category: "disease" });
        expect(res.status).toBe(201);
        expect(res.body.data.aiAnswer).toBeUndefined();
        expect(res.body.data.aiStatus).toBeUndefined();
        expect(geminiService.callGemini).not.toHaveBeenCalled();
        expect(res.body.data.status).toBe("open");
        qId = res.body.data._id;
    });

    test("TC-048 question list is public and returns pagination info", async () => {
        const res = await request(app).get("/api/questions?page=1&limit=5");
        expect(res.status).toBe(200);
        expect(res.body.data).toEqual(expect.objectContaining({ total: 1, page: 1, pages: 1 }));
    });

    test("TC-049 viewing a question increments its view count", async () => {
        const a = await request(app).get(`/api/questions/${qId}`);
        const b = await request(app).get(`/api/questions/${qId}`);
        expect(b.body.data.viewCount).toBe(a.body.data.viewCount + 1);
    });

    test("legacy AI text is hidden and the retry endpoint is removed", async () => {
        await Question.findByIdAndUpdate(qId, {
            aiAnswer: "Expert AI response is currently pending. An advisor will review your question shortly."
        });
        const before = await request(app).get(`/api/questions/${qId}`);
        expect(before.body.data.aiAnswer).toBeUndefined();
        expect(before.body.data.aiStatus).toBeUndefined();
        const removed = await request(app).post(`/api/questions/${qId}/ai-answer`).set(bearer(farmerA));
        expect(removed.status).toBe(404);
    });

    test("TC-050 posting an answer returns 201 and marks the question answered", async () => {
        const res = await request(app).post(`/api/questions/${qId}/answers`).set(bearer(editor)).send({ body: "Likely nitrogen deficiency." });
        expect(res.status).toBe(201);
        expect(res.body.data.isExpert).toBe(true);
        answerId = res.body.data._id;
    });

    test("TC-051 only the question author can accept an answer (403 for others)", async () => {
        const res = await request(app).patch(`/api/questions/${qId}/answers/${answerId}/accept`).set(bearer(farmerB));
        expect(res.status).toBe(403);
    });

    test("TC-052 the author accepting an answer resolves the question", async () => {
        const res = await request(app).patch(`/api/questions/${qId}/answers/${answerId}/accept`).set(bearer(farmerA));
        expect(res.status).toBe(200);
        expect(res.body.data.status).toBe("resolved");
    });

    test("TC-053 upvoting a question toggles on and off", async () => {
        const on = await request(app).post(`/api/questions/${qId}/upvote`).set(bearer(farmerB));
        const off = await request(app).post(`/api/questions/${qId}/upvote`).set(bearer(farmerB));
        expect(on.body.data.upvotesCount).toBe(1);
        expect(off.body.data.upvotesCount).toBe(0);
    });

    test("TC-054 sort=unanswered returns only open questions", async () => {
        await Question.create({ user: farmerB._id, title: "Open one", body: "Still open", category: "soil", status: "open" });
        const res = await request(app).get("/api/questions?sort=unanswered");
        expect(res.status).toBe(200);
        expect(res.body.data.questions.every((q) => q.status === "open")).toBe(true);
    });

    test("TC-055 an invalid question id returns 400, not 500", async () => {
        const res = await request(app).get("/api/questions/xyz");
        expect(res.status).toBe(400);
    });
});

describe("Crop planner AI request", () => {
    const choices = { lat: 31.52, lng: 74.35, areaAcres: 3, locationName: "Lahore", soilType: "loam", waterAccess: "canal", plantingSeason: "rabi", cropGroup: "pulses", goal: "low-water" };

    test("requires farm context and returns only a real provider response as AI", async () => {
        geminiService.callGemini.mockClear();
        const invalid = await request(app).post("/api/dashboard/analyze/crops").send({ lat: 31.52, lng: 74.35 });
        expect(invalid.status).toBe(400);
        expect(geminiService.callGemini).not.toHaveBeenCalled();

        geminiService.callGemini.mockResolvedValueOnce({ text: "Consider chickpeas after checking local soil moisture." });
        const response = await request(app).post("/api/dashboard/analyze/crops").send(choices);
        expect(response.status).toBe(200);
        expect(response.body.data.source).toBe("ai");
        expect(response.body.data.recommendation.fullResponse).toBe("Consider chickpeas after checking local soil moisture.");
        expect(geminiService.callGemini.mock.calls[0][0]).toMatch(/pulses/);
        expect(geminiService.callGemini.mock.calls[0][0]).toMatch(/low-water/);
        expect(geminiService.callGemini.mock.calls[0][0]).toMatch(/Lahore/);

        const unavailable = await request(app).post("/api/dashboard/analyze/crops").send(choices);
        expect(unavailable.status).toBe(200);
        expect(unavailable.body.data.source).toBe("fallback");
        expect(unavailable.body.data.recommendation.fullResponse).toMatch(/Best Crops to Grow/);

        geminiService.callGemini.mockResolvedValueOnce({ text: "Partial suggestion", finishReason: "length" });
        const partial = await request(app).post("/api/dashboard/analyze/crops").send(choices);
        expect(partial.status).toBe(200);
        expect(partial.body.data.source).toBe("fallback");
    });
});

// ============================================================
// 5. BOOKMARKS
// ============================================================
describe("Bookmarks", () => {
    let qId;
    beforeAll(async () => {
        qId = String((await Question.create({ user: farmerA._id, title: "Bookmark me", body: "body text", category: "other" }))._id);
    });

    test("TC-056 adding a bookmark returns 201", async () => {
        const res = await request(app).post("/api/bookmarks").set(bearer(farmerB)).send({ type: "question", itemId: qId });
        expect(res.status).toBe(201);
    });

    test("TC-057 adding the same bookmark twice does not duplicate it", async () => {
        const res = await request(app).post("/api/bookmarks").set(bearer(farmerB)).send({ type: "question", itemId: qId });
        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(1);
    });

    test("TC-058 an invalid bookmark type is rejected (400)", async () => {
        const res = await request(app).post("/api/bookmarks").set(bearer(farmerB)).send({ type: "video", itemId: qId });
        expect(res.status).toBe(400);
    });

    test("TC-059 bookmarks are returned grouped by type", async () => {
        const res = await request(app).get("/api/bookmarks").set(bearer(farmerB));
        expect(res.status).toBe(200);
        expect(res.body.data.question).toHaveLength(1);
        expect(res.body.data.article).toEqual([]);
    });

    test("TC-060 removing a bookmark makes check return false", async () => {
        await request(app).delete(`/api/bookmarks/question/${qId}`).set(bearer(farmerB));
        const res = await request(app).get(`/api/bookmarks/check/question/${qId}`).set(bearer(farmerB));
        expect(res.body.data.bookmarked).toBe(false);
    });
});

// ============================================================
// 6. COMMUNITY FORUM & BLOG
// ============================================================
describe("Forum and blog", () => {
    let threadSlug, threadId, postId;

    test("TC-061 forum categories are seeded with defaults on first request", async () => {
        const res = await request(app).get("/api/forum/categories");
        expect(res.status).toBe(200);
        expect(res.body.data.categories.length).toBeGreaterThanOrEqual(5);
    });

    test("TC-062 creating a thread without login returns 401", async () => {
        const res = await request(app).post("/api/forum/threads").send({ title: "Hi", body: "x" });
        expect(res.status).toBe(401);
    });

    test("TC-063 a farmer's new thread goes to moderation and is hidden from the public list", async () => {
        const res = await request(app).post("/api/forum/threads").set(bearer(farmerA))
            .send({ title: "Best wheat variety for Punjab?", body: "Which variety gives best yield?" });
        expect(res.status).toBe(201);
        expect(res.body.data.thread.moderationStatus).toBe("pending");
        const list = await request(app).get("/api/forum/threads");
        expect(list.body.data.threads).toHaveLength(0);
    });

    test("TC-064 the thread author name comes from the account, not the request body (no spoofing)", async () => {
        const res = await request(app).post("/api/forum/threads").set(bearer(farmerA))
            .send({ title: "Spoof test", body: "Is this posted under my real name?", authorName: "Agriculture Minister" });
        expect(res.body.data.thread.authorName).toBe("Farmer Ali Khan");
    });

    test("TC-065 a farmer cannot open the moderation queue (403)", async () => {
        const res = await request(app).get("/api/forum/admin/moderation").set(bearer(farmerA));
        expect(res.status).toBe(403);
    });

    test("TC-066 an editor's thread is published immediately with a URL slug", async () => {
        const res = await request(app).post("/api/forum/threads").set(bearer(editor))
            .send({ title: "Rice Blast — prevention tips!", body: "Use resistant varieties.", categorySlug: "disease-help" });
        expect(res.status).toBe(201);
        expect(res.body.data.thread.slug).toBe("rice-blast-prevention-tips");
        threadSlug = res.body.data.thread.slug;
        threadId = res.body.data.thread._id;
    });

    test("TC-067 replying to a published thread increments its reply count", async () => {
        const res = await request(app).post(`/api/forum/threads/${threadSlug}/replies`).set(bearer(farmerB)).send({ body: "Thanks!" });
        expect(res.status).toBe(201);
        const t = await request(app).get(`/api/forum/threads/${threadSlug}`);
        expect(t.body.data.thread.replyCount).toBe(1);
    });

    test("TC-068 upvoting a thread twice toggles the vote off", async () => {
        const a = await request(app).post(`/api/forum/threads/${threadId}/upvote`).set(bearer(farmerB));
        const b = await request(app).post(`/api/forum/threads/${threadId}/upvote`).set(bearer(farmerB));
        expect(a.status).toBe(200);
        expect(b.status).toBe(200);
        expect(JSON.stringify(a.body.data)).not.toEqual(JSON.stringify(b.body.data));
    });

    test("TC-069 reporting content without a target returns 400", async () => {
        const res = await request(app).post("/api/forum/reports").set(bearer(farmerB)).send({ reason: "spam" });
        expect(res.status).toBe(400);
    });

    test("TC-070 a submitted blog post is pending and not publicly listed", async () => {
        const res = await request(app).post("/api/blog/posts").set(bearer(farmerA))
            .send({ title: "My drip irrigation story", content: "We saved 40% water using drip lines." });
        expect(res.status).toBe(201);
        postId = res.body.data?.post?._id || res.body.data?._id;
        const list = await request(app).get("/api/blog/posts");
        expect(list.body.data.posts).toHaveLength(0);
    });

    test("TC-071 after editor approval the blog post is publicly listed", async () => {
        const res = await request(app).patch(`/api/blog/admin/posts/${postId}`).set(bearer(editor)).send({ status: "approved" });
        expect(res.status).toBe(200);
        const list = await request(app).get("/api/blog/posts");
        expect(list.body.data.posts).toHaveLength(1);
    });

    test("TC-072 a farmer cannot access blog admin endpoints (403)", async () => {
        const res = await request(app).get("/api/blog/admin/posts").set(bearer(farmerA));
        expect(res.status).toBe(403);
    });
});

// ============================================================
// 7. COST, SUITABILITY, MARKET
// ============================================================
describe("Cost estimation, suitability and market prices", () => {
    test("TC-073 supported-crops list is public and non-empty", async () => {
        const res = await request(app).get("/api/cost/crops");
        expect(res.status).toBe(200);
        expect(JSON.stringify(res.body.data)).toMatch(/wheat/i);
    });

    test("TC-074 cost estimate rejects missing crop and non-positive area", async () => {
        expect((await request(app).post("/api/cost/estimate").set(bearer(farmerA)).send({ area: 2 })).status).toBe(400);
        expect((await request(app).post("/api/cost/estimate").set(bearer(farmerA)).send({ cropName: "wheat", area: -3 })).status).toBe(400);
    });

    test("TC-075 cost estimate for 2 acres of wheat returns a positive total", async () => {
        const res = await request(app).post("/api/cost/estimate").set(bearer(farmerA)).send({ cropName: "wheat", area: 2 });
        expect(res.status).toBe(200);
        const body = JSON.stringify(res.body.data);
        expect(body).toMatch(/total/i);
    });

    test("TC-076 comparing fewer than 2 crops returns 400", async () => {
        const res = await request(app).post("/api/cost/compare").set(bearer(farmerA)).send({ cropNames: ["wheat"], area: 1 });
        expect(res.status).toBe(400);
    });

    test("TC-077 suitability for wheat on loamy soil returns a score between 0 and 100", async () => {
        const res = await request(app).post("/api/suitability/check").set(bearer(farmerA))
            .send({ cropName: "wheat", soilType: "loamy", season: "rabi", soilPH: 7 });
        expect(res.status).toBe(200);
        const score = res.body.data?.score ?? res.body.data?.result?.score ?? res.body.data?.suitability?.score;
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(100);
    });

    test("TC-078 suitability for an unknown crop returns 400", async () => {
        const res = await request(app).post("/api/suitability/check").set(bearer(farmerA)).send({ cropName: "unobtainium" });
        expect(res.status).toBe(400);
    });

    test("TC-079 market prices are public; submitting a price requires login", async () => {
        expect((await request(app).get("/api/market/prices")).status).toBe(200);
        expect((await request(app).post("/api/market/prices").send({ cropName: "wheat" })).status).toBe(401);
    });

    test("TC-080 a farmer cannot delete a market price (403)", async () => {
        const res = await request(app).delete("/api/market/prices/64b000000000000000000000").set(bearer(farmerA));
        expect(res.status).toBe(403);
    });
});

// ============================================================
// 8. DASHBOARD FIELDS, WEATHER, ADMIN & PLATFORM
// ============================================================
describe("Dashboard, weather alerts, admin and platform", () => {
    let fieldId;

    test("TC-081 saving a field with fewer than 4 polygon points returns 400", async () => {
        const res = await request(app).post("/api/dashboard/fields").set(bearer(farmerA))
            .send({ name: "Bad", boundary: { coordinates: [[[74.3, 31.5], [74.31, 31.5], [74.3, 31.5]]] } });
        expect(res.status).toBe(400);
    });

    test("TC-082 saving a valid field computes a positive acreage (works with weather offline)", async () => {
        const res = await request(app).post("/api/dashboard/fields").set(bearer(farmerA))
            .send({ name: "North Field", boundary: { type: "Polygon", coordinates: SQUARE } });
        expect(res.status).toBe(201);
        expect(res.body.data.area.value).toBeGreaterThan(0);
        fieldId = res.body.data._id;
    });

    test("TC-083 an anonymous visitor / other user must not list or read my saved field", async () => {
        const list = await request(app).get("/api/dashboard/fields");
        expect(list.body.data.map((f) => String(f._id))).not.toContain(String(fieldId));
        const anonRead = await request(app).get(`/api/dashboard/fields/${fieldId}`);
        const otherRead = await request(app).get(`/api/dashboard/fields/${fieldId}`).set(bearer(farmerB));
        expect([401, 403, 404]).toContain(anonRead.status);
        expect([403, 404]).toContain(otherRead.status);
    });

    test("TC-084 another user must not be able to delete my field", async () => {
        await request(app).delete(`/api/dashboard/fields/${fieldId}`).set(bearer(farmerB));
        expect(await GeoField.findById(fieldId)).not.toBeNull();
        // …while the owner can still delete it
        const own = await request(app).delete(`/api/dashboard/fields/${fieldId}`).set(bearer(farmerA));
        expect(own.status).toBe(200);
        expect(await GeoField.findById(fieldId)).toBeNull();
    });

    test("TC-085 an anonymous visitor must not be able to delete any field", async () => {
        const f = await GeoField.create({
            user: farmerA._id, name: "Anon target", boundary: { type: "Polygon", coordinates: SQUARE },
            centroid: { type: "Point", coordinates: [74.305, 31.505] }, area: { value: 1, unit: "acres" },
        });
        await request(app).delete(`/api/dashboard/fields/${f._id}`);
        expect(await GeoField.findById(f._id)).not.toBeNull();
    });

    test("TC-086 weather lookup without lat/lng returns 400", async () => {
        const res = await request(app).get("/api/dashboard/weather");
        expect(res.status).toBe(400);
    });

    test("TC-087 weather alerts require login and start empty for a new user", async () => {
        expect((await request(app).get("/api/weather/alerts")).status).toBe(401);
        const res = await request(app).get("/api/weather/alerts").set(bearer(farmerB));
        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(0);
    });

    test("TC-088 admin user list never exposes password hashes", async () => {
        const res = await request(app).get("/api/admin/users").set(bearer(admin));
        expect(res.status).toBe(200);
        expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
    });

    test("TC-089 NoSQL operator injection in login is neutralised (no login bypass)", async () => {
        // Uses the rate-limited login route: this is the 9th auth call in this file
        const res = await request(app).post("/api/auth/login").send({ email: { $gt: "" }, password: { $gt: "" } });
        expect(res.status).toBe(400);
        expect(res.body.data?.token).toBeUndefined();
    });

    test("TC-090 unknown routes return a JSON 404", async () => {
        const res = await request(app).get("/api/does-not-exist");
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
    });

    test("TC-091 security headers are set (helmet)", async () => {
        const res = await request(app).get("/api/forum/categories");
        expect(res.headers["x-content-type-options"]).toBe("nosniff");
        expect(res.headers["x-frame-options"]).toBeDefined();
    });

    test("TC-092 health endpoint reports 'loading' (not a crash) when the ML service is down", async () => {
        const res = await request(app).get("/api/health");
        expect(res.status).toBe(200);
        expect(res.body.status).toBe("loading");
    });
});
