import path from "path";

import { prisma } from "@/app/lib/prisma";
import { DonationImageType } from "@/app/generated/prisma/client";

/**
 * Donor banners are the BANNER images of donations.
 * A banner appears on the website on its donation's food-offered date,
 * in sortOrder, unless it is hidden.
 */

export const BANNER_CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

/**
 * Resolve a stored donation image path (relative to /uploads)
 * to an absolute path, or null if it would leave /uploads.
 */
export function resolveBannerFile(filePath: string) {
  const uploadRoot = path.resolve(process.cwd(), "uploads");

  const absolutePath = path.resolve(uploadRoot, filePath);

  if (!absolutePath.startsWith(uploadRoot + path.sep)) {
    return null;
  }

  return absolutePath;
}

/** Banners shown on the website for a date, in display order. */
export async function getVisibleBanners(date: Date) {
  return prisma.donationImage.findMany({
    where: {
      imageType: DonationImageType.BANNER,
      isHidden: false,
      donation: {
        foodOfferedDate: date,
      },
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      updatedAt: true,
    },
  });
}

/**
 * Public URL for a banner image. The version changes whenever the
 * banner is replaced, so browsers fetch the new file straight away.
 * (Trailing slash matches trailingSlash: true in next.config.ts.)
 */
export function publicBannerUrl(banner: { id: string; updatedAt: Date }) {
  return `/api/banners/${banner.id}/image/?v=${banner.updatedAt.getTime()}`;
}
