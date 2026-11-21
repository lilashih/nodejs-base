const { randomUUID } = require("crypto");
const { newMetadata, runMetadata } = require("@src/helper/metadata.js");

const validRequestId = (value) => typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);

const metadataMiddleware = (req, res, next) => {
    const incomingRequestId = req.get("x-request-id")?.trim();
    const requestId = validRequestId(incomingRequestId) ? incomingRequestId : randomUUID();
    res.setHeader("X-Request-Id", requestId);

    const url = req.originalUrl || req.url || "";
    const metadata = newMetadata({
        requestId,
        method: req.method,
        url,
        path: req.path || url.split("?")[0],
        rawClientIp: req.ip || req.socket?.remoteAddress || "",
        userAgent: req.get("user-agent") || "",
    });
    return runMetadata(metadata, next);
};

module.exports = { metadataMiddleware, validRequestId };
