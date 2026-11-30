/**
 * End-to-end checks for the admin daily menu and donor banners.
 *
 * Runs against a LOCAL server with a TEST database. It creates donations
 * and uploads images, so never point it at the live site.
 *
 *   npm run build && npm start             (in one terminal)
 *   E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... npm run test:e2e
 *
 * E2E_BASE_URL defaults to http://localhost:3000.
 */
import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

const BASE_URL = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);
const EMAIL = process.env.E2E_ADMIN_EMAIL;
const PASSWORD = process.env.E2E_ADMIN_PASSWORD;

const host = new URL(BASE_URL).hostname;

if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
  throw new Error(
    `Refusing to run: E2E_BASE_URL must be a local server, got ${BASE_URL}`,
  );
}

if (!EMAIL || !PASSWORD) {
  throw new Error("Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD.");
}

const ROOT = path.resolve(import.meta.dirname, "..", "..");

/* ---------------------------------------------------------------
   Helpers
--------------------------------------------------------------- */

let cookie = "";

async function api(
  method: string,
  urlPath: string,
  options: { json?: unknown; form?: FormData; auth?: boolean } = {},
) {
  const headers: Record<string, string> = {};

  if (options.auth !== false && cookie) {
    headers.Cookie = cookie;
  }

  let body: BodyInit | undefined;

  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = options.form;
  }

  return fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body,
    redirect: "manual",
  });
}

async function readImage(name: string) {
  return new Uint8Array(
    await fs.readFile(path.join(ROOT, "public", "images", name)),
  );
}

function imageForm(
  bytes: Uint8Array,
  fields: Record<string, string>,
  type = "image/jpeg",
  fileName = "test.jpg",
) {
  const form = new FormData();

  for (const [key, value] of Object.entries(fields)) {
    form.append(key, value);
  }

  form.append("file", new Blob([new Uint8Array(bytes)], { type }), fileName);

  return form;
}

async function bytesOf(response: Response) {
  return new Uint8Array(await response.arrayBuffer());
}

/** Compare image bytes without printing megabytes on failure. */
function assertSameImage(actual: Uint8Array, expected: Uint8Array) {
  assert.ok(
    Buffer.from(actual).equals(Buffer.from(expected)),
    `image differs (${actual.length} bytes, expected ${expected.length})`,
  );
}

function shopDate(offsetDays = 0) {
  const now = new Date(Date.now() + offsetDays * 86_400_000);

  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const RUN = Date.now().toString(36);

async function createDonation(label: string, date: string) {
  const response = await api("POST", "/api/admin/donations/", {
    json: {
      donorName: `E2E ${label} ${RUN}`,
      mobile: `9${String(Date.now()).slice(-9)}`,
      foodOfferedDate: date,
      occasionType: "birthday",
      donationFor: "self",
      personName: `E2E ${label}`,
      annualReminderEnabled: false,
      amountReceived: 1000,
      paymentMethod: "cash",
      paymentReceivedDate: shopDate(),
    },
  });

  assert.equal(response.status, 201, await response.clone().text());

  return (await response.json()).donation.id as string;
}

async function uploadDonationImage(
  donationId: string,
  imageType: "BANNER" | "REFERENCE",
  bytes: Uint8Array,
) {
  const response = await api(
    "POST",
    `/api/admin/donations/${donationId}/images/`,
    { form: imageForm(bytes, { imageType }) },
  );

  assert.ok(
    response.status === 200 || response.status === 201,
    await response.clone().text(),
  );

  return (await response.json()).image as { id: string; sortOrder: number };
}

async function publicBannerIds() {
  const response = await api("GET", "/api/banners/", { auth: false });
  assert.equal(response.status, 200);

  const list = (await response.json()) as { id: string; image: string }[];
  return list;
}

/* ---------------------------------------------------------------
   Setup
--------------------------------------------------------------- */

const today = shopDate();
const tomorrow = shopDate(1);

let menuImage: Uint8Array;
let otherImage: Uint8Array;
let thirdImage: Uint8Array;

before(async () => {
  menuImage = await readImage("hero/hero-food-1.jpeg");
  otherImage = await readImage("hero/hero-food-2.jpeg");
  thirdImage = await readImage("hero/hero-food-3.jpeg");

  const response = await api("POST", "/api/admin/auth/login/", {
    json: { email: EMAIL, password: PASSWORD },
    auth: false,
  });

  assert.equal(response.status, 200, "Admin login failed.");

  const setCookie = response.headers.get("set-cookie") ?? "";
  cookie = setCookie.split(";")[0];

  assert.match(cookie, /^admin_session=/);
});

/* ---------------------------------------------------------------
   Access control
--------------------------------------------------------------- */

describe("admin endpoints require login", () => {
  const cases: [string, string][] = [
    ["GET", "/api/admin/daily-menu/"],
    ["POST", "/api/admin/daily-menu/"],
    ["GET", "/api/admin/banners/"],
    ["PUT", "/api/admin/banners/"],
    ["PATCH", "/api/admin/banners/some-id/"],
    ["DELETE", "/api/admin/banners/some-id/"],
    ["POST", "/api/admin/donations/some-id/images/"],
    ["GET", "/api/admin/images/some-id/"],
  ];

  for (const [method, urlPath] of cases) {
    it(`${method} ${urlPath} -> 401`, async () => {
      const response = await api(method, urlPath, {
        auth: false,
        json: method === "GET" ? undefined : {},
      });

      assert.equal(response.status, 401);
    });
  }

  it("rejects a forged session cookie", async () => {
    const response = await fetch(`${BASE_URL}/api/admin/banners/`, {
      headers: { Cookie: "admin_session=eyJhbGciOiJIUzI1NiJ9.e30.forged" },
    });

    assert.equal(response.status, 401);
  });
});

/* ---------------------------------------------------------------
   Daily menu
--------------------------------------------------------------- */

describe("daily menu", () => {
  it("serves today's uploaded menu on the public page", async () => {
    const upload = await api("POST", "/api/admin/daily-menu/", {
      form: imageForm(menuImage, { menuDate: today }),
    });

    assert.ok([200, 201].includes(upload.status), await upload.text());

    const response = await api("GET", "/api/menu/today/", { auth: false });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assertSameImage(await bytesOf(response), menuImage);
  });

  it("answers 304 when the browser already has the current menu", async () => {
    const first = await api("GET", "/api/menu/today/", { auth: false });
    const etag = first.headers.get("etag");

    assert.ok(etag);

    const second = await fetch(`${BASE_URL}/api/menu/today/`, {
      headers: { "If-None-Match": etag },
    });

    assert.equal(second.status, 304);
  });

  it("does not show a menu uploaded for tomorrow", async () => {
    const upload = await api("POST", "/api/admin/daily-menu/", {
      form: imageForm(otherImage, { menuDate: tomorrow }),
    });

    assert.ok([200, 201].includes(upload.status));

    const response = await api("GET", "/api/menu/today/", { auth: false });
    assertSameImage(await bytesOf(response), menuImage);
  });

  it("replacing today's menu changes the ETag and the image", async () => {
    const before = await api("GET", "/api/menu/today/", { auth: false });
    const oldEtag = before.headers.get("etag");

    await api("POST", "/api/admin/daily-menu/", {
      form: imageForm(thirdImage, { menuDate: today }),
    });

    const after = await fetch(`${BASE_URL}/api/menu/today/`, {
      headers: { "If-None-Match": oldEtag ?? "" },
    });

    assert.equal(after.status, 200);
    assert.notEqual(after.headers.get("etag"), oldEtag);
    assertSameImage(await bytesOf(after), thirdImage);
  });

  describe("rejects bad uploads", () => {
    it("a file type that is not an image", async () => {
      const response = await api("POST", "/api/admin/daily-menu/", {
        form: imageForm(
          new TextEncoder().encode("hello"),
          { menuDate: today },
          "text/plain",
          "menu.txt",
        ),
      });

      assert.equal(response.status, 400);
    });

    it("a file that claims to be a JPEG but is not", async () => {
      const response = await api("POST", "/api/admin/daily-menu/", {
        form: imageForm(
          new TextEncoder().encode("<html><script>alert(1)</script>"),
          { menuDate: today },
          "image/jpeg",
          "menu.jpg",
        ),
      });

      assert.equal(response.status, 400);
    });

    it("a file over 5 MB", async () => {
      const big = new Uint8Array(5 * 1024 * 1024 + 1);
      big.set(menuImage.subarray(0, 16));

      const response = await api("POST", "/api/admin/daily-menu/", {
        form: imageForm(big, { menuDate: today }),
      });

      assert.equal(response.status, 400);
    });

    for (const menuDate of ["", "30-11-2026", "2026-02-30", "2026-13-01"]) {
      it(`menu date "${menuDate}"`, async () => {
        const response = await api("POST", "/api/admin/daily-menu/", {
          form: imageForm(menuImage, { menuDate }),
        });

        assert.equal(response.status, 400);
      });
    }

    it("a missing file", async () => {
      const form = new FormData();
      form.append("menuDate", today);

      const response = await api("POST", "/api/admin/daily-menu/", { form });

      assert.equal(response.status, 400);
    });
  });

  it("still serves today's menu after the bad uploads", async () => {
    const response = await api("GET", "/api/menu/today/", { auth: false });
    assertSameImage(await bytesOf(response), thirdImage);
  });
});

/* ---------------------------------------------------------------
   Donor banners
--------------------------------------------------------------- */

describe("donor banners", () => {
  let donationA: string;
  let donationB: string;
  let donationNoBanner: string;
  let donationTomorrow: string;

  let bannerA: string;
  let bannerB: string;
  let bannerTomorrow: string;
  let referencePhoto: string;

  before(async () => {
    donationA = await createDonation("A", today);
    donationB = await createDonation("B", today);
    donationNoBanner = await createDonation("C", today);
    donationTomorrow = await createDonation("D", tomorrow);

    const a = await uploadDonationImage(donationA, "BANNER", menuImage);
    const b = await uploadDonationImage(donationB, "BANNER", otherImage);
    const t = await uploadDonationImage(donationTomorrow, "BANNER", thirdImage);
    const r = await uploadDonationImage(donationA, "REFERENCE", thirdImage);

    bannerA = a.id;
    bannerB = b.id;
    bannerTomorrow = t.id;
    referencePhoto = r.id;

    assert.ok(b.sortOrder > a.sortOrder, "new banners should go last");
  });

  it("lists today's banners in upload order, without tomorrow's", async () => {
    const ids = (await publicBannerIds()).map((banner) => banner.id);

    assert.ok(ids.indexOf(bannerA) >= 0);
    assert.ok(ids.indexOf(bannerA) < ids.indexOf(bannerB));
    assert.ok(!ids.includes(bannerTomorrow));
  });

  it("serves a banner image publicly", async () => {
    const banner = (await publicBannerIds()).find((b) => b.id === bannerA);
    assert.ok(banner);

    const response = await api("GET", banner.image, { auth: false });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assertSameImage(await bytesOf(response), menuImage);
  });

  it("never serves a reference photo publicly", async () => {
    const response = await api(
      "GET",
      `/api/banners/${referencePhoto}/image/`,
      { auth: false },
    );

    assert.equal(response.status, 404);
  });

  it("does not treat a reference photo as a banner in admin actions", async () => {
    const hide = await api("PATCH", `/api/admin/banners/${referencePhoto}/`, {
      json: { isHidden: true },
    });
    const remove = await api(
      "DELETE",
      `/api/admin/banners/${referencePhoto}/`,
    );

    assert.equal(hide.status, 404);
    assert.equal(remove.status, 404);
  });

  it("admin list shows each donation, with and without a banner", async () => {
    const response = await api("GET", `/api/admin/banners/?date=${today}`);
    assert.equal(response.status, 200);

    const data = await response.json();
    const byDonation = new Map(
      data.items.map((item: { donationId: string }) => [item.donationId, item]),
    );

    assert.equal(data.date, today);
    assert.equal(
      (byDonation.get(donationA) as { banner: { id: string } }).banner.id,
      bannerA,
    );
    assert.equal(
      (byDonation.get(donationNoBanner) as { banner: unknown }).banner,
      null,
    );
    assert.ok(!byDonation.has(donationTomorrow));
  });

  it("rejects an invalid date in the admin list", async () => {
    const response = await api("GET", "/api/admin/banners/?date=2026-02-30");
    assert.equal(response.status, 400);
  });

  it("reorders banners", async () => {
    const list = await api("GET", `/api/admin/banners/?date=${today}`);
    const ids: string[] = (await list.json()).items
      .filter((item: { banner: unknown }) => item.banner)
      .map((item: { banner: { id: string } }) => item.banner.id);

    // Move B in front of A, keep everything else.
    const reordered = ids.filter((id) => id !== bannerB);
    reordered.splice(reordered.indexOf(bannerA), 0, bannerB);

    const response = await api("PUT", "/api/admin/banners/", {
      json: { date: today, bannerIds: reordered },
    });

    assert.equal(response.status, 200);

    const publicIds = (await publicBannerIds()).map((banner) => banner.id);
    assert.ok(publicIds.indexOf(bannerB) < publicIds.indexOf(bannerA));
  });

  it("refuses a donation with an impossible food-offered date", async () => {
    const response = await api("POST", "/api/admin/donations/", {
      json: {
        donorName: `E2E bad date ${RUN}`,
        mobile: "9000000099",
        foodOfferedDate: "2026-02-30",
        occasionType: "birthday",
        donationFor: "self",
        personName: "E2E bad date",
        annualReminderEnabled: false,
        amountReceived: 1000,
        paymentMethod: "cash",
        paymentReceivedDate: shopDate(),
      },
    });

    assert.equal(response.status, 400);
  });

  it("refuses a reorder list that does not match the day's banners", async () => {
    const wrongDay = await api("PUT", "/api/admin/banners/", {
      json: { date: today, bannerIds: [bannerA, bannerTomorrow] },
    });
    const duplicates = await api("PUT", "/api/admin/banners/", {
      json: { date: today, bannerIds: [bannerA, bannerA] },
    });
    const notAList = await api("PUT", "/api/admin/banners/", {
      json: { date: today, bannerIds: "nope" },
    });

    assert.equal(wrongDay.status, 409);
    assert.equal(duplicates.status, 400);
    assert.equal(notAList.status, 400);
  });

  it("hides and shows a banner", async () => {
    const hide = await api("PATCH", `/api/admin/banners/${bannerA}/`, {
      json: { isHidden: true },
    });
    assert.equal(hide.status, 200);

    assert.ok(!(await publicBannerIds()).some((b) => b.id === bannerA));

    const image = await api("GET", `/api/banners/${bannerA}/image/`, {
      auth: false,
    });
    assert.equal(image.status, 404);

    const show = await api("PATCH", `/api/admin/banners/${bannerA}/`, {
      json: { isHidden: false },
    });
    assert.equal(show.status, 200);

    assert.ok((await publicBannerIds()).some((b) => b.id === bannerA));
  });

  it("rejects a non-boolean hide value", async () => {
    const response = await api("PATCH", `/api/admin/banners/${bannerA}/`, {
      json: { isHidden: "yes" },
    });

    assert.equal(response.status, 400);
  });

  it("replacing a banner keeps its position and changes its URL", async () => {
    const before = await publicBannerIds();
    const oldUrl = before.find((b) => b.id === bannerB)?.image;

    const replaced = await uploadDonationImage(donationB, "BANNER", thirdImage);
    assert.equal(replaced.id, bannerB);

    const after = await publicBannerIds();

    assert.deepEqual(
      after.map((b) => b.id),
      before.map((b) => b.id),
    );

    const newUrl = after.find((b) => b.id === bannerB)?.image;
    assert.ok(newUrl);
    assert.notEqual(newUrl, oldUrl);

    const image = await api("GET", newUrl, { auth: false });
    assertSameImage(await bytesOf(image), thirdImage);
  });

  it("rejects bad banner uploads", async () => {
    const fake = await api(
      "POST",
      `/api/admin/donations/${donationNoBanner}/images/`,
      {
        form: imageForm(new TextEncoder().encode("not an image"), {
          imageType: "BANNER",
        }),
      },
    );
    const wrongType = await api(
      "POST",
      `/api/admin/donations/${donationNoBanner}/images/`,
      {
        form: imageForm(
          new TextEncoder().encode("GIF89a"),
          { imageType: "BANNER" },
          "image/gif",
          "banner.gif",
        ),
      },
    );
    const badImageType = await api(
      "POST",
      `/api/admin/donations/${donationNoBanner}/images/`,
      { form: imageForm(menuImage, { imageType: "POSTER" }) },
    );

    assert.equal(fake.status, 400);
    assert.equal(wrongType.status, 400);
    assert.equal(badImageType.status, 400);

    const list = await api("GET", `/api/admin/banners/?date=${today}`);
    const item = (await list.json()).items.find(
      (entry: { donationId: string }) => entry.donationId === donationNoBanner,
    );

    assert.equal(item.banner, null, "a rejected upload must not add a banner");
  });

  it("deletes a banner but keeps the donation", async () => {
    const response = await api("DELETE", `/api/admin/banners/${bannerA}/`);
    assert.equal(response.status, 200);

    assert.ok(!(await publicBannerIds()).some((b) => b.id === bannerA));

    const image = await api("GET", `/api/banners/${bannerA}/image/`, {
      auth: false,
    });
    assert.equal(image.status, 404);

    const donation = await api("GET", `/api/admin/donations/${donationA}/`);
    assert.equal(donation.status, 200);

    const again = await api("DELETE", `/api/admin/banners/${bannerA}/`);
    assert.equal(again.status, 404);
  });
});

/* ---------------------------------------------------------------
   User management
--------------------------------------------------------------- */

describe("user management", () => {
  const userEmail = `e2e.user.${RUN}@example.test`;
  const firstPassword = "first-pass-1234";
  const secondPassword = "second-pass-5678";

  let userId: string;
  let myId: string;

  async function loginAs(email: string, password: string) {
    const response = await fetch(`${BASE_URL}/api/admin/auth/login/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    return {
      status: response.status,
      cookie: (response.headers.get("set-cookie") ?? "").split(";")[0],
    };
  }

  async function asUser(userCookie: string, method: string, urlPath: string) {
    return fetch(`${BASE_URL}${urlPath}`, {
      method,
      headers: { Cookie: userCookie },
    });
  }

  function patchUser(id: string, json: unknown) {
    return api("PATCH", `/api/admin/users/${id}/`, { json });
  }

  before(async () => {
    const me = await api("GET", "/api/admin/auth/me/");
    myId = (await me.json()).admin.id;
  });

  it("requires login", async () => {
    const list = await api("GET", "/api/admin/users/", { auth: false });
    const patch = await api("PATCH", "/api/admin/users/x/", {
      auth: false,
      json: {},
    });

    assert.equal(list.status, 401);
    assert.equal(patch.status, 401);
  });

  it("validates new users", async () => {
    const base = { name: "E2E User", role: "ADMIN", password: firstPassword };

    const cases: [Record<string, unknown>, number][] = [
      [{ ...base, email: "not-an-email" }, 400],
      [{ ...base, email: userEmail, password: "short" }, 400],
      [{ ...base, email: userEmail, password: " padded-password " }, 400],
      [{ ...base, email: userEmail, password: "x".repeat(73) }, 400],
      [{ ...base, email: userEmail, role: "OWNER" }, 400],
      [{ ...base, email: userEmail, name: "   " }, 400],
    ];

    for (const [json, status] of cases) {
      const response = await api("POST", "/api/admin/users/", { json });
      assert.equal(response.status, status, JSON.stringify(json));
    }

    const badBody = await fetch(`${BASE_URL}/api/admin/users/`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: "{not json",
    });
    assert.equal(badBody.status, 400);
  });

  it("creates an Admin, storing the email in lower case", async () => {
    const response = await api("POST", "/api/admin/users/", {
      json: {
        name: "E2E User",
        email: userEmail.toUpperCase(),
        role: "ADMIN",
        password: firstPassword,
      },
    });

    assert.equal(response.status, 201);

    const { user } = await response.json();
    userId = user.id;

    assert.equal(user.email, userEmail);
    assert.equal(user.role, "ADMIN");
    assert.equal(user.passwordHash, undefined, "never return the hash");

    const duplicate = await api("POST", "/api/admin/users/", {
      json: {
        name: "Again",
        email: userEmail,
        role: "ADMIN",
        password: firstPassword,
      },
    });
    assert.equal(duplicate.status, 409);
  });

  it("never returns password hashes in the list", async () => {
    const response = await api("GET", "/api/admin/users/");
    const { users } = await response.json();

    assert.ok(users.some((u: { id: string }) => u.id === userId));
    assert.ok(users.every((u: object) => !("passwordHash" in u)));
  });

  it("the new Admin can log in (any email case) and use the panel, but not manage users", async () => {
    const login = await loginAs(userEmail.toUpperCase(), firstPassword);
    assert.equal(login.status, 200);

    const banners = await asUser(login.cookie, "GET", "/api/admin/banners/");
    const users = await asUser(login.cookie, "GET", "/api/admin/users/");

    assert.equal(banners.status, 200);
    assert.equal(users.status, 403);

    const selfPromote = await fetch(`${BASE_URL}/api/admin/users/${userId}/`, {
      method: "PATCH",
      headers: { Cookie: login.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ role: "SUPER_ADMIN" }),
    });
    assert.equal(selfPromote.status, 403);
  });

  it("deactivating locks the user out at once, including open sessions", async () => {
    const login = await loginAs(userEmail, firstPassword);
    assert.equal(login.status, 200);

    const deactivate = await patchUser(userId, { isActive: false });
    assert.equal(deactivate.status, 200);

    const sameSession = await asUser(login.cookie, "GET", "/api/admin/banners/");
    assert.equal(sameSession.status, 401);

    const again = await loginAs(userEmail, firstPassword);
    assert.equal(again.status, 401);

    const reactivate = await patchUser(userId, { isActive: true });
    assert.equal(reactivate.status, 200);

    assert.equal((await loginAs(userEmail, firstPassword)).status, 200);
  });

  it("promoting and demoting takes effect at once", async () => {
    const login = await loginAs(userEmail, firstPassword);

    assert.equal((await patchUser(userId, { role: "SUPER_ADMIN" })).status, 200);
    assert.equal(
      (await asUser(login.cookie, "GET", "/api/admin/users/")).status,
      200,
    );

    assert.equal((await patchUser(userId, { role: "ADMIN" })).status, 200);
    assert.equal(
      (await asUser(login.cookie, "GET", "/api/admin/users/")).status,
      403,
    );
  });

  it("resets another user's password", async () => {
    const response = await patchUser(userId, { password: secondPassword });
    assert.equal(response.status, 200);

    assert.equal((await loginAs(userEmail, firstPassword)).status, 401);
    assert.equal((await loginAs(userEmail, secondPassword)).status, 200);
  });

  it("renames a user", async () => {
    const response = await patchUser(userId, { name: "  E2E Renamed  " });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.name, "E2E Renamed");
  });

  it("rejects bad updates", async () => {
    assert.equal((await patchUser(userId, {})).status, 400);
    assert.equal((await patchUser(userId, { isActive: "no" })).status, 400);
    assert.equal((await patchUser(userId, { role: "OWNER" })).status, 400);
    assert.equal((await patchUser(userId, { password: "short" })).status, 400);
    assert.equal((await patchUser(userId, { name: "" })).status, 400);
    assert.equal(
      (await patchUser("00000000-0000-0000-0000-000000000000", { name: "X" }))
        .status,
      404,
    );
  });

  it("stops you locking yourself out", async () => {
    assert.equal((await patchUser(myId, { isActive: false })).status, 403);
    assert.equal((await patchUser(myId, { role: "ADMIN" })).status, 403);

    // Still a working Super Admin afterwards.
    assert.equal((await api("GET", "/api/admin/users/")).status, 200);
  });

  it("needs your current password to change your own", async () => {
    const missing = await patchUser(myId, { password: "a-new-password-1" });
    const wrong = await patchUser(myId, {
      password: "a-new-password-1",
      currentPassword: "not-my-password",
    });

    assert.equal(missing.status, 403);
    assert.equal(wrong.status, 403);

    const temporary = "temporary-pass-42";

    const changed = await patchUser(myId, {
      password: temporary,
      currentPassword: PASSWORD,
    });
    assert.equal(changed.status, 200);

    try {
      assert.equal((await loginAs(EMAIL!, temporary)).status, 200);
    } finally {
      // Put the original password back for the next run.
      const restore = await patchUser(myId, {
        password: PASSWORD,
        currentPassword: temporary,
      });
      assert.equal(restore.status, 200);
    }

    assert.equal((await loginAs(EMAIL!, PASSWORD!)).status, 200);
  });
});
