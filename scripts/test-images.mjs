import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";

const cwd = mkdtempSync(join(tmpdir(), "responsive-images-"));
const source = join(cwd, "image-sources");
const output = join(cwd, "public/optimized");
const cache = join(cwd, ".next/cache/responsive-images");
const fixture = join(source, "test space.png");
const manifest = () => JSON.parse(readFileSync(join(cwd, "image-manifest.json"), "utf8"));
const run = () =>
  execFileSync(process.execPath, [resolve("scripts/images.mjs")], { cwd, encoding: "utf8" });
const create = (background) =>
  sharp({ create: { width: 24, height: 12, channels: 4, background } })
    .png()
    .toBuffer();

try {
  mkdirSync(source);
  mkdirSync(join(cwd, "public"));
  writeFileSync(join(cwd, "public/icons.svg"), "<svg><symbol/></svg>");

  run();
  writeFileSync(fixture, await create("#fff9"));
  assert.match(run(), /2 created/);
  const first = manifest()["/test space.png"];
  assert.ok(first.avif && first.webp);
  for (const name of readdirSync(output)) {
    const meta = await sharp(readFileSync(join(output, name))).metadata();
    assert.deepEqual([meta.width, meta.height, meta.hasAlpha], [24, 12, true]);
  }
  assert.match(run(), /0 created, 0 restored/);
  const duplicate = join(source, "duplicate.png");
  writeFileSync(duplicate, readFileSync(fixture));
  assert.match(run(), /0 created, 0 restored/);
  assert.deepEqual(manifest()["/duplicate.png"], first);
  unlinkSync(duplicate);
  assert.match(run(), /0 created, 0 restored/);
  assert.equal(manifest()["/duplicate.png"], undefined);
  const name = readdirSync(output)[0];
  unlinkSync(join(output, name));
  assert.match(run(), /0 created, 1 restored/);
  unlinkSync(join(output, name));
  unlinkSync(join(cache, name));
  assert.match(run(), /1 created, 0 restored/);
  writeFileSync(fixture, await create("#1239"));
  assert.match(run(), /2 created/);
  assert.notEqual(manifest()["/test space.png"].src, first.src);
  assert.ok(!existsSync(join(output, name)));
  unlinkSync(fixture);
  run();
  assert.deepEqual(manifest(), {});
  assert.deepEqual(readdirSync(output), []);
  assert.deepEqual(readdirSync(cache), ["image-manifest.json"]);
  console.log("Image lifecycle passed");
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
