// Read-only check of how Wix sees the store as the owner: each product's visibility and the
// category item counts. Changes nothing.   node scripts/store-check.mjs
import { execFileSync, execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { siteId } = JSON.parse(readFileSync(join(ROOT, "wix.config.json"), "utf8"));
const win = process.platform === "win32";
const bin = join(ROOT, "node_modules", ".bin", win ? "wix.cmd" : "wix");
const out = win ? execSync(`"${bin}" token --site ${siteId}`, { encoding: "utf8", cwd: ROOT }) : execFileSync(bin, ["token", "--site", siteId], { encoding: "utf8", cwd: ROOT });
const token = out.match(/[A-Za-z0-9._-]{40,}/)?.[0];

async function api(method, path, body) {
  const res = await fetch(`https://www.wixapis.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "wix-site-id": siteId, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const products = await api("POST", "/stores/v3/products/query", { query: { cursorPaging: { limit: 100 } } });
console.log(`Products (owner view): ${products.status}, ${products.json.products?.length ?? 0} found`);
for (const p of products.json.products ?? []) console.log(`  ${p.visible ? "visible" : "HIDDEN "}  ${p.slug}`);
if (products.status !== 200) console.log(JSON.stringify(products.json).slice(0, 400));

const court = await api("GET", "/stores/v3/products/slug/sempx-court-1-retro");
const p = court.json.product ?? {};
console.log(`\nsempx-court-1-retro: ${court.status}, visible=${p.visible}, visibleInPos=${p.visibleInPos}, mainCategoryId=${p.mainCategoryId ?? "-"}, categories=${(p.allCategoriesInfo?.categories ?? []).length}`);

const cats = await api("POST", "/categories/v1/categories/query", { treeReference: { appNamespace: "@wix/stores" }, query: { cursorPaging: { limit: 100 } }, returnNonVisibleCategories: true });
console.log(`\nCategories (owner view): ${(cats.json.categories ?? []).map((c) => `${c.slug}:${c.itemCounter}`).join(", ")}`);
const sports = (cats.json.categories ?? []).find((c) => c.slug === "sports");
if (sports) {
  const items = await api("POST", `/categories/v1/categories/${sports.id}/list-items`, { treeReference: { appNamespace: "@wix/stores" }, cursorPaging: { limit: 100 } });
  console.log(`Items in sports: ${items.status}, ${items.json.items?.length ?? 0}`);
}
