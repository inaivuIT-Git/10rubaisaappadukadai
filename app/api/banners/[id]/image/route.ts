import fs from "fs/promises";
import path from "path";

import { prisma } from "@/app/lib/prisma";
import { BANNER_CONTENT_TYPES, resolveBannerFile } from "@/app/lib/banners";
import { DonationImageType } from "@/app/generated/prisma/client";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

/**
 * Public donor banner image.
 *
 * Only BANNER images that are not hidden are served. Reference photos
 * (REFERENCE images) are private and never served from here.
 */
export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;

  let banner: { id: string; filePath: string; updatedAt: Date } | null =
    null;

  try {
    banner = await prisma.donationImage.findFirst({
      where: {
        id,
        imageType: DonationImageType.BANNER,
        isHidden: false,
      },
      select: {
        id: true,
        filePath: true,
        updatedAt: true,
      },
    });
  } catch (error) {
    console.error("Public banner image lookup error:", error);
    return new Response(null, { status: 503 });
  }

  if (!banner) {
    return new Response(null, { status: 404 });
  }

  const absolutePath = resolveBannerFile(banner.filePath);

  const contentType = absolutePath
    ? BANNER_CONTENT_TYPES[path.extname(absolutePath).toLowerCase()]
    : undefined;

  if (!absolutePath || !contentType) {
    console.error("Invalid banner image path:", banner.id);
    return new Response(null, { status: 404 });
  }

  let body: Buffer;

  try {
    body = await fs.readFile(absolutePath);
  } catch (error) {
    console.error("Unable to read banner image:", error);
    return new Response(null, { status: 404 });
  }

  const etag = `"banner-${banner.id}-${banner.updatedAt.getTime()}"`;

  const headers = {
    "Content-Type": contentType,
    // Check back each time; unchanged banners answer with a quick 304,
    // and hidden or deleted ones stop showing straight away.
    "Cache-Control": "no-cache",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
  };

  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(new Uint8Array(body), { status: 200, headers });
}
