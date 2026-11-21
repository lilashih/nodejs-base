require("module-alias/register");

const {
    newMetadata, normalizeIp, runMetadata, getMetadata, setAuth,
    getClaims, getUserId, isAdmin, getAuthSource, toMap,
} = require("@src/helper/metadata.js");
const { metadataMiddleware, validRequestId } = require("@src/http/middleware/metadataMiddleware.js");

const createMetadata = (requestId) => newMetadata({
    requestId,
    method: "GET",
    url: "/api/test?q=1",
    path: "/api/test",
    rawClientIp: "::ffff:192.168.0.50",
    userAgent: "測試代理",
});

describe("請求中繼資料", () => {
    test("並行請求的認證資料互不影響", async () => {
        const run = (requestId, userId) => runMetadata(createMetadata(requestId), async () => {
            setAuth({ id: userId, type: "admin" }, "cookie");
            await Promise.resolve();
            return { metadata: getMetadata(), snapshot: toMap() };
        });
        const [first, second] = await Promise.all([run("first", 1), run("second", 2)]);
        expect(first.snapshot).toMatchObject({ requestId: "first", userId: 1 });
        expect(second.snapshot).toMatchObject({ requestId: "second", userId: 2 });
        expect(first.metadata.authSource).toBe("cookie");
    });

    test("認證函式讀取資料，日誌快照不包含憑證", () => runMetadata(createMetadata("trace-id"), () => {
        expect(getMetadata().path).toBe("/api/test");
        expect(getMetadata().rawClientIp).toBe("::ffff:192.168.0.50");
        expect(getMetadata().clientIp).toBe("192.168.0.50");
        expect(getClaims()).toBeNull();
        expect(isAdmin()).toBe(false);
        setAuth({ id: 7, type: "admin", secret: "hidden" }, "bearer");
        const claims = getClaims();
        claims.id = 9;
        expect(getUserId()).toBe(7);
        expect(isAdmin()).toBe(true);
        expect(getAuthSource()).toBe("bearer");
        expect(toMap()).toEqual({
            requestId: "trace-id",
            method: "GET",
            url: "/api/test?q=1",
            rawClientIp: "::ffff:192.168.0.50",
            clientIp: "192.168.0.50",
            userAgent: "測試代理",
            userId: 7,
        });
    }));

    test("沒有請求範圍時回傳空值", () => {
        expect(getMetadata()).toBeNull();
        expect(() => setAuth({ id: 1 }, "cookie")).not.toThrow();
        expect(getClaims()).toBeNull();
        expect(getUserId()).toBeNull();
        expect(getAuthSource()).toBeNull();
        expect(toMap()).toBeNull();
    });

    test("IP 正規化", () => {
        expect(normalizeIp(null)).toBe("");
        expect(normalizeIp("::1")).toBe("127.0.0.1");
        expect(normalizeIp("::ffff:192.168.1.100")).toBe("192.168.1.100");
    });

    test("只接受安全的外部 Request ID", () => {
        expect(validRequestId("trace_1:part.2")).toBe(true);
        expect(validRequestId("x".repeat(129))).toBe(false);
        expect(validRequestId("bad\nvalue")).toBe(false);
        expect(validRequestId("")).toBe(false);
    });

    test("中介軟體保留有效 ID，並擷取請求資訊", (done) => {
        const req = {
            method: "GET",
            originalUrl: "/api/test?q=1",
            path: "/api/test",
            ip: "::ffff:192.168.0.50",
            get: (name) => ({ "x-request-id": " trace-id ", "user-agent": "測試代理" })[name],
        };
        const headers = {};
        metadataMiddleware(req, { setHeader: (key, value) => { headers[key] = value; } }, () => {
            expect(headers["X-Request-Id"]).toBe("trace-id");
            expect(toMap()).toMatchObject({
                requestId: "trace-id", clientIp: "192.168.0.50", userAgent: "測試代理",
            });
            expect(getMetadata().path).toBe("/api/test");
            done();
        });
    });

    test("中介軟體為無效的外部 ID 產生 UUID", (done) => {
        const req = {
            method: "GET",
            url: "/api/test",
            ip: "::1",
            get: (name) => name === "x-request-id" ? "含有空白的識別碼" : "",
        };
        const headers = {};
        metadataMiddleware(req, { setHeader: (key, value) => { headers[key] = value; } }, () => {
            expect(headers["X-Request-Id"]).toMatch(/^[0-9a-f-]{36}$/);
            expect(getMetadata().requestId).toBe(headers["X-Request-Id"]);
            done();
        });
    });
});
