require("module-alias/register");

const { createShutdownHandler } = require("@src/app.js");

const createMockLogger = () => ({
    info: jest.fn(),
    error: jest.fn(),
});

describe("App Shutdown 優雅關機處理", () => {
    afterEach(() => {
        jest.useRealTimers();
    });

    test("正常關閉後清除超時計時器並以 exit(0) 結束", async () => {
        jest.useFakeTimers();

        const server = { listening: true };
        const log = createMockLogger();
        const exit = jest.fn();
        const stopHandler = jest.fn().mockResolvedValue(undefined);

        const shutdown = createShutdownHandler({
            getServer: () => server,
            stopHandler,
            log,
            exit,
            timeoutMs: 5000,
        });

        await shutdown("SIGTERM");
        jest.advanceTimersByTime(5000);

        expect(stopHandler).toHaveBeenCalledTimes(1);
        expect(stopHandler).toHaveBeenCalledWith(server);
        expect(log.info).toHaveBeenCalledWith("收到 SIGTERM，關閉應用程式");
        expect(log.error).not.toHaveBeenCalled();
        expect(exit).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(0);
    });

    test("防重入檢查：關機進行中或完成後重複觸發只會執行一次", async () => {
        let resolveStop;
        const stopHandler = jest.fn(() => new Promise((resolve) => {
            resolveStop = resolve;
        }));
        const log = createMockLogger();
        const exit = jest.fn();

        const shutdown = createShutdownHandler({
            getServer: () => undefined,
            stopHandler,
            log,
            exit,
            timeoutMs: 5000,
        });

        const firstCall = shutdown("uncaughtException");
        const secondCall = shutdown("SIGINT");
        const thirdCall = shutdown("unhandledRejection");

        expect(stopHandler).toHaveBeenCalledTimes(1);
        expect(log.info).toHaveBeenCalledTimes(1);

        resolveStop();
        await Promise.all([firstCall, secondCall, thirdCall]);

        expect(exit).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(0);
    });

    test("關閉超時未完成時強制呼叫 exit(1)", async () => {
        jest.useFakeTimers();

        const stopHandler = jest.fn(() => new Promise(() => {}));
        const log = createMockLogger();
        const exit = jest.fn();

        const shutdown = createShutdownHandler({
            getServer: () => undefined,
            stopHandler,
            log,
            exit,
            timeoutMs: 5000,
        });

        shutdown("SIGTERM");
        jest.advanceTimersByTime(4999);
        expect(exit).not.toHaveBeenCalled();

        jest.advanceTimersByTime(1);

        expect(log.error).toHaveBeenCalledWith("關閉應用程式逾時（超過 5000ms），強制結束程序");
        expect(exit).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(1);
    });

    test("stopHandler 失敗時清除計時器並呼叫 exit(1)", async () => {
        jest.useFakeTimers();

        const stopError = new Error("關閉伺服器失敗");
        const stopHandler = jest.fn().mockRejectedValue(stopError);
        const log = createMockLogger();
        const exit = jest.fn();

        const shutdown = createShutdownHandler({
            getServer: () => undefined,
            stopHandler,
            log,
            exit,
            timeoutMs: 5000,
        });

        await shutdown("SIGINT");
        jest.advanceTimersByTime(5000);

        expect(log.error).toHaveBeenCalledTimes(1);
        expect(log.error).toHaveBeenCalledWith("關閉應用程式失敗", {
            errorMessage: stopError.message,
            stack: stopError.stack,
        });
        expect(exit).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(1);
    });
});
