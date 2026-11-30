import fs from "fs/promises";
import path from "path";

import { prisma } from "@/app/lib/prisma";

export const runtime = "nodejs";

// Always look up the menu when asked, never at build time.
export const dynamic = "force-dynamic";

const SHOP_TIME_ZONE = "Asia/Kolkata";

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

type MenuImage = {
  body: Buffer;
  contentType: string;
  etag: string;
};

/**
 * Today's date in the shop's time zone, as UTC midnight,
 * which is how the admin API stores menuDate.
 */
function getShopToday() {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: SHOP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  return new Date(`${ymd}T00:00:00.000Z`);
}

/**
 * The latest active menu uploaded in /admin/menu, dated today
 * or earlier (so a day without an upload keeps the last menu).
 * Returns null when there is none or its file is missing.
 */
async function readUploadedMenu(): Promise<MenuImage | null> {
  const menu = await prisma.dailyMenu.findFirst({
    where: {
      isActive: true,
      menuDate: {
        lte: getShopToday(),
      },
    },
    orderBy: {
      menuDate: "desc",
    },
    select: {
      id: true,
      filePath: true,
      updatedAt: true,
    },
  });

  if (!menu) {
    return null;
  }

  const uploadRoot = path.resolve(process.cwd(), "uploads");

  const absolutePath = path.resolve(
    uploadRoot,
    menu.filePath.replace(/^uploads[\\/]/, ""),
  );

  // The stored path must stay inside /uploads.
  if (!absolutePath.startsWith(uploadRoot + path.sep)) {
    console.error("Invalid daily menu path:", menu.id);
    return null;
  }

  const contentType =
    CONTENT_TYPES[path.extname(absolutePath).toLowerCase()];

  if (!contentType) {
    return null;
  }

  try {
    return {
      body: await fs.readFile(absolutePath),
      contentType,
      etag: `"menu-${menu.id}-${menu.updatedAt.getTime()}"`,
    };
  } catch (error) {
    console.error("Unable to read daily menu image:", error);
    return null;
  }
}

/**
 * The image bundled with the site, used until a menu is uploaded
 * or if the database is unavailable.
 */
async function readFallbackMenu(): Promise<MenuImage | null> {
  const fallbackPath = path.join(
    process.cwd(),
    "public",
    "images",
    "menu",
    "today-menu.jpeg",
  );

  try {
    const [body, stats] = await Promise.all([
      fs.readFile(fallbackPath),
      fs.stat(fallbackPath),
    ]);

    return {
      body,
      contentType: "image/jpeg",
      etag: `"menu-fallback-${stats.size}-${Math.round(stats.mtimeMs)}"`,
    };
  } catch (error) {
    console.error("Unable to read fallback menu image:", error);
    return null;
  }
}

export async function GET(request: Request) {
  let image: MenuImage | null = null;

  try {
    image = await readUploadedMenu();
  } catch (error) {
    // Database unavailable: keep the site working with the bundled image.
    console.error("Public daily menu lookup error:", error);
  }

  image ??= await readFallbackMenu();

  if (!image) {
    return new Response(null, { status: 404 });
  }

  const headers = {
    "Content-Type": image.contentType,
    // Browsers and proxies must check back each time,
    // so a newly uploaded menu shows up straight away.
    "Cache-Control": "no-cache",
    ETag: image.etag,
    "X-Content-Type-Options": "nosniff",
  };

  if (request.headers.get("if-none-match") === image.etag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(new Uint8Array(image.body), {
    status: 200,
    headers,
  });
}
