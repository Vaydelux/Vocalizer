import { describe, expect, it } from "bun:test";
import { localMediaInputArgs } from "../../electron/main/services/local-media-protocol";
describe("local FFmpeg input protocol policy", () => {
  it("applies a fresh whitelist to every input without altering filenames", () => {
    expect(localMediaInputArgs(["-nostdin","-i","C:\\Music\\a.wav","-i","-i","-vn","out.wav"])).toEqual([
      "-nostdin","-protocol_whitelist","file,pipe","-i","C:\\Music\\a.wav",
      "-protocol_whitelist","file,pipe","-i","-i","-vn","out.wav"]);
    expect(() => localMediaInputArgs(["-i"])).toThrow();
  });
});
