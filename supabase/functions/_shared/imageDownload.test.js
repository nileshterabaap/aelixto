import { describe, expect, test } from "bun:test";
import { allowedImageType, readCapped } from "./imageDownload.ts";

describe("pictures kept in storage", () => {
  test("only real picture types are accepted", () => {
    expect(allowedImageType("image/png")).toEqual({ contentType: "image/png", ext: "png" });
    expect(allowedImageType("image/jpeg; charset=binary")).toEqual({ contentType: "image/jpeg", ext: "jpg" });
    expect(allowedImageType("image/heic")).toEqual({ contentType: "image/jpeg", ext: "jpg" });
    expect(allowedImageType("text/html")).toBe(null);
    expect(allowedImageType("image/svg+xml")).toBe(null);
    expect(allowedImageType("application/octet-stream")).toBe(null);
  });

  test("a file over the size limit is refused, one under it is kept whole", async () => {
    expect(await readCapped(new Response(new Uint8Array(2000)), 1000)).toBe(null);
    expect(await readCapped(new Response(new Uint8Array(10), { headers: { "content-length": "5000" } }), 1000)).toBe(null);
    const kept = await readCapped(new Response(new Uint8Array(800)), 1000);
    expect(kept.byteLength).toBe(800);
  });
});
