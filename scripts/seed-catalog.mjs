// Seeds the sempX store from the tutorial's catalog export (.seed/kix-catalog, git-ignored):
// categories with images, 12 products with photos, sizes and info sections, and every product's
// 3D model in Wix Media plus its row in the ProductModels CMS collection (and the SavedDesigns
// collection the customizer uses). Product names and slugs are rebranded Kix -> sempX.
//
//   node scripts/seed-catalog.mjs                       everything
//   node scripts/seed-catalog.mjs --only court-1-retro  one product (all categories are still created)
//   node scripts/seed-catalog.mjs --catalog <path>      a catalog folder somewhere else
//
// Safe to re-run: categories, products, uploads and CMS rows that already exist are reused, and
// uploads are remembered in .seed/seed-state.json, so a failed run continues where it stopped.
// Runs locally with Node 24.18+; the Wix CLI mints the site token (same as scripts/models/models.mjs).
// docs: https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/create-product-with-inventory.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/categories/introduction.md
// docs: https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/upload-api.md
import { createHash } from "node:crypto";
import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STATE_FILE = join(ROOT, ".seed/seed-state.json");
const STORES_APP_ID = "215238eb-22a5-4c36-9e7b-e7c08025e04e";
const TREE = { appNamespace: "@wix/stores" };
const MODELS = "ProductModels";
const DESIGNS = "SavedDesigns";
const CORS_ORIGIN = "http://localhost:4321";

// ---- arguments ---------------------------------------------------------------------------------

const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const CATALOG = resolve(argValue("--catalog") ?? join(ROOT, ".seed/kix-catalog"));
const ONLY = argValue("--only")?.replace(/^(kix|sempx)-/, "");

// ---- small helpers -----------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (message) => {
  throw new Error(message);
};
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const brand = (text) => text.replace(/\bKix\b/g, "sempX");
const brandSlug = (slug) => slug.replace(/^kix-/, "sempx-");
const short = (value) => JSON.stringify(value).slice(0, 600);

let state = existsSync(STATE_FILE) ? readJson(STATE_FILE) : {};
state.media ??= {};
state.models ??= {};
const saveState = () => {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n");
};

// ---- Wix ---------------------------------------------------------------------------------------

let session;
function wix() {
  if (session) return session;
  const { siteId } = readJson(join(ROOT, "wix.config.json"));
  if (!siteId) fail("wix.config.json has no siteId");
  // Windows runs the CLI through its .cmd shim, which needs a shell.
  const win = process.platform === "win32";
  const bin = join(ROOT, "node_modules", ".bin", win ? "wix.cmd" : "wix");
  const out = win
    ? execSync(`"${bin}" token --site ${siteId}`, { encoding: "utf8", cwd: ROOT })
    : execFileSync(bin, ["token", "--site", siteId], { encoding: "utf8", cwd: ROOT });
  const token = out.match(/[A-Za-z0-9._-]{40,}/)?.[0] ?? fail("The Wix CLI returned no token. Run `npx wix login` first.");
  return (session = { siteId, token });
}

async function fetchRetry(url, init, attempts = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (attempt >= attempts) throw new Error(`${init?.method ?? "GET"} ${url}: ${error.cause?.code ?? error.message} after ${attempts} tries`);
      await sleep(1500 * attempt);
    }
  }
}

async function api(method, path, body) {
  const { siteId, token } = wix();
  const res = await fetchRetry(`https://www.wixapis.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "wix-site-id": siteId, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

async function call(method, path, body) {
  const r = await api(method, path, body);
  if (!r.ok) fail(`${method} ${path} -> ${r.status}: ${short(r.json)}`);
  return r.json;
}

// ---- Wix Media ---------------------------------------------------------------------------------

/** Uploads a local file once (remembered in the state file) and waits until Wix has processed it. */
async function upload(file, fileName, mimeType) {
  const key = file.replace(CATALOG, "catalog").replaceAll("\\", "/");
  if (state.media[key]) return state.media[key];
  const bytes = readFileSync(file);
  const { uploadUrl } = await call("POST", "/site-media/v1/files/generate-upload-url", { mimeType, fileName, sizeInBytes: String(bytes.byteLength) });
  const put = await fetchRetry(`${uploadUrl}?filename=${encodeURIComponent(fileName)}`, { method: "PUT", headers: { "Content-Type": mimeType }, body: bytes });
  const uploaded = await put.json().catch(() => ({}));
  if (!put.ok || !uploaded.file?.id) fail(`upload ${fileName} -> ${put.status}: ${short(uploaded)}`);
  const media = await waitReady(uploaded.file.id);
  const entry = { id: media.id, url: media.media?.model3d?.url || media.url, mediaType: media.mediaType, bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") };
  state.media[key] = entry;
  saveState();
  return entry;
}

async function waitReady(fileId) {
  for (let waited = 0; ; waited += 2000) {
    const { file } = await call("GET", `/site-media/v1/files/get-file-by-id?fileId=${encodeURIComponent(fileId)}`);
    if (file.operationStatus === "READY") return file;
    if (file.operationStatus === "FAILED") fail(`Wix Media failed to process ${fileId}`);
    if (waited >= 120_000) fail(`${fileId} still ${file.operationStatus} after 120 s`);
    await sleep(2000);
  }
}

// ---- CMS collections (same definitions as scripts/models/models.mjs) --------------------------

async function ensureCollection(id, collection) {
  const existing = await api("GET", `/wix-data/v2/collections/${id}`);
  if (existing.ok) return console.log(`  ${id}: exists`);
  if (existing.status !== 404) fail(`GET collection ${id} -> ${existing.status}: ${short(existing.json)}`);
  await call("POST", "/wix-data/v2/collections", { collection: { id, ...collection } });
  console.log(`  ${id}: created`);
}

async function ensureCollections() {
  console.log("CMS collections");
  await ensureCollection(MODELS, {
    displayName: "Product Models",
    fields: [
      { key: "title", displayName: "Product", type: "TEXT" },
      { key: "productId", displayName: "Product ID", type: "TEXT" },
      { key: "modelUrl", displayName: "Model URL", type: "URL" },
      { key: "modelFileId", displayName: "Model file ID", type: "TEXT" },
      { key: "modelBytes", displayName: "Model size (bytes)", type: "NUMBER" },
      { key: "madeFrom", displayName: "Made in color", type: "TEXT" },
      { key: "parts", displayName: "Parts", type: "ARRAY" },
      { key: "presets", displayName: "Color presets", type: "ARRAY" },
    ],
    permissions: { read: "ANYONE", insert: "ADMIN", update: "ADMIN", remove: "ADMIN" },
  });
  await ensureCollection(DESIGNS, {
    displayName: "Saved Designs",
    fields: [
      { key: "title", displayName: "Product", type: "TEXT" },
      { key: "productId", displayName: "Product ID", type: "TEXT" },
      { key: "productSlug", displayName: "Product slug", type: "TEXT" },
      { key: "baseChoiceId", displayName: "Base color choice ID", type: "TEXT" },
      { key: "baseColor", displayName: "Base color", type: "TEXT" },
      { key: "zones", displayName: "Zone colors", type: "OBJECT" },
    ],
    permissions: { read: "SITE_MEMBER_AUTHOR", insert: "SITE_MEMBER", update: "SITE_MEMBER_AUTHOR", remove: "SITE_MEMBER_AUTHOR" },
  });
}

// ---- categories --------------------------------------------------------------------------------

async function ensureCategories(catalog) {
  console.log("Categories");
  const { categories = [] } = await call("POST", "/categories/v1/categories/query", { treeReference: TREE, query: { cursorPaging: { limit: 1000 } }, returnNonVisibleCategories: true });
  const ids = new Map(categories.map((c) => [c.slug, c.id]));
  // Parents first: a child needs its parent's id. One at a time, because the tree has a revision.
  const ordered = [...catalog.categories.filter((c) => !c.parent), ...catalog.categories.filter((c) => c.parent)];
  for (const cat of ordered) {
    if (ids.has(cat.slug)) {
      console.log(`  ${cat.slug}: exists`);
      continue;
    }
    const category = { name: cat.name, slug: cat.slug };
    if (cat.parent) category.parentCategory = { id: ids.get(cat.parent) ?? fail(`parent ${cat.parent} of ${cat.slug} is missing`) };
    // Category images: Wix's URL check rejects the "~" in its own media URLs, so it's encoded. If
    // the image is still refused, the category is created without it (add it in the dashboard).
    const images = [];
    if (cat.image) {
      const image = await upload(join(CATALOG, cat.image), `category-${cat.slug}.png`, "image/png");
      images.push({ url: image.url.replaceAll("~", "%7E"), altText: `${cat.name} sneakers` });
    }
    let id = null;
    for (const image of [...images, null]) {
      const r = await api("POST", "/categories/v1/categories", { category: image ? { ...category, image } : category, treeReference: TREE });
      if (r.ok) {
        id = r.json.category?.id ?? fail(`no id for category ${cat.slug}: ${short(r.json)}`);
        console.log(`  ${cat.slug}: created${images.length && !image ? " without its image (Wix refused it; add it in Catalog > Categories)" : ""}`);
        break;
      }
      if (!(image && r.status === 400 && /image/i.test(JSON.stringify(r.json)))) fail(`POST /categories/v1/categories -> ${r.status}: ${short(r.json)}`);
      console.log(`  ${cat.slug}: Wix refused the image (${r.json.message?.split("\n")[0] ?? r.status}), trying without it`);
    }
    ids.set(cat.slug, id);
  }
  return ids;
}

// ---- products ----------------------------------------------------------------------------------

/** Simple <p> paragraphs -> Wix rich content (info sections only take rich content). */
function richContent(html) {
  const decode = (s) => s.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  const paragraphs = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => decode(m[1])).filter(Boolean);
  const texts = paragraphs.length ? paragraphs : [decode(html)];
  return {
    nodes: texts.map((text, i) => ({
      type: "PARAGRAPH",
      id: `p${i + 1}`,
      nodes: [{ type: "TEXT", id: "", nodes: [], textData: { text, decorations: [] } }],
      paragraphData: {},
    })),
  };
}

async function ensureInfoSection(uniqueName, title, html) {
  const found = await api("POST", "/stores/v3/info-sections/query", { query: { filter: { uniqueName: { $eq: uniqueName } }, cursorPaging: { limit: 1 } } });
  const existing = found.ok ? found.json.infoSections?.[0] : null;
  if (existing?.id) return existing.id;
  const { infoSection } = await call("POST", "/stores/v3/info-sections", { infoSection: { uniqueName, title, description: richContent(html) } });
  return infoSection?.id ?? fail(`no id for info section ${uniqueName}`);
}

/** The product with its color choices (the swatch option), or null when no product has the slug. */
async function readProduct(slug) {
  const r = await api("GET", `/stores/v3/products/slug/${encodeURIComponent(slug)}`);
  if (r.status === 404) return null;
  if (!r.ok) fail(`GET product ${slug} -> ${r.status}: ${short(r.json)}`);
  const product = r.json.product;
  const option = (product.options ?? []).find((o) => o.optionRenderType === "SWATCH_CHOICES" || o.optionRenderType === "COLOR_CHOICES");
  const choices = (option?.choicesSettings?.choices ?? []).map((c) => ({ choiceId: c.choiceId, name: c.name }));
  return { id: product.id, name: product.name, slug: product.slug, choices };
}

async function ensureProduct(dir, p) {
  const slug = brandSlug(p.slug);
  const name = brand(p.name);
  const existing = await readProduct(slug);
  if (existing) {
    console.log(`  ${slug}: exists`);
    return existing;
  }

  // Photos first: the product and its color choices point at them by media id.
  const photoIds = new Map();
  for (const photo of p.photos) {
    const file = photo.file.split("/").pop();
    const media = await upload(join(dir, photo.file), `${slug}-${file}`, "image/png");
    photoIds.set(photo.file, media.id);
  }
  const photos = [...p.photos].sort((a, b) => Number(b.main) - Number(a.main));

  const infoSections = [];
  for (const section of p.infoSections) {
    infoSections.push({ id: await ensureInfoSection(`${slug}-${section.title.toLowerCase()}`, section.title, brand(section.html)) });
  }

  const sizeName = p.options.sizeOptionName || "Size";
  const product = {
    name,
    slug,
    productType: "PHYSICAL",
    visible: true,
    physicalProperties: {},
    plainDescription: brand(p.descriptionHtml),
    media: { itemsInfo: { items: photos.map((ph) => ({ id: photoIds.get(ph.file), altText: brand(ph.alt) })) } },
    infoSections,
    options: [
      {
        name: "Color",
        optionRenderType: "SWATCH_CHOICES",
        choicesSettings: {
          choices: p.options.colors.map((c) => ({
            name: c.name,
            choiceType: "ONE_COLOR",
            colorCode: c.hex,
            media: { items: c.photos.map((f) => ({ mediaId: photoIds.get(f) ?? fail(`${slug}: no uploaded photo ${f}`) })) },
          })),
        },
      },
      {
        name: sizeName,
        optionRenderType: "TEXT_CHOICES",
        choicesSettings: { choices: p.options.sizes.map((s) => ({ name: s, choiceType: "CHOICE_TEXT" })) },
      },
    ],
    modifiers: p.customTextFields.map((f) => ({
      name: f.title,
      modifierRenderType: "FREE_TEXT",
      mandatory: Boolean(f.required),
      freeTextSettings: { title: f.title, minCharCount: 0, maxCharCount: f.maxLength ?? 20, defaultAddedPrice: "0" },
    })),
    variantsInfo: {
      variants: p.variants.map((v) => ({
        visible: true,
        price: { actualPrice: { amount: v.price }, ...(v.compareAtPrice ? { compareAtPrice: { amount: v.compareAtPrice } } : {}) },
        physicalProperties: {},
        inventoryItem: { inStock: v.inStock !== false },
        choices: [
          { optionChoiceNames: { optionName: "Color", choiceName: v.color, renderType: "SWATCH_CHOICES" } },
          { optionChoiceNames: { optionName: sizeName, choiceName: v.size, renderType: "TEXT_CHOICES" } },
        ],
      })),
    },
  };
  await call("POST", "/stores/v3/products-with-inventory", { product });
  let created = null;
  for (let tries = 0; !created && tries < 10; tries++) {
    if (tries) await sleep(1500);
    created = await readProduct(slug);
  }
  if (!created) fail(`${slug} was created but can't be read back by its slug`);
  console.log(`  ${slug}: created (${p.variants.length} variants, ${photos.length} photos)`);
  return created;
}

async function addToCategories(product, slugs, categoryIds) {
  const ids = slugs.map((s) => categoryIds.get(s) ?? fail(`category ${s} is missing`));
  const r = await api("POST", "/categories/v1/bulk/categories/add-item", { item: { catalogItemId: product.id, appId: STORES_APP_ID }, categoryIds: ids, treeReference: TREE });
  if (!r.ok) fail(`add ${product.slug} to categories -> ${r.status}: ${short(r.json)}`);
  // Already being in a category is fine on a re-run; anything else is reported.
  const failed = (r.json.results ?? []).filter((x) => !x.itemMetadata?.success && !/ALREADY|EXIST/i.test(x.itemMetadata?.error?.code ?? ""));
  for (const x of failed) console.log(`    ! category ${slugs[x.itemMetadata?.originalIndex] ?? "?"}: ${short(x.itemMetadata?.error)}`);
}

// ---- 3D models ---------------------------------------------------------------------------------

async function ensureModel(dir, p, product) {
  const m = p.model;
  const previous = await api("POST", "/wix-data/v2/items/query", { dataCollectionId: MODELS, query: { filter: { _id: product.id } }, consistentRead: true });
  if (previous.json.dataItems?.[0]?.data?.modelUrl) return console.log(`    3D model: exists`);

  const presets = m.colorPresets.map((preset) => {
    const choice = product.choices.find((c) => c.name === preset.color) ?? fail(`${product.slug}: no color choice "${preset.color}" in Wix (has ${product.choices.map((c) => c.name).join(", ")})`);
    return { choiceId: choice.choiceId, color: choice.name, zones: preset.zones };
  });
  const parts = m.parts.map((part) => ({ node: part.mesh, zone: part.zone, label: part.label }));

  const media = await upload(join(dir, m.file), `${product.slug}.glb`, "model/gltf-binary");
  if (media.mediaType !== "MODEL3D") fail(`${product.slug}.glb is ${media.mediaType} in Wix Media, expected MODEL3D`);
  if (!media.url) fail(`${product.slug}.glb has no URL in Wix Media`);

  // The browser loads it cross-origin, and it must be exactly our file.
  const served = await fetchRetry(media.url, { headers: { Origin: CORS_ORIGIN } });
  const servedBytes = Buffer.from(await served.arrayBuffer());
  const cors = served.headers.get("access-control-allow-origin");
  const same = createHash("sha256").update(servedBytes).digest("hex") === media.sha256;
  if (!served.ok || !(cors === "*" || cors === CORS_ORIGIN) || !same) fail(`${media.url}: http ${served.status}, cors ${cors}, same file ${same}; the CMS row was not written`);

  const data = { _id: product.id, title: product.name, productId: product.id, modelUrl: media.url, modelFileId: media.id, modelBytes: media.bytes, madeFrom: m.madeFromColor, parts, presets };
  const saved = await call("POST", "/wix-data/v2/bulk/items/save", { dataCollectionId: MODELS, dataItems: [{ id: product.id, data }] });
  if (!saved.results?.[0]?.itemMetadata?.success) fail(`saving the ${MODELS} row failed: ${short(saved)}`);
  console.log(`    3D model: uploaded ${(media.bytes / 1e6).toFixed(2)} MB, ${parts.length} parts, ${presets.length} presets`);
}

// ---- main --------------------------------------------------------------------------------------

async function main() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 24 || (major === 24 && minor < 18)) fail(`Node ${process.versions.node}: the Wix CLI needs 24.18 or newer`);
  if (!existsSync(join(CATALOG, "catalog.json"))) fail(`No catalog at ${CATALOG}. Copy the kix-catalog folder to .seed/kix-catalog, or pass --catalog <path>.`);
  const catalog = readJson(join(CATALOG, "catalog.json"));

  wix();
  let store = await api("POST", "/stores/v3/products/query", { query: { cursorPaging: { limit: 100 } } });
  // A store that was just added is set up for a few minutes first.
  for (let waited = 0; !store.ok && /PROVISIONING/.test(JSON.stringify(store.json)) && waited < 300_000; waited += 15_000) {
    console.log("Wix is still setting up the store, waiting 15 s...");
    await sleep(15_000);
    store = await api("POST", "/stores/v3/products/query", { query: { cursorPaging: { limit: 100 } } });
  }
  if (!store.ok) fail(`Wix Stores doesn't answer (${store.status}: ${short(store.json)}). Add the Wix Stores app in your Wix dashboard, then run this again.`);

  await ensureCollections();
  const categoryIds = await ensureCategories(catalog);

  console.log("Products");
  const folders = readdirSync(join(CATALOG, "products")).filter((f) => existsSync(join(CATALOG, "products", f, "product.json"))).sort();
  const picked = ONLY ? folders.filter((f) => f.replace(/^kix-/, "") === ONLY) : folders;
  if (!picked.length) fail(`No product matches --only ${ONLY}. Products: ${folders.map((f) => f.replace(/^kix-/, "")).join(", ")}`);
  for (const folder of picked) {
    const dir = join(CATALOG, "products", folder);
    const p = readJson(join(dir, "product.json"));
    const product = await ensureProduct(dir, p);
    await addToCategories(product, p.categories, categoryIds);
    await ensureModel(dir, p, product);
  }

  const ours = new Set(folders.map((f) => brandSlug(f)));
  const others = (store.json.products ?? []).filter((x) => !ours.has(x.slug));
  if (others.length) console.log(`\nOther products in the store (Wix samples?), delete them in the dashboard if you don't want them:\n  ${others.map((x) => x.name).join("\n  ")}`);
  console.log(`\nDone: ${picked.length} product${picked.length === 1 ? "" : "s"}. Refresh http://localhost:4321 to see them.`);
}

main().catch((error) => {
  console.error(`\nStopped: ${error.message}`);
  process.exit(1);
});
