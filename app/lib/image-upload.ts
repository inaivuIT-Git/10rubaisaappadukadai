/**
 * Upload checks shared by the admin image uploads
 * (daily menu, donation images, expense receipts).
 *
 * The browser-supplied file type (file.type) is only a label. These helpers
 * look at the file's first bytes, so a file that is not really a JPEG, PNG
 * or WebP image is refused even if it claims to be one.
 */

export type UploadImageType = "image/jpeg" | "image/png" | "image/webp";

const EXTENSIONS: Record<UploadImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((value, index) => bytes[offset + index] === value);
}

/** The real image type from the file's contents, or null. */
export function detectImageType(bytes: Uint8Array): UploadImageType | null {
  // JPEG: FF D8 FF
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return "image/webp";
  }

  return null;
}

/**
 * Read an uploaded file and confirm it is a JPEG, PNG or WebP image.
 * Returns the bytes plus the file extension to store it under, or null
 * if the contents are not one of those images.
 */
export async function readUploadedImage(file: File) {
  const buffer = Buffer.from(await file.arrayBuffer());

  const type = detectImageType(buffer);

  if (!type) {
    return null;
  }

  return {
    buffer,
    type,
    extension: EXTENSIONS[type],
  };
}
