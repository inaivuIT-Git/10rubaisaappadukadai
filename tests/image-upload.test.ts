/**
 * Upload content checks. Run with: npm test
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { detectImageType, readUploadedImage } from "../app/lib/image-upload";

const IMAGES = path.resolve(import.meta.dirname, "..", "public", "images");

describe("detectImageType", () => {
  it("recognises the site's real JPEG and PNG files", async () => {
    const jpeg = await fs.readFile(path.join(IMAGES, "hero", "header.jpg"));
    const png = await fs.readFile(
      path.join(IMAGES, "branding", "favicon-32.png"),
    );

    assert.equal(detectImageType(jpeg), "image/jpeg");
    assert.equal(detectImageType(png), "image/png");
  });

  it("recognises a WebP header", () => {
    const webp = Buffer.concat([
      Buffer.from("RIFF"),
      Buffer.from([0x24, 0, 0, 0]),
      Buffer.from("WEBPVP8 "),
    ]);

    assert.equal(detectImageType(webp), "image/webp");
  });

  it("rejects things that are not JPEG, PNG or WebP", () => {
    const samples: [string, Uint8Array][] = [
      ["empty", new Uint8Array()],
      ["text", Buffer.from("hello")],
      ["html", Buffer.from("<html><script>alert(1)</script>")],
      ["gif", Buffer.from("GIF89a....")],
      ["pdf", Buffer.from("%PDF-1.7")],
      ["svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')],
      ["RIFF but not WebP (WAV)", Buffer.from("RIFF\x24\0\0\0WAVEfmt ")],
      ["truncated JPEG", Buffer.from([0xff, 0xd8])],
    ];

    for (const [name, bytes] of samples) {
      assert.equal(detectImageType(bytes), null, name);
    }
  });
});

describe("readUploadedImage", () => {
  it("uses the real type for the extension, whatever the label says", async () => {
    const png = await fs.readFile(
      path.join(IMAGES, "branding", "favicon-32.png"),
    );

    const result = await readUploadedImage(
      new File([new Uint8Array(png)], "photo.jpg", { type: "image/jpeg" }),
    );

    assert.equal(result?.type, "image/png");
    assert.equal(result?.extension, "png");
  });

  it("returns null for a fake image", async () => {
    const result = await readUploadedImage(
      new File(["not an image"], "menu.jpg", { type: "image/jpeg" }),
    );

    assert.equal(result, null);
  });
});
