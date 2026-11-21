// ============================================================
// AgriGrow — QA security suite (TC-093, TC-094)
// Kept in its own file because Jest gives each file a fresh
// module registry, so the in-memory auth rate limiter starts
// at zero here and does not interfere with api.qa.test.js.
// ============================================================
jest.mock("../../services/mlService", () => ({
    checkHealth: jest.fn(() => Promise.resolve({ status: "unavailable", model_loaded: false })),
    predictDisease: jest.fn(),
}));

const request = require("supertest");
const User = require("../../models/User");
const { buildApp, connectMemoryDB, disconnectMemoryDB } = require("./testApp");

jest.setTimeout(120000);
const app = buildApp();

beforeAll(async () => {
    await connectMemoryDB();
    await User.create({ name: "Locked Larry", email: "larry@qa.pk", password: "Corr3ctPass" });
});
afterAll(disconnectMemoryDB);

describe("Brute-force protection", () => {
    test("TC-093 the account locks (423) after 5 failed logins, even with the right password", async () => {
        for (let i = 0; i < 5; i++) {
            const r = await request(app).post("/api/auth/login").send({ email: "larry@qa.pk", password: "WrongPass1" });
            expect(r.status).toBe(401);
        }
        const res = await request(app).post("/api/auth/login").send({ email: "larry@qa.pk", password: "Corr3ctPass" });
        expect(res.status).toBe(423);
    });

    test("TC-094 the auth rate limiter returns 429 after 10 requests in 15 minutes", async () => {
        // 6 requests already used by TC-093
        const statuses = [];
        for (let i = 0; i < 5; i++) {
            const r = await request(app).post("/api/auth/login").send({ email: "nobody@qa.pk", password: "x" });
            statuses.push(r.status);
        }
        expect(statuses.slice(0, 4).every((s) => s !== 429)).toBe(true);
        expect(statuses[4]).toBe(429);
    });
});

describe("Data validation", () => {
    test("TC-095 users with a valid long-TLD email (e.g. .info / .online) can be stored", async () => {
        // Joi on /register accepts these, so the model must too — otherwise signup fails with a confusing error
        for (const email of ["ahmed@farm.info", "sara@agri.online"]) {
            await expect(User.create({ name: "Long TLD", email, password: "Passw0rdL" })).resolves.toBeTruthy();
        }
    });
});
