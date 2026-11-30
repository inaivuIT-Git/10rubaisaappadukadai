"use client";

import { ChangeEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import AdminSidebar from "../../components/admin/AdminSidebar";

import "../../styles/AdminLayout.css";
import "../../styles/AdminDailyMenu.css";
import "../../styles/AdminBanners.css";

type OccasionType =
  | "BIRTHDAY"
  | "WEDDING_ANNIVERSARY"
  | "MEMORIAL"
  | "OTHER";

type BannerImage = {
  id: string;
  fileName: string;
  sortOrder: number;
  isHidden: boolean;
  updatedAt: string;
};

type BannerItem = {
  donationId: string;
  donorName: string;
  personName: string;
  occasionType: OccasionType;
  banner: BannerImage | null;
};

type BannersResponse = {
  date: string;
  today: string;
  items: BannerItem[];
  message?: string;
};

const OCCASION_LABELS: Record<OccasionType, string> = {
  BIRTHDAY: "Birthday",
  WEDDING_ANNIVERSARY: "Wedding anniversary",
  MEMORIAL: "Memorial",
  OTHER: "Other",
};

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024;

/**
 * The login lasts 2 hours. If it has run out while the page was open,
 * go to the login page instead of showing "Unauthorized."
 */
type Router = ReturnType<typeof useRouter>;

function redirectIfLoggedOut(response: Response, router: Router) {
  if (response.status === 401) {
    router.replace("/admin/login");
    throw new Error("Your login has expired. Please log in again.");
  }
}

async function fetchBanners(
  date: string,
  router: Router,
): Promise<BannersResponse> {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";

  const response = await fetch(`/api/admin/banners/${query}`, {
    credentials: "include",
    cache: "no-store",
  });

  redirectIfLoggedOut(response, router);

  const data = (await response.json()) as BannersResponse;

  if (!response.ok) {
    throw new Error(data.message || "Unable to load banners.");
  }

  return data;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

export default function AdminBannersPage() {
  const router = useRouter();

  // "" until the server tells us today's date (shop time zone).
  const [date, setDate] = useState("");
  const [today, setToday] = useState("");

  const [items, setItems] = useState<BannerItem[]>([]);
  const [loading, setLoading] = useState(true);

  // donationId or bannerId of the row being saved, if any.
  const [busyId, setBusyId] = useState<string | null>(null);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const applyResponse = useCallback((data: BannersResponse) => {
    setDate(data.date);
    setToday(data.today);
    setItems(data.items);
  }, []);

  const reload = useCallback(
    async (dateValue: string) => {
      setLoading(true);

      try {
        applyResponse(await fetchBanners(dateValue, router));
      } catch (loadError) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load banners.",
        );
      } finally {
        setLoading(false);
      }
    },
    [applyResponse, router],
  );

  /* =====================================================
     INITIAL LOAD (today)
  ===================================================== */

  useEffect(() => {
    let cancelled = false;

    fetchBanners("", router)
      .then((data) => {
        if (!cancelled) applyResponse(data);
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load banners.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [applyResponse, router]);

  function clearNotices() {
    setMessage("");
    setError("");
  }

  function changeDate(value: string) {
    clearNotices();

    if (value) {
      setDate(value);
      void reload(value);
    }
  }

  /* =====================================================
     ACTIONS
  ===================================================== */

  async function runAction(
    id: string,
    action: () => Promise<string>,
  ) {
    clearNotices();
    setBusyId(id);

    try {
      setMessage(await action());
      await reload(date);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "Something went wrong.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function readJson(response: Response, fallback: string) {
    redirectIfLoggedOut(response, router);

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.message || fallback);
    }

    return data as { message?: string };
  }

  function handleUpload(
    item: BannerItem,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    clearNotices();

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Only JPG, PNG and WebP images are allowed.");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setError("Banner image must be 5 MB or smaller.");
      return;
    }

    void runAction(item.donationId, async () => {
      const formData = new FormData();
      formData.append("imageType", "BANNER");
      formData.append("file", file);

      const response = await fetch(
        `/api/admin/donations/${item.donationId}/images/`,
        {
          method: "POST",
          credentials: "include",
          body: formData,
        },
      );

      await readJson(response, "Unable to upload banner.");

      return item.banner
        ? `Banner replaced for ${item.donorName}.`
        : `Banner added for ${item.donorName}.`;
    });
  }

  function toggleHidden(banner: BannerImage, item: BannerItem) {
    void runAction(banner.id, async () => {
      const response = await fetch(`/api/admin/banners/${banner.id}/`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isHidden: !banner.isHidden }),
      });

      await readJson(response, "Unable to update banner.");

      return banner.isHidden
        ? `${item.donorName}'s banner is shown on the website.`
        : `${item.donorName}'s banner is hidden from the website.`;
    });
  }

  function deleteBanner(banner: BannerImage, item: BannerItem) {
    const confirmed = window.confirm(
      `Delete the banner for ${item.donorName}? ` +
        "The image file is removed and cannot be recovered. " +
        "The donation itself is kept.",
    );

    if (!confirmed) return;

    void runAction(banner.id, async () => {
      const response = await fetch(`/api/admin/banners/${banner.id}/`, {
        method: "DELETE",
        credentials: "include",
      });

      await readJson(response, "Unable to delete banner.");

      return `Banner deleted for ${item.donorName}.`;
    });
  }

  function moveBanner(index: number, direction: -1 | 1) {
    const bannerIds = items
      .filter((item) => item.banner)
      .map((item) => item.banner!.id);

    const target = index + direction;

    if (target < 0 || target >= bannerIds.length) return;

    [bannerIds[index], bannerIds[target]] = [
      bannerIds[target],
      bannerIds[index],
    ];

    void runAction(bannerIds[target], async () => {
      const response = await fetch("/api/admin/banners/", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, bannerIds }),
      });

      await readJson(response, "Unable to save banner order.");

      return "Banner order saved.";
    });
  }

  /* =====================================================
     DERIVED
  ===================================================== */

  const withBanner = items.filter((item) => item.banner);
  const shownCount = withBanner.filter(
    (item) => !item.banner!.isHidden,
  ).length;
  const hiddenCount = withBanner.length - shownCount;
  const missingCount = items.length - withBanner.length;

  const isToday = date !== "" && date === today;

  /* =====================================================
     UI
  ===================================================== */

  return (
    <div className="admin-layout">
      <AdminSidebar />

      <main className="admin-main">
        <div className="admin-main-container">
          <div className="daily-menu-page">
            {/* HEADER */}

            <div className="daily-menu-header">
              <div>
                <span className="daily-menu-eyebrow">MEDIA MANAGEMENT</span>

                <h1>Donor Banners</h1>

                <p>
                  Each donation can have one banner. On the donation&apos;s
                  food-offered date, its banner appears in the
                  &ldquo;Today&apos;s supporter&rdquo; section of the website,
                  in the order shown here.
                </p>
              </div>
            </div>

            {/* DATE */}

            <div className="daily-menu-card">
              <div className="banners-date-row">
                <div className="daily-menu-field banners-date-field">
                  <label htmlFor="banner-date">Food-offered date</label>

                  <input
                    id="banner-date"
                    type="date"
                    value={date}
                    onChange={(event) => changeDate(event.target.value)}
                  />
                </div>

                {today && !isToday && (
                  <button
                    type="button"
                    className="banners-secondary-button"
                    onClick={() => changeDate(today)}
                  >
                    Go to today
                  </button>
                )}

                <a
                  className="banners-secondary-button"
                  href="/#menu"
                  target="_blank"
                  rel="noreferrer"
                >
                  View website ↗
                </a>
              </div>

              {date && (
                <p className="banners-date-caption">
                  {formatDate(date)}
                  {isToday && (
                    <span className="banners-today-pill">Today</span>
                  )}
                </p>
              )}

              {!loading && items.length > 0 && (
                <div className="banners-summary">
                  <div className="banners-summary-item shown">
                    <strong>{shownCount}</strong>
                    <span>
                      {isToday ? "On the website now" : "Will be shown"}
                    </span>
                  </div>

                  <div className="banners-summary-item hidden">
                    <strong>{hiddenCount}</strong>
                    <span>Hidden</span>
                  </div>

                  <div className="banners-summary-item missing">
                    <strong>{missingCount}</strong>
                    <span>Donations without a banner</span>
                  </div>
                </div>
              )}
            </div>

            {/* NOTICES */}

            {error && <div className="daily-menu-error">{error}</div>}

            {message && <div className="daily-menu-success">{message}</div>}

            {/* LIST */}

            <div className="daily-menu-history">
              {loading ? (
                <div className="daily-menu-empty">Loading banners...</div>
              ) : items.length === 0 ? (
                <div className="daily-menu-empty">
                  No donations are recorded for this date, so no banner will
                  be shown.{" "}
                  <Link href="/admin/donations/add">Add a donation</Link>
                </div>
              ) : (
                <ol className="banners-list">
                  {items.map((item) => {
                    const banner = item.banner;
                    const bannerIndex = banner
                      ? withBanner.indexOf(item)
                      : -1;
                    const busy =
                      busyId === item.donationId ||
                      (banner !== null && busyId === banner.id);
                    const inputId = `banner-file-${item.donationId}`;

                    return (
                      <li
                        key={item.donationId}
                        className={
                          !banner
                            ? "banners-row missing"
                            : banner.isHidden
                              ? "banners-row hidden"
                              : "banners-row"
                        }
                      >
                        <div className="banners-position">
                          {banner ? bannerIndex + 1 : "–"}
                        </div>

                        <div className="banners-thumb">
                          {banner ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={`/api/admin/images/${banner.id}/?v=${new Date(
                                banner.updatedAt,
                              ).getTime()}`}
                              alt={`Banner for ${item.donorName}`}
                            />
                          ) : (
                            <span>No banner</span>
                          )}
                        </div>

                        <div className="banners-details">
                          <strong>{item.donorName}</strong>

                          <span>
                            {OCCASION_LABELS[item.occasionType]} ·{" "}
                            {item.personName}
                          </span>

                          <span
                            className={
                              !banner
                                ? "daily-menu-status inactive"
                                : banner.isHidden
                                  ? "daily-menu-status inactive"
                                  : "daily-menu-status active"
                            }
                          >
                            {!banner
                              ? "Needs a banner"
                              : banner.isHidden
                                ? "Hidden"
                                : "Shown"}
                          </span>
                        </div>

                        <div className="banners-actions">
                          {banner && (
                            <>
                              <button
                                type="button"
                                onClick={() => moveBanner(bannerIndex, -1)}
                                disabled={busyId !== null || bannerIndex === 0}
                                aria-label={`Move ${item.donorName}'s banner up`}
                              >
                                ↑
                              </button>

                              <button
                                type="button"
                                onClick={() => moveBanner(bannerIndex, 1)}
                                disabled={
                                  busyId !== null ||
                                  bannerIndex === withBanner.length - 1
                                }
                                aria-label={`Move ${item.donorName}'s banner down`}
                              >
                                ↓
                              </button>

                              <button
                                type="button"
                                onClick={() => toggleHidden(banner, item)}
                                disabled={busyId !== null}
                              >
                                {banner.isHidden ? "Show" : "Hide"}
                              </button>
                            </>
                          )}

                          <input
                            id={inputId}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="banners-file-input"
                            disabled={busyId !== null}
                            onChange={(event) => handleUpload(item, event)}
                          />

                          <label
                            htmlFor={inputId}
                            className={
                              busyId !== null
                                ? "banners-upload disabled"
                                : "banners-upload"
                            }
                          >
                            {busy
                              ? "Saving..."
                              : banner
                                ? "Replace"
                                : "Upload banner"}
                          </label>

                          {banner && (
                            <button
                              type="button"
                              className="danger"
                              onClick={() => deleteBanner(banner, item)}
                              disabled={busyId !== null}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
