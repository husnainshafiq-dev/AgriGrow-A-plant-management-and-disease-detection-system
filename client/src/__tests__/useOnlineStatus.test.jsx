import { act, renderHook, fireEvent } from "@testing-library/react";
import useOnlineStatus from "../useOnlineStatus";

describe("useOnlineStatus", () => {
    let browserOnline;
    let onlineSpy;

    beforeEach(() => {
        vi.useFakeTimers();
        browserOnline = true;
        onlineSpy = vi.spyOn(navigator, "onLine", "get").mockImplementation(() => browserOnline);
        global.fetch = vi.fn().mockResolvedValue({});
    });

    afterEach(() => {
        onlineSpy.mockRestore();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("shows the browser status immediately and responds to connection events", async () => {
        browserOnline = false;
        const onReconnect = vi.fn();
        const { result } = renderHook(() => useOnlineStatus(onReconnect));
        expect(result.current).toBe(false);

        browserOnline = true;
        await act(async () => {
            fireEvent.online(window);
            await Promise.resolve();
        });
        expect(result.current).toBe(true);
        expect(onReconnect).toHaveBeenCalledTimes(1);

        browserOnline = false;
        act(() => fireEvent.offline(window));
        expect(result.current).toBe(false);
    });

    it("stops a stalled internet check after 1.5 seconds", async () => {
        global.fetch.mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }));
        const { result } = renderHook(() => useOnlineStatus());
        expect(result.current).toBe(true);

        await act(async () => vi.advanceTimersByTimeAsync(1500));
        expect(result.current).toBe(false);
    });

    it("detects recovered internet without requiring a browser online event", async () => {
        global.fetch.mockRejectedValueOnce(new Error("No connection"));
        const { result } = renderHook(() => useOnlineStatus());
        await act(async () => Promise.resolve());
        expect(result.current).toBe(false);

        await act(async () => vi.advanceTimersByTimeAsync(2000));
        expect(result.current).toBe(true);
        expect(global.fetch).toHaveBeenCalledTimes(2);
    });
});
