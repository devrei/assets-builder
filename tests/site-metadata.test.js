import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

test("public pages have consistent canonical, social, and favicon metadata", async () => {
  const root = "https://devrei.github.io/assets-builder/";
  const titles = new Set();
  const descriptions = new Set();
  for (const [file, canonical] of [
    ["index.html", root],
    ["technology.html", `${root}technology.html`],
    ["faq.html", `${root}faq.html`],
  ]) {
    const html = await readFile(new URL(`../site/${file}`, import.meta.url), "utf8");
    const dom = new JSDOM(html);
    const { document } = dom.window;
    const meta = (selector) => document.querySelector(selector)?.getAttribute("content");
    const title = document.title;
    const description = meta('meta[name="description"]');
    titles.add(title);
    descriptions.add(description);
    assert.ok(title.length > 0 && title.length <= 60, file);
    assert.ok(description.length > 0 && description.length <= 160, file);
    assert.equal(document.querySelector('link[rel="canonical"]').href, canonical);
    assert.equal(meta('meta[property="og:url"]'), canonical);
    assert.equal(meta('meta[property="og:title"]'), title);
    assert.equal(meta('meta[property="og:description"]'), description);
    assert.equal(meta('meta[name="twitter:title"]'), title);
    assert.equal(meta('meta[name="twitter:description"]'), description);
    assert.equal(meta('meta[name="twitter:card"]'), "summary_large_image");
    assert.equal(meta('meta[property="og:image"]'), `${root}social-preview.png`);
    assert.equal(meta('meta[name="twitter:image"]'), `${root}social-preview.png`);
    assert.ok(meta('meta[property="og:image:alt"]'));
    for (const icon of ["favicon.svg", "favicon-32.png", "apple-touch-icon.png"]) {
      assert.ok(document.querySelector(`link[href="${icon}"]`), `${file}: ${icon}`);
      await readFile(new URL(`../site/${icon}`, import.meta.url));
    }
    dom.window.close();
  }
  assert.equal(titles.size, 3);
  assert.equal(descriptions.size, 3);

  const sitemap = await readFile(new URL("../site/sitemap.xml", import.meta.url), "utf8");
  const xml = new JSDOM(sitemap, { contentType: "text/xml" });
  assert.deepEqual([...xml.window.document.querySelectorAll("loc")].map((node) => node.textContent), [
    root, `${root}technology.html`, `${root}faq.html`,
  ]);
  xml.window.close();
});

test("share and icon PNG assets have the declared dimensions", async () => {
  for (const [file, width, height] of [
    ["social-preview.png", 1200, 630],
    ["favicon-32.png", 32, 32],
    ["apple-touch-icon.png", 180, 180],
  ]) {
    const png = await readFile(new URL(`../site/${file}`, import.meta.url));
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", file);
    assert.equal(png.readUInt32BE(16), width, file);
    assert.equal(png.readUInt32BE(20), height, file);
  }
});
