import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/app/lib/prisma";
import { getAuthenticatedAdmin } from "@/app/lib/admin-auth";
import { getShopTodayValue, parseDateValue } from "@/app/lib/shop-date";
import { DonationImageType } from "@/app/generated/prisma/client";

export const runtime = "nodejs";

function jsonError(message: string, status: number) {
  return NextResponse.json({ message }, { status });
}

/* =====================================================
   GET BANNERS FOR A DATE
   /api/admin/banners?date=YYYY-MM-DD (default: today)

   Returns every donation on that food-offered date with
   its banner (or null), banners first in display order.
===================================================== */

export async function GET(request: NextRequest) {
  try {
    const admin = await getAuthenticatedAdmin();

    if (!admin) {
      return jsonError("Unauthorized.", 401);
    }

    const dateValue =
      request.nextUrl.searchParams.get("date")?.trim() ||
      getShopTodayValue();

    const date = parseDateValue(dateValue);

    if (!date) {
      return jsonError("Invalid date.", 400);
    }

    const donations = await prisma.donation.findMany({
      where: {
        foodOfferedDate: date,
      },
      orderBy: {
        createdAt: "asc",
      },
      select: {
        id: true,
        donor: {
          select: {
            name: true,
          },
        },
        occasion: {
          select: {
            occasionType: true,
            personName: true,
          },
        },
        images: {
          where: {
            imageType: DonationImageType.BANNER,
          },
          orderBy: {
            createdAt: "desc",
          },
          take: 1,
          select: {
            id: true,
            fileName: true,
            sortOrder: true,
            isHidden: true,
            updatedAt: true,
          },
        },
      },
    });

    const items = donations.map((donation) => ({
      donationId: donation.id,
      donorName: donation.donor.name,
      personName: donation.occasion.personName,
      occasionType: donation.occasion.occasionType,
      banner: donation.images[0] ?? null,
    }));

    // Banners in display order, then donations still missing one.
    items.sort((a, b) => {
      if (a.banner && b.banner) {
        return a.banner.sortOrder - b.banner.sortOrder;
      }

      if (a.banner) return -1;
      if (b.banner) return 1;
      return 0;
    });

    return NextResponse.json({
      date: dateValue,
      today: getShopTodayValue(),
      items,
    });
  } catch (error) {
    console.error("Admin banners loading error:", error);

    return jsonError("Unable to load banners.", 500);
  }
}

/* =====================================================
   REORDER BANNERS FOR A DATE
   PUT { date: "YYYY-MM-DD", bannerIds: [first, second, ...] }

   bannerIds must be exactly the banners on that date.
===================================================== */

export async function PUT(request: NextRequest) {
  try {
    const admin = await getAuthenticatedAdmin();

    if (!admin) {
      return jsonError("Unauthorized.", 401);
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid request body.", 400);
    }

    const { date: dateValue, bannerIds } = (body ?? {}) as {
      date?: unknown;
      bannerIds?: unknown;
    };

    const date =
      typeof dateValue === "string" ? parseDateValue(dateValue) : null;

    if (!date) {
      return jsonError("Invalid date.", 400);
    }

    if (
      !Array.isArray(bannerIds) ||
      bannerIds.some((id) => typeof id !== "string") ||
      new Set(bannerIds).size !== bannerIds.length
    ) {
      return jsonError("bannerIds must be a list of banner IDs.", 400);
    }

    const existing = await prisma.donationImage.findMany({
      where: {
        imageType: DonationImageType.BANNER,
        donation: {
          foodOfferedDate: date,
        },
      },
      select: {
        id: true,
      },
    });

    const existingIds = new Set(existing.map((image) => image.id));

    if (
      existingIds.size !== bannerIds.length ||
      !bannerIds.every((id: string) => existingIds.has(id))
    ) {
      return jsonError(
        "The banner list has changed. Reload the page and try again.",
        409,
      );
    }

    await prisma.$transaction(
      (bannerIds as string[]).map((id, index) =>
        prisma.donationImage.update({
          where: { id },
          data: { sortOrder: index + 1 },
          select: { id: true },
        }),
      ),
    );

    return NextResponse.json({ message: "Banner order saved." });
  } catch (error) {
    console.error("Admin banners reorder error:", error);

    return jsonError("Unable to save banner order.", 500);
  }
}
