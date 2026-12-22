import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  watch,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { extname, join, sep } from "node:path";
import sharp from "sharp";

// ────────────────────────────────────────
//             Image Profiles
// ────────────────────────────────────────

const output = "public/optimized";
const cache = ".next/cache/responsive-images";
const manifest = "image-manifest.json";
const formats = {
  avif: { quality: 55, effort: 4, chromaSubsampling: "4:4:4" },
  webp: { quality: 82, effort: 4 },
};

function widths(url) {
  return [240, 384, 560, 800, 1200];
}

// ────────────────────────────────────────
//            Variant Storage
// ────────────────────────────────────────

function publish(file, data) {
  const temp = file + "." + process.pid + ".tmp";
  writeFileSync(temp, data);
  renameSync(temp, file);
}

function present(file) {
  return existsSync(file) && statSync(file).size > 0;
}

async function generate() {
  for (const dir of [cache, output]) mkdirSync(dir, { recursive: true });
  const keep = new Set();
  const images = {};
  let encoded = 0;
  let restored = 0;

  async function variant(name, render) {
    const dest = join(output, name);
    const saved = join(cache, name);
    keep.add(name);
    if (!present(dest)) {
      if (present(saved)) {
        copyFileSync(saved, dest);
        restored++;
      } else {
        publish(dest, await render());
        encoded++;
      }
    }
    if (!present(saved)) copyFileSync(dest, saved);
    return "/optimized/" + name;
  }

  for (const root of ["image-sources", "public"]) {
    if (!existsSync(root)) continue;
    for (const file of readdirSync(root, { recursive: true }).sort()) {
      const url = "/" + file.split(sep).join("/");
      if (url.startsWith("/optimized/") || !/\.(avif|webp|png|jpe?g|gif|svg)$/i.test(url)) continue;
      const targets = widths(url);
      if (!targets.length) continue;
      if (images[url]) throw new Error("Duplicate image source " + url);

      const bytes = readFileSync(join(root, file));
      const sourceHash = createHash("sha256").update(bytes);
      const hash = (options) =>
        sourceHash.copy().update(JSON.stringify(options)).digest("hex").slice(0, 24);
      const meta = /\.svg$/i.test(file) ? { format: "svg" } : await sharp(bytes).metadata();
      if (
        meta.format === "svg" ||
        (meta.pages ?? 1) > 1 ||
        meta.format === "gif" ||
        (meta.format === "png" && bytes.includes("acTL"))
      ) {
        if (root === "image-sources") {
          images[url] = { src: await variant(hash(null) + extname(file), () => bytes) };
        }
        continue;
      }

      const limit = meta.orientation >= 5 ? meta.height : meta.width;
      const sizes = [...new Set(targets.map((w) => Math.min(w, limit)))].sort((a, b) => a - b);
      const image = {};
      for (const [format, options] of Object.entries(formats)) {
        const key = hash([sharp.versions, "autoOrient", "lanczos3", format, options]);
        const candidates = [];
        /* Keep two encodes in flight without queuing the entire library. */
        const encode = (width) =>
          variant(key + "-" + width + "." + format, async () => {
            const data = await sharp(bytes)
              .rotate()
              .resize({ width, withoutEnlargement: true })
              .toFormat(format, options)
              .toBuffer();
            if (
              width === limit &&
              meta.format === format &&
              !meta.orientation &&
              bytes.length <= data.length
            ) {
              return bytes;
            }
            return data;
          });
        for (let start = 0; start < sizes.length; start += 2) {
          const batch = sizes.slice(start, start + 2);
          const urls = await Promise.all(batch.map(encode));
          for (const [index, src] of urls.entries()) {
            const width = batch[index];
            candidates.push(src + " " + width + "w");
            if (format === "webp" && (!image.src || width <= 800)) image.src = src;
          }
        }
        image[format] = candidates.join(", ");
      }
      images[url] = image;
    }
  }

  const json = JSON.stringify(images, null, 2) + "\n";
  if (!present(manifest) || readFileSync(manifest, "utf8") !== json) publish(manifest, json);
  if (!present(join(cache, manifest)) || readFileSync(join(cache, manifest), "utf8") !== json) {
    publish(join(cache, manifest), json);
  }

  for (const dir of [output, cache]) {
    for (const name of readdirSync(dir)) {
      if (/^[a-f0-9]{24}(-\d+)?\.(avif|webp|png|jpe?g|gif|svg)$/i.test(name) && !keep.has(name)) {
        unlinkSync(join(dir, name));
      }
    }
  }
  console.log("Images:", keep.size, "files,", encoded, "created,", restored, "restored");
}

// ────────────────────────────────────────
//          Development Watching
// ────────────────────────────────────────

await generate();
if (process.argv[2] === "--dev") {
  mkdirSync("image-sources", { recursive: true });
  let pending;
  let queue = Promise.resolve();
  const watchers = ["image-sources", "public"].map((root) =>
    watch(root, { recursive: true }, (_, file) => {
      if (file?.split(sep)[0] === "optimized") return;
      clearTimeout(pending);
      pending = setTimeout(() => {
        queue = queue.then(generate).catch(console.error);
      }, 150);
    }),
  );
  const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
  const child = spawn(process.execPath, [next, "dev", ...process.argv.slice(3)], {
    stdio: "inherit",
  });
  child.once("exit", (code) => {
    for (const watcher of watchers) watcher.close();
    process.exitCode = code ?? 1;
  });
}
