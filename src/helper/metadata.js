const { AsyncLocalStorage } = require("async_hooks");

const metadataStorage = new AsyncLocalStorage();

const normalizeIp = (value = "") => {
    const ip = String(value ?? "").trim().replace(/^::ffff:/, "");
    return ip === "::1" ? "127.0.0.1" : ip;
};

const newMetadata = ({ requestId, method, url, path, rawClientIp = "", userAgent = "" }) => ({
    requestId,
    method,
    url,
    path,
    rawClientIp,
    clientIp: normalizeIp(rawClientIp),
    userAgent,
    claims: null,
    authSource: null,
});

const runMetadata = (metadata, callback) => metadataStorage.run(metadata, callback);
const getMetadata = () => metadataStorage.getStore() ?? null;

const setAuth = (claims, authSource) => {
    const metadata = getMetadata();
    if (!metadata) return;
    metadata.claims = { ...claims };
    metadata.authSource = authSource;
};

const getClaims = () => {
    const claims = getMetadata()?.claims;
    return claims ? { ...claims } : null;
};

const getUserId = () => getMetadata()?.claims?.id ?? null;
const getAuthSource = () => getMetadata()?.authSource ?? null;

const toMap = () => {
    const metadata = getMetadata();
    if (!metadata) return null;

    const data = {
        requestId: metadata.requestId,
        method: metadata.method,
        url: metadata.url,
        rawClientIp: metadata.rawClientIp,
        clientIp: metadata.clientIp,
    };
    if (metadata.userAgent) data.userAgent = metadata.userAgent;
    if (getUserId() != null) data.userId = getUserId();
    return data;
};

module.exports = {
    newMetadata,
    normalizeIp,
    runMetadata,
    getMetadata,
    setAuth,
    getClaims,
    getUserId,
    getAuthSource,
    toMap,
};
