"use client";

import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";

import { usePathname, useRouter } from "next/navigation";

export type AdminRole = "SUPER_ADMIN" | "ADMIN";

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
};

type AdminAuthContextType = {
  admin: AdminUser | null;
  isSuperAdmin: boolean;
};

const AdminAuthContext = createContext<AdminAuthContextType>({
  admin: null,
  isSuperAdmin: false,
});

export function useAdminAuth() {
  return useContext(AdminAuthContext);
}

type AdminAuthGuardProps = {
  children: ReactNode;
};

export default function AdminAuthGuard({
  children,
}: AdminAuthGuardProps) {
  const router = useRouter();
  const pathname = usePathname();

  const isLoginPage =
    pathname === "/admin/login" || pathname === "/admin/login/";

  // The result of the last session check, and which page it was for.
  // Every admin page change re-checks the session; until the check for
  // the current page is back, "Loading..." is shown, so a page never
  // renders with a previous login's details.
  const [checked, setChecked] = useState<{
    pathname: string;
    admin: AdminUser | null;
  } | null>(null);

  useEffect(() => {
    // Login page is public
    if (isLoginPage) {
      return;
    }

    let cancelled = false;

    async function checkAuthentication() {
      try {
        const response = await fetch("/api/admin/auth/me", {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        });

        const data = response.ok ? await response.json() : null;

        if (cancelled) return;

        setChecked({ pathname, admin: data?.admin ?? null });

        if (!data?.admin) {
          router.replace("/admin/login");
        }
      } catch (error) {
        console.error(
          "Admin authentication error:",
          error
        );

        if (cancelled) return;

        setChecked({ pathname, admin: null });
        router.replace("/admin/login");
      }
    }

    checkAuthentication();

    return () => {
      cancelled = true;
    };
  }, [isLoginPage, pathname, router]);

  // Login page does not require authentication
  if (isLoginPage) {
    return <>{children}</>;
  }

  const loading = checked?.pathname !== pathname;
  const admin = loading ? null : checked.admin;

  // Wait while checking session
  if (loading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        Loading...
      </div>
    );
  }

  // Nothing should render while redirecting
  if (!admin) {
    return null;
  }

  return (
    <AdminAuthContext.Provider
      value={{
        admin,
        isSuperAdmin:
          admin.role === "SUPER_ADMIN",
      }}
    >
      {children}
    </AdminAuthContext.Provider>
  );
}