import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";

import { prisma } from "@/app/lib/prisma";
import { getAuthenticatedAdmin } from "@/app/lib/admin-auth";
import { resolveBannerFile } from "@/app/lib/banners";
import { DonationImageType } from "@/app/generated/prisma/client";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

function jsonError(message: string, status: number) {
  return NextResponse.json({ message }, { status });
}

async function findBanner(id: string) {
  return prisma.donationImage.findFirst({
    where: {
      id,
      imageType: DonationImageType.BANNER,
    },
    select: {
      id: true,
      filePath: true,
    },
  });
}

/* =====================================================
   SHOW / HIDE A BANNER
   PATCH { isHidden: boolean }
===================================================== */

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const admin = await getAuthenticatedAdmin();

    if (!admin) {
      return jsonError("Unauthorized.", 401);
    }

    const { id } = await context.params;

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return jsonError("Invalid request body.", 400);
    }

    const isHidden = (body as { isHidden?: unknown } | null)?.isHidden;

    if (typeof isHidden !== "boolean") {
      return jsonError("isHidden must be true or false.", 400);
    }

    if (!(await findBanner(id))) {
      return jsonError("Banner was not found.", 404);
    }

    const banner = await prisma.donationImage.update({
      where: { id },
      data: { isHidden },
      select: {
        id: true,
        isHidden: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({
      message: isHidden
        ? "Banner hidden from the website."
        : "Banner shown on the website.",
      banner,
    });
  } catch (error) {
    console.error("Admin banner update error:", error);

    return jsonError("Unable to update banner.", 500);
  }
}

/* =====================================================
   DELETE A BANNER
   Removes the banner image from its donation.
   The donation itself is kept.
===================================================== */

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const admin = await getAuthenticatedAdmin();

    if (!admin) {
      return jsonError("Unauthorized.", 401);
    }

    const { id } = await context.params;

    const banner = await findBanner(id);

    if (!banner) {
      return jsonError("Banner was not found.", 404);
    }

    await prisma.donationImage.delete({
      where: { id },
    });

    // Remove the file only after the database record is gone.
    const absolutePath = resolveBannerFile(banner.filePath);

    if (absolutePath) {
      try {
        await fs.unlink(absolutePath);
      } catch (error) {
        console.warn("Unable to delete banner file:", error);
      }
    }

    return NextResponse.json({ message: "Banner deleted." });
  } catch (error) {
    console.error("Admin banner delete error:", error);

    return jsonError("Unable to delete banner.", 500);
  }
}
