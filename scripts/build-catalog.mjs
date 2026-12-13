import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const english = JSON.parse(await readFile(new URL("messages.en.json", root), "utf8"));
const translations = JSON.parse(await readFile(new URL("messages.translated.json", root), "utf8"));
const locales = ["es-MX", "tl", "ko", "hi", "zh-CN", "ja"];
const keys = Object.keys(english).sort();
const placeholders = (value) => [...value.matchAll(/\{\w+\}/g)].map((match) => match[0]).sort().join(",");
if (Object.keys(translations).sort().join(",") !== [...locales].sort().join(",")) {
  throw new Error("Translation locales do not match the supported languages.");
}
for (const locale of locales) {
  if (Object.keys(translations[locale]).sort().join(",") !== keys.join(",")) {
    throw new Error(`Translation keys do not match English for ${locale}.`);
  }
  for (const key of keys) {
    const text = translations[locale][key];
    if (typeof text !== "string" || !text.trim() || placeholders(text) !== placeholders(english[key])) {
      throw new Error(`Invalid translation or placeholders for ${locale}.${key}.`);
    }
  }
}
const catalog = `globalThis.assetsBuilderMessages = ${JSON.stringify({ en: english, ...translations }, null, 2).replaceAll("<", "\\u003c")};\n`;
await Promise.all([
  writeFile(new URL("src/catalog.js", root), catalog),
  writeFile(new URL("site/catalog.js", root), catalog),
]);
