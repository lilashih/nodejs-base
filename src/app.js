if (!process.versions?.bun) require("module-alias/register");

const http = require("http");
const fs = require("fs");
const app = require("./http/app.js");
const appConfig = require("./config/app.js");
const authConfig = require("./config/auth.js");
const db = require("./db/index.js");
const logger = require("./logger/instance/appLogger.js");
const { frontendIndexPath } = require("./config/frontend.js");
const { hasEmbeddedFrontend } = require("./http/asset/embeddedAssets.js");

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5000;

const start = async () => {
    if (!authConfig.jwt.secret || authConfig.jwt.secret.length < 32) {
        throw new Error("JWT_SECRET 必須設定為至少 32 個字元");
    }
    if (appConfig.mode === "production" && !fs.existsSync(frontendIndexPath) && !hasEmbeddedFrontend) {
        throw new Error("找不到前端資源：未檢測到前端 dist 目錄，且執行檔未內嵌前端資源。");
    }
    await db.testConnection();

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(appConfig.port, appConfig.host, resolve));
    logger.info(`${appConfig.name} v${appConfig.version} 已啟動`, {
        host: appConfig.host,
        port: appConfig.port,
        mode: appConfig.mode,
    });
    return server;
};

const stop = async (server) => {
    if (server?.listening) {
        await new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
    }
    await db.close();
};

const createShutdownHandler = ({
    getServer,
    stopHandler = stop,
    log = logger,
    exit = process.exit,
    timeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS,
} = {}) => {
    let isShuttingDown = false;

    return async (signal) => {
        if (isShuttingDown) return;
        isShuttingDown = true;

        let forceExitTimer;
        try {
            log.info(`收到 ${signal}，關閉應用程式`);

            // 避免連線或資源遲遲未釋放導致進程卡死，超時後強制結束
            forceExitTimer = setTimeout(() => {
                try {
                    log.error(`關閉應用程式逾時（超過 ${timeoutMs}ms），強制結束程序`);
                } finally {
                    exit(1);
                }
            }, timeoutMs);
            forceExitTimer.unref?.();

            await stopHandler(getServer?.());
            clearTimeout(forceExitTimer);
            exit(0);
        } catch (error) {
            clearTimeout(forceExitTimer);
            try {
                log.error("關閉應用程式失敗", { errorMessage: error.message, stack: error.stack });
            } finally {
                exit(1);
            }
        }
    };
};

if (require.main === module) {
    let server;

    start()
        .then((startedServer) => {
            server = startedServer;
        })
        .catch((error) => {
            console.error("應用程式啟動失敗：", error);
            logger.error("應用程式啟動失敗", { errorMessage: error.message, stack: error.stack });
            db.close()
                .catch(() => {})
                .finally(() => process.exit(1));
        });

    const shutdown = createShutdownHandler({
        getServer: () => server,
    });

    process.once("SIGINT", () => shutdown("SIGINT"));
    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.on("uncaughtException", (error) => {
        logger.error("未捕捉的例外", { errorMessage: error.message, stack: error.stack });
        shutdown("uncaughtException");
    });
    process.on("unhandledRejection", (error) => {
        logger.error("未處理的 Promise rejection", { errorMessage: error?.message, stack: error?.stack });
        shutdown("unhandledRejection");
    });
}

module.exports = {
    DEFAULT_SHUTDOWN_TIMEOUT_MS,
    createShutdownHandler,
    start,
    stop,
};
