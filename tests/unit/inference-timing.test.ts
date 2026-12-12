import { describe, expect, test } from "bun:test";
import { observeWindow, estimateWindows, formatRunDuration } from "../../src/lib/studio/inference-timing";
describe("measured inference window timing", () => {
  test("excludes load time and requires two intervals", () => {
    const first = observeWindow(undefined, "RoFormer window 1/68", 168000)!;
    const second = observeWindow(first, "RoFormer window 2/68", 292000)!;
    expect(estimateWindows(second, 292000).remainingSeconds).toBeNull();
    const third = observeWindow(second, "RoFormer window 3/68", 416000)!;
    expect(estimateWindows(third, 416000).remainingSeconds).toBeCloseTo(65 * 124);
    expect(estimateWindows(third, 426000).remainingSeconds).toBeCloseTo(65 * 124 - 10);
    expect(estimateWindows(third, 800000)).toEqual({ remainingSeconds: null, stale: true });
  });
  test("ignores repeated reports and resets stage changes", () => {
    const first = observeWindow(undefined, "CUDA RoFormer window 1/10", 1000)!;
    expect(observeWindow(first, "CUDA RoFormer window 1/10", 2000)).toBe(first);
    expect(observeWindow(first, "Encoding and verifying RoFormer stems", 3000)).toBeUndefined();
    expect(observeWindow(first, "MDX window 3/2", 3000)).toBeUndefined();
    expect(observeWindow(first, "MDX window 1/5", 3000)?.intervals).toBe(0);
    expect(estimateWindows(observeWindow(first, "CUDA RoFormer window 10/10", 5000), 5000).remainingSeconds).toBeNull();
  });
  test("formats long elapsed duration", () => {
    expect(formatRunDuration(8160)).toBe("2h 16m");
    expect(formatRunDuration(151)).toBe("2m 31s");
  });
});
