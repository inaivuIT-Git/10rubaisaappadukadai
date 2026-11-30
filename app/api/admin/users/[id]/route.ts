import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcrypt";

import { prisma } from "@/app/lib/prisma";
import { requireSuperAdmin } from "@/app/lib/admin-auth";
import { checkPassword, normaliseName } from "@/app/lib/admin-users";
import { AdminRole } from "@/app/generated/prisma/client";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

function jsonError(message: string, status: number) {
  return NextResponse.json({ message }, { status });
}

/* =====================================================
   UPDATE AN ADMIN USER
   SUPER_ADMIN only.

   Body (all optional):
   {
     name?: string,
     role?: "SUPER_ADMIN" | "ADMIN",
     isActive?: boolean,
     password?: string,         // new password
     currentPassword?: string   // required when changing your own
   }

   Lock-out protection: you cannot change your own role or
   deactivate yourself, so the person making changes always
   remains an active Super Admin.
===================================================== */

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireSuperAdmin();

    if (!auth.authorized) {
      return jsonError(auth.message, auth.status);
    }

    const { id } = await context.params;

    let body: Record<string, unknown>;

    try {
      const parsed = await request.json();

      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("not an object");
      }

      body = parsed as Record<string, unknown>;
    } catch {
      return jsonError("Invalid request body.", 400);
    }

    const user = await prisma.adminUser.findUnique({
      where: { id },
      select: {
        id: true,
        passwordHash: true,
      },
    });

    if (!user) {
      return jsonError("User was not found.", 404);
    }

    const isSelf = user.id === auth.admin.id;

    const data: {
      name?: string;
      role?: AdminRole;
      isActive?: boolean;
      passwordHash?: string;
    } = {};

    /* ----- name ----- */

    if (body.name !== undefined) {
      const name = normaliseName(body.name);

      if (!name) {
        return jsonError("Name is required (maximum 100 characters).", 400);
      }

      data.name = name;
    }

    /* ----- role ----- */

    if (body.role !== undefined) {
      if (body.role !== AdminRole.SUPER_ADMIN && body.role !== AdminRole.ADMIN) {
        return jsonError("Invalid user role.", 400);
      }

      if (isSelf && body.role !== auth.admin.role) {
        return jsonError(
          "You cannot change your own role. Ask another Super Admin.",
          403,
        );
      }

      data.role = body.role;
    }

    /* ----- active ----- */

    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") {
        return jsonError("isActive must be true or false.", 400);
      }

      if (isSelf && !body.isActive) {
        return jsonError("You cannot deactivate your own account.", 403);
      }

      data.isActive = body.isActive;
    }

    /* ----- password ----- */

    if (body.password !== undefined) {
      const problem = checkPassword(body.password);

      if (problem) {
        return jsonError(problem, 400);
      }

      if (isSelf) {
        const current = body.currentPassword;

        if (
          typeof current !== "string" ||
          !(await bcrypt.compare(current, user.passwordHash))
        ) {
          return jsonError("Your current password is incorrect.", 403);
        }
      }

      data.passwordHash = await bcrypt.hash(body.password as string, 12);
    }

    if (Object.keys(data).length === 0) {
      return jsonError("Nothing to update.", 400);
    }

    const updated = await prisma.adminUser.update({
      where: { id },
      data,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      message: data.passwordHash
        ? "Password updated."
        : "User updated.",
      user: updated,
    });
  } catch (error) {
    console.error("Update admin user error:", error);

    return jsonError("Unable to update user.", 500);
  }
}
