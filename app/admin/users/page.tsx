"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import AdminSidebar from "../../components/admin/AdminSidebar";
import { useAdminAuth } from "../../components/admin/AdminAuthGuard";

import "../../styles/AdminLayout.css";
import "../../styles/AdminDailyMenu.css";
import "../../styles/AdminUsers.css";

type Role = "SUPER_ADMIN" | "ADMIN";

type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
};

const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
};

const MIN_PASSWORD_LENGTH = 8;

/** A random password that is easy to read out (no 0/O, 1/l/I). */
function generatePassword() {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const values = new Uint32Array(14);
  crypto.getRandomValues(values);

  return Array.from(values, (value) => alphabet[value % alphabet.length])
    .join("")
    .replace(/(.{4})(?=.)/g, "$1-");
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export default function AdminUsersPage() {
  const router = useRouter();
  const { admin, isSuperAdmin } = useAdminAuth();

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [busyId, setBusyId] = useState<string | null>(null);

  // New user form
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<Role>("ADMIN");
  const [newPassword, setNewPassword] = useState("");
  const [creating, setCreating] = useState(false);

  // Row being managed (name / password panel)
  const [openId, setOpenId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");

  /* =====================================================
     REQUESTS
  ===================================================== */

  const request = useCallback(
    async (url: string, init?: RequestInit) => {
      const response = await fetch(url, {
        credentials: "include",
        cache: "no-store",
        ...init,
        headers: init?.body
          ? { "Content-Type": "application/json" }
          : undefined,
      });

      if (response.status === 401) {
        router.replace("/admin/login");
        throw new Error("Your login has expired. Please log in again.");
      }

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || "Something went wrong.");
      }

      return data;
    },
    [router],
  );

  const loadUsers = useCallback(async () => {
    const data = await request("/api/admin/users/");
    setUsers(data.users ?? []);
  }, [request]);

  useEffect(() => {
    if (!isSuperAdmin) return;

    let cancelled = false;

    request("/api/admin/users/")
      .then((data) => {
        if (!cancelled) setUsers(data.users ?? []);
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load users.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, request]);

  function clearNotices() {
    setMessage("");
    setError("");
  }

  async function updateUser(
    user: AdminUserRow,
    changes: Record<string, unknown>,
  ) {
    clearNotices();
    setBusyId(user.id);

    try {
      const data = await request(`/api/admin/users/${user.id}/`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });

      setMessage(
        changes.password
          ? `Password updated for ${user.name}.`
          : (data.message ?? "User updated."),
      );

      await loadUsers();
      return true;
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Unable to update user.",
      );
      return false;
    } finally {
      setBusyId(null);
    }
  }

  /* =====================================================
     ACTIONS
  ===================================================== */

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearNotices();

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(
        `Password must contain at least ${MIN_PASSWORD_LENGTH} characters.`,
      );
      return;
    }

    setCreating(true);

    try {
      await request("/api/admin/users/", {
        method: "POST",
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          role: newRole,
          password: newPassword,
        }),
      });

      setMessage(
        `${newName.trim()} can now log in with ${newEmail
          .trim()
          .toLowerCase()} and the password you set. Share it with them privately.`,
      );

      setNewName("");
      setNewEmail("");
      setNewRole("ADMIN");
      setNewPassword("");

      await loadUsers();
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Unable to create user.",
      );
    } finally {
      setCreating(false);
    }
  }

  function toggleActive(user: AdminUserRow) {
    if (
      user.isActive &&
      !window.confirm(
        `Deactivate ${user.name}? They will be signed out and cannot ` +
          "log in until reactivated. Their records are kept.",
      )
    ) {
      return;
    }

    void updateUser(user, { isActive: !user.isActive });
  }

  function changeRole(user: AdminUserRow, role: Role) {
    if (role === user.role) return;

    void updateUser(user, { role });
  }

  function openManage(user: AdminUserRow) {
    clearNotices();

    if (openId === user.id) {
      setOpenId(null);
      return;
    }

    setOpenId(user.id);
    setEditName(user.name);
    setEditPassword("");
    setCurrentPassword("");
  }

  async function saveManage(
    event: FormEvent<HTMLFormElement>,
    user: AdminUserRow,
    isSelf: boolean,
  ) {
    event.preventDefault();

    const changes: Record<string, unknown> = {};

    if (editName.trim() !== user.name) {
      changes.name = editName;
    }

    if (editPassword) {
      if (editPassword.length < MIN_PASSWORD_LENGTH) {
        clearNotices();
        setError(
          `Password must contain at least ${MIN_PASSWORD_LENGTH} characters.`,
        );
        return;
      }

      changes.password = editPassword;

      if (isSelf) {
        changes.currentPassword = currentPassword;
      }
    }

    if (Object.keys(changes).length === 0) {
      setOpenId(null);
      return;
    }

    if (await updateUser(user, changes)) {
      setOpenId(null);
    }
  }

  /* =====================================================
     UI
  ===================================================== */

  if (!isSuperAdmin) {
    return (
      <div className="admin-layout">
        <AdminSidebar />

        <main className="admin-main">
          <div className="admin-main-container">
            <div className="daily-menu-page">
              <div className="daily-menu-empty">
                User Management is only available to Super Admins.
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const activeCount = users.filter((user) => user.isActive).length;

  return (
    <div className="admin-layout">
      <AdminSidebar />

      <main className="admin-main">
        <div className="admin-main-container">
          <div className="daily-menu-page">
            {/* HEADER */}

            <div className="daily-menu-header">
              <div>
                <span className="daily-menu-eyebrow">MANAGEMENT</span>

                <h1>User Management</h1>

                <p>
                  Add people who can log in to this admin panel, change what
                  they can do, reset passwords, and switch off access for
                  anyone who should no longer have it.
                </p>
              </div>
            </div>

            {/* NEW USER */}

            <div className="daily-menu-card">
              <div className="daily-menu-card-header">
                <div>
                  <h2>Add a user</h2>

                  <p>
                    Admins manage donations, expenses, the menu and banners.
                    Super Admins can also manage users.
                  </p>
                </div>
              </div>

              <form className="users-form" onSubmit={handleCreate}>
                <div className="daily-menu-field">
                  <label htmlFor="new-user-name">Name</label>
                  <input
                    id="new-user-name"
                    value={newName}
                    onChange={(event) => setNewName(event.target.value)}
                    maxLength={100}
                    autoComplete="off"
                    required
                  />
                </div>

                <div className="daily-menu-field">
                  <label htmlFor="new-user-email">Email</label>
                  <input
                    id="new-user-email"
                    type="email"
                    value={newEmail}
                    onChange={(event) => setNewEmail(event.target.value)}
                    autoComplete="off"
                    required
                  />
                </div>

                <div className="daily-menu-field">
                  <label htmlFor="new-user-role">Role</label>
                  <select
                    id="new-user-role"
                    value={newRole}
                    onChange={(event) =>
                      setNewRole(event.target.value as Role)
                    }
                  >
                    <option value="ADMIN">Admin</option>
                    <option value="SUPER_ADMIN">Super Admin</option>
                  </select>
                </div>

                <div className="daily-menu-field">
                  <label htmlFor="new-user-password">Password</label>

                  <div className="users-password-row">
                    <input
                      id="new-user-password"
                      type="text"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      minLength={MIN_PASSWORD_LENGTH}
                      maxLength={72}
                      autoComplete="new-password"
                      spellCheck={false}
                      required
                    />

                    <button
                      type="button"
                      className="users-secondary-button"
                      onClick={() => setNewPassword(generatePassword())}
                    >
                      Generate
                    </button>
                  </div>

                  <span className="daily-menu-help">
                    At least {MIN_PASSWORD_LENGTH} characters. Share it with
                    the person privately; they cannot see it again here.
                  </span>
                </div>

                <div className="daily-menu-actions">
                  <button
                    type="submit"
                    className="daily-menu-save-button"
                    disabled={creating}
                  >
                    {creating ? "Adding..." : "Add user"}
                  </button>
                </div>
              </form>
            </div>

            {/* NOTICES */}

            {error && <div className="daily-menu-error">{error}</div>}

            {message && <div className="daily-menu-success">{message}</div>}

            {/* USERS */}

            <div className="daily-menu-history">
              <div className="daily-menu-history-header">
                <div>
                  <h2>Users</h2>
                  <p>
                    {users.length} in total, {activeCount} active.
                  </p>
                </div>
              </div>

              {loading ? (
                <div className="daily-menu-empty">Loading users...</div>
              ) : (
                <ul className="users-list">
                  {users.map((user) => {
                    const isSelf = user.id === admin?.id;
                    const busy = busyId !== null;
                    const isOpen = openId === user.id;

                    return (
                      <li
                        key={user.id}
                        className={
                          user.isActive ? "users-row" : "users-row inactive"
                        }
                      >
                        <div className="users-summary">
                          <div className="users-identity">
                            <strong>
                              {user.name}
                              {isSelf && (
                                <span className="users-you">You</span>
                              )}
                            </strong>
                            <span>{user.email}</span>
                            <small>Added {formatDate(user.createdAt)}</small>
                          </div>

                          <div className="users-controls">
                            <label
                              className="users-visually-hidden"
                              htmlFor={`role-${user.id}`}
                            >
                              Role for {user.name}
                            </label>
                            <select
                              id={`role-${user.id}`}
                              value={user.role}
                              disabled={busy || isSelf}
                              title={
                                isSelf
                                  ? "You cannot change your own role."
                                  : undefined
                              }
                              onChange={(event) =>
                                changeRole(user, event.target.value as Role)
                              }
                            >
                              <option value="ADMIN">{ROLE_LABELS.ADMIN}</option>
                              <option value="SUPER_ADMIN">
                                {ROLE_LABELS.SUPER_ADMIN}
                              </option>
                            </select>

                            <span
                              className={
                                user.isActive
                                  ? "daily-menu-status active"
                                  : "daily-menu-status inactive"
                              }
                            >
                              {user.isActive ? "Active" : "Deactivated"}
                            </span>

                            <button
                              type="button"
                              className="users-secondary-button"
                              onClick={() => openManage(user)}
                              disabled={busy}
                              aria-expanded={isOpen}
                            >
                              {isSelf ? "My account" : "Edit"}
                            </button>

                            {!isSelf && (
                              <button
                                type="button"
                                className={
                                  user.isActive
                                    ? "users-secondary-button danger"
                                    : "users-secondary-button"
                                }
                                onClick={() => toggleActive(user)}
                                disabled={busy}
                              >
                                {user.isActive ? "Deactivate" : "Reactivate"}
                              </button>
                            )}
                          </div>
                        </div>

                        {isOpen && (
                          <form
                            className="users-manage"
                            onSubmit={(event) =>
                              saveManage(event, user, isSelf)
                            }
                          >
                            <div className="daily-menu-field">
                              <label htmlFor={`name-${user.id}`}>Name</label>
                              <input
                                id={`name-${user.id}`}
                                value={editName}
                                onChange={(event) =>
                                  setEditName(event.target.value)
                                }
                                maxLength={100}
                                required
                              />
                            </div>

                            {isSelf && (
                              <div className="daily-menu-field">
                                <label htmlFor={`current-${user.id}`}>
                                  Current password
                                </label>
                                <input
                                  id={`current-${user.id}`}
                                  type="password"
                                  value={currentPassword}
                                  onChange={(event) =>
                                    setCurrentPassword(event.target.value)
                                  }
                                  autoComplete="current-password"
                                />
                                <span className="daily-menu-help">
                                  Needed only to change your password.
                                </span>
                              </div>
                            )}

                            <div className="daily-menu-field">
                              <label htmlFor={`password-${user.id}`}>
                                New password
                              </label>
                              <div className="users-password-row">
                                <input
                                  id={`password-${user.id}`}
                                  type={isSelf ? "password" : "text"}
                                  value={editPassword}
                                  onChange={(event) =>
                                    setEditPassword(event.target.value)
                                  }
                                  minLength={MIN_PASSWORD_LENGTH}
                                  maxLength={72}
                                  autoComplete="new-password"
                                  spellCheck={false}
                                  placeholder="Leave empty to keep the current one"
                                />
                                {!isSelf && (
                                  <button
                                    type="button"
                                    className="users-secondary-button"
                                    onClick={() =>
                                      setEditPassword(generatePassword())
                                    }
                                  >
                                    Generate
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="users-manage-actions">
                              <button
                                type="button"
                                className="users-secondary-button"
                                onClick={() => setOpenId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="daily-menu-save-button"
                                disabled={busy}
                              >
                                {busyId === user.id ? "Saving..." : "Save"}
                              </button>
                            </div>
                          </form>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
