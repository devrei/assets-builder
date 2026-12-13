(() => {
  const locales = ["en", "es-MX", "tl", "ko", "hi", "zh-CN", "ja"];
  const themes = ["light", "dark"];
  const state = { language: "en", theme: "light", error: null };
  const language = document.querySelector("#language");
  const theme = document.querySelector("#theme");
  const error = document.querySelector("#preference-error");
  const t = (key, values = {}) => {
    const text = globalThis.assetsBuilderMessages[state.language]?.[key];
    if (typeof text !== "string") throw new Error(`Missing translation: ${state.language}.${key}`);
    return text.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match
    );
  };
  function render() {
    document.documentElement.lang = state.language;
    document.documentElement.dataset.theme = state.theme;
    language.value = state.language;
    theme.value = state.theme;
    document.querySelectorAll("[data-i18n]").forEach((element) => { element.textContent = t(element.dataset.i18n); });
    document.querySelectorAll("[data-i18n-aria]").forEach((element) => { element.setAttribute("aria-label", t(element.dataset.i18nAria)); });
    document.title = `Assets Builder — ${t("siteHeroTitle")}`;
    document.querySelector('meta[name="description"]').content = t("siteHeroIntro");
    error.hidden = !state.error;
    if (state.error) error.textContent = t(state.error.key, state.error.values);
  }
  try {
    const savedLanguage = localStorage.getItem("assets-builder.language");
    const savedTheme = localStorage.getItem("assets-builder.theme");
    if ((savedLanguage !== null && !locales.includes(savedLanguage)) || (savedTheme !== null && !themes.includes(savedTheme))) {
      state.error = { key: "invalidPreference", values: {} };
    }
    if (locales.includes(savedLanguage)) state.language = savedLanguage;
    if (themes.includes(savedTheme)) state.theme = savedTheme;
  } catch (exception) {
    state.error = { key: "preferenceFailed", values: { detail: String(exception) } };
  }
  function save(key, value) {
    state[key] = value;
    try {
      localStorage.setItem(`assets-builder.${key}`, value);
      state.error = null;
    } catch (exception) {
      state.error = { key: "preferenceFailed", values: { detail: String(exception) } };
    }
    render();
  }
  language.addEventListener("change", () => save("language", language.value));
  theme.addEventListener("change", () => save("theme", theme.value));
  render();
})();
