(() => {
  const preferences = globalThis.createAssetsBuilderSitePreferences(() => localStorage);
  const { state } = preferences;
  const language = document.querySelector("#language");
  const theme = document.querySelector("#theme");
  const error = document.querySelector("#preference-error");
  const defaultTitle = document.title;
  const description = document.querySelector('meta[name="description"]');
  const defaultDescription = description.content;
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
    document.title = state.language === "en" ? defaultTitle : `Asset Rich — ${t(document.body.dataset.titleKey || "siteHeroTitle")}`;
    description.content = state.language === "en" ? defaultDescription : t(document.body.dataset.descriptionKey || "siteHeroIntro");
    error.hidden = !state.error;
    if (state.error) error.textContent = t(state.error.key, state.error.values);
  }
  preferences.load();
  function save(key, value) {
    preferences.save(key, value);
    render();
  }
  language.addEventListener("change", () => save("language", language.value));
  theme.addEventListener("change", () => save("theme", theme.value));
  render();
})();
