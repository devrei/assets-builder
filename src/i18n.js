import "./catalog.js";

export const locales = ["en", "es-MX", "tl", "ko", "hi", "zh-CN", "ja"];

export function translate(language, key, values = {}) {
  const message = globalThis.assetsBuilderMessages[language]?.[key];
  if (typeof message !== "string") throw new Error(`Missing translation: ${language}.${key}`);
  return message.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match
  );
}

export function translateDocument(document, language) {
  document.documentElement.lang = language;
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = translate(language, element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.placeholder = translate(language, element.dataset.i18nPlaceholder);
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", translate(language, element.dataset.i18nAria));
  });
}
