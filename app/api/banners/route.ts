import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

import { prisma } from "@/app/lib/prisma";
import { getShopToday } from "@/app/lib/shop-date";
import { getVisibleBanners, publicBannerUrl } from "@/app/lib/banners";
import { DonationImageType } from "@/app/generated/prisma/client";

export const runtime = "nodejs";

// Today's banners change during the day; never build this at deploy time.
export const dynamic = "force-dynamic";

const ALLOWED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];

const NO_STORE = { "Cache-Control": "no-store" };

type PublicBanner = {
  id: string;
  image: string;
};

/**
 * The images committed in public/images/banner. Used until the first
 * banner is uploaded through the admin panel, and if the database is
 * unavailable.
 */
async function readFolderBanners(): Promise<PublicBanner[]> {
  try {
    const bannerDirectory = path.join(
      process.cwd(),
      "public",
      "images",
      "banner",
    );

    const files = await fs.readdir(bannerDirectory);

    return files
      .filter((file) =>
        ALLOWED_EXTENSIONS.includes(path.extname(file).toLowerCase()),
      )
      .sort((a, b) =>
        a.localeCompare(b, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      )
      .map((file) => ({
        id: file,
        image: `/images/banner/${file}`,
      }));
  } catch (error) {
    console.error("Unable to read banner folder:", error);
    return [];
  }
}

/**
 * Today's donor banners from the admin panel (Asia/Kolkata date).
 */
export async function GET() {
  try {
    const banners = await getVisibleBanners(getShopToday());

    if (banners.length > 0) {
      return NextResponse.json(
        banners.map((banner) => ({
          id: banner.id,
          image: publicBannerUrl(banner),
        })),
        { headers: NO_STORE },
      );
    }

    // Before anyone has uploaded a banner in the admin panel,
    // keep showing the committed images.
    const anyAdminBanner = await prisma.donationImage.findFirst({
      where: {
        imageType: DonationImageType.BANNER,
      },
      select: {
        id: true,
      },
    });

    if (!anyAdminBanner) {
      return NextResponse.json(await readFolderBanners(), {
        headers: NO_STORE,
      });
    }

    // Admin banners are in use, but none are set for today.
    return NextResponse.json([], { headers: NO_STORE });
  } catch (error) {
    console.error("Public banner lookup error:", error);

    return NextResponse.json(await readFolderBanners(), {
      headers: NO_STORE,
    });
  }
}
