import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { locales, translate } from "../src/i18n.js";

test("every interface message and placeholder is available in every language", async () => {
  const expected = globalThis.assetsBuilderMessages.en;
  const sourceEnglish = JSON.parse(await readFile(new URL("../messages.en.json", import.meta.url), "utf8"));
  const sourceTranslations = JSON.parse(await readFile(new URL("../messages.translated.json", import.meta.url), "utf8"));
  assert.deepEqual(expected, sourceEnglish, "rebuild the catalogs after changing English messages");
  for (const [locale, messages] of Object.entries(sourceTranslations)) {
    assert.deepEqual(globalThis.assetsBuilderMessages[locale], messages, `rebuild the ${locale} catalog`);
  }
  for (const locale of locales) {
    const messages = globalThis.assetsBuilderMessages[locale];
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(expected).sort(), locale);
    for (const [key, value] of Object.entries(messages)) {
      assert.ok(value.trim(), `${locale}.${key}`);
      const placeholders = (text) => [...text.matchAll(/\{\w+\}/g)].map((match) => match[0]).sort();
      assert.deepEqual(placeholders(value), placeholders(expected[key]), `${locale}.${key}`);
    }
  }
  for (const name of ["src/index.html", "site/index.html", "site/technology.html", "site/faq.html"]) {
    const html = await readFile(new URL(`../${name}`, import.meta.url), "utf8");
    const dom = new JSDOM(html);
    for (const node of dom.window.document.querySelectorAll("[data-i18n], [data-i18n-placeholder], [data-i18n-aria]")) {
      for (const key of [node.dataset.i18n, node.dataset.i18nPlaceholder, node.dataset.i18nAria].filter(Boolean)) {
        assert.ok(Object.hasOwn(expected, key), `${name}: ${key}`);
      }
    }
    dom.window.close();
  }
  assert.match(translate("ko", "createdAt", { date: "2026" }), /2026/);
});

test("technology and FAQ have separate links and localized page metadata", async () => {
  const catalog = await readFile(new URL("../site/catalog.js", import.meta.url), "utf8");
  const preferences = await readFile(new URL("../site/preferences.js", import.meta.url), "utf8");
  const script = await readFile(new URL("../site/site.js", import.meta.url), "utf8");
  const home = new JSDOM(await readFile(new URL("../site/index.html", import.meta.url), "utf8"));
  for (const path of ["technology.html", "faq.html"]) {
    assert.ok(home.window.document.querySelector(`nav a[href="${path}"]`));
  }
  home.window.close();
  for (const [path, titleKey, descriptionKey] of [
    ["technology.html", "siteTechnology", "siteTechIntro"],
    ["faq.html", "siteFaq", "siteFaqIntro"],
  ]) {
    const html = await readFile(new URL(`../site/${path}`, import.meta.url), "utf8");
    const dom = new JSDOM(html, { url: `https://example.test/${path}`, runScripts: "outside-only" });
    const { window } = dom;
    window.localStorage.setItem("assets-builder.language", "ja");
    window.localStorage.setItem("assets-builder.theme", "dark");
    window.eval(catalog);
    window.eval(preferences);
    window.eval(script);
    assert.equal(window.document.documentElement.lang, "ja");
    assert.equal(window.document.documentElement.dataset.theme, "dark");
    assert.equal(window.document.querySelector("h1").textContent, globalThis.assetsBuilderMessages.ja[titleKey]);
    assert.equal(window.document.title, `Asset Rich — ${globalThis.assetsBuilderMessages.ja[titleKey]}`);
    assert.equal(window.document.querySelector('meta[name="description"]').content, globalThis.assetsBuilderMessages.ja[descriptionKey]);
    assert.equal(window.document.querySelector('nav a[aria-current="page"]').getAttribute("href"), path);
    assert.equal(window.document.querySelector(".brand").getAttribute("href"), "index.html");
    for (const target of ["technology.html", "faq.html"]) {
      assert.ok(window.document.querySelector(`nav a[href="${target}"]`));
    }
    const select = window.document.querySelector("#language");
    select.value = "es-MX";
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.equal(window.document.querySelector("h1").textContent, globalThis.assetsBuilderMessages["es-MX"][titleKey]);
    select.value = "en";
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.equal(window.document.title, window.document.querySelector('meta[property="og:title"]').content);
    assert.equal(window.document.querySelector('meta[name="description"]').content, window.document.querySelector('meta[property="og:description"]').content);
    dom.window.close();
  }
});

test("landing page changes and restores its own language and theme", async () => {
  const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
  const catalog = await readFile(new URL("../site/catalog.js", import.meta.url), "utf8");
  const preferences = await readFile(new URL("../site/preferences.js", import.meta.url), "utf8");
  const script = await readFile(new URL("../site/site.js", import.meta.url), "utf8");
  const appCatalog = await readFile(new URL("../src/catalog.js", import.meta.url), "utf8");
  assert.equal(catalog, appCatalog);
  const dom = new JSDOM(html, { url: "https://example.test/", runScripts: "outside-only" });
  const { window } = dom;
  window.localStorage.setItem("assets-builder.language", "ja");
  window.localStorage.setItem("assets-builder.theme", "dark");
  window.eval(catalog);
  window.eval(preferences);
  window.eval(script);
  assert.equal(window.document.documentElement.lang, "ja");
  assert.equal(window.document.documentElement.dataset.theme, "dark");
  assert.equal(window.document.querySelector("h1").textContent, globalThis.assetsBuilderMessages.ja.siteHeroTitle);
  const select = window.document.querySelector("#language");
  for (const locale of ["es-MX", "tl", "ko", "zh-CN", "ja", "hi"]) {
    select.value = locale;
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.equal(window.document.documentElement.lang, locale);
    assert.equal(window.document.querySelector("h1").textContent, globalThis.assetsBuilderMessages[locale].siteHeroTitle);
    assert.match(window.document.querySelector('[data-i18n="sitePrivacyText"]').textContent, /Roboflow/);
  }
  assert.equal(window.localStorage.getItem("assets-builder.language"), "hi");
  assert.equal(window.document.documentElement.lang, "hi");
  dom.window.close();
});

test("landing page remains usable if browser storage is unavailable", async () => {
  const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
  const catalog = await readFile(new URL("../site/catalog.js", import.meta.url), "utf8");
  const preferences = await readFile(new URL("../site/preferences.js", import.meta.url), "utf8");
  const script = await readFile(new URL("../site/site.js", import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: "https://example.test/", runScripts: "outside-only" });
  const { window } = dom;
  Object.defineProperty(window, "localStorage", { get() { throw new Error("storage denied"); } });
  window.eval(catalog);
  window.eval(preferences);
  window.eval(script);
  const select = window.document.querySelector("#theme");
  select.value = "dark";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(window.document.documentElement.dataset.theme, "dark");
  assert.match(window.document.querySelector("#preference-error").textContent, /Could not save your preference/);
  dom.window.close();
});

test("landing page reports invalid stored preferences and clears the error after saving", async () => {
  const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
  const catalog = await readFile(new URL("../site/catalog.js", import.meta.url), "utf8");
  const preferences = await readFile(new URL("../site/preferences.js", import.meta.url), "utf8");
  const script = await readFile(new URL("../site/site.js", import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: "https://example.test/", runScripts: "outside-only" });
  const { window } = dom;
  window.localStorage.setItem("assets-builder.language", "invalid");
  window.localStorage.setItem("assets-builder.theme", "dark");
  window.eval(catalog);
  window.eval(preferences);
  window.eval(script);
  assert.equal(window.document.documentElement.lang, "en");
  assert.equal(window.document.documentElement.dataset.theme, "dark");
  assert.equal(window.document.querySelector("#preference-error").hidden, false);
  const select = window.document.querySelector("#language");
  select.value = "ja";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(window.localStorage.getItem("assets-builder.language"), "ja");
  assert.equal(window.document.querySelector("#preference-error").hidden, true);
  dom.window.close();
});

test("landing page loads its scripts when opened directly as a file", async () => {
  const dom = await JSDOM.fromFile(fileURLToPath(new URL("../site/index.html", import.meta.url)), {
    resources: "usable",
    runScripts: "dangerously",
  });
  const { window } = dom;
  if (window.document.readyState !== "complete") {
    await new Promise((resolve) => window.addEventListener("load", resolve, { once: true }));
  }
  const select = window.document.querySelector("#theme");
  select.value = "dark";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(window.document.documentElement.dataset.theme, "dark");
  dom.window.close();
});
