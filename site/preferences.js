globalThis.createAssetsBuilderSitePreferences = (getStorage) => {
  const locales = ["en", "es-MX", "tl", "ko", "hi", "zh-CN", "ja"];
  const themes = ["light", "dark"];
  const state = { language: "en", theme: "light", error: null };

  function load() {
    try {
      const savedLanguage = getStorage().getItem("assets-builder.language");
      const savedTheme = getStorage().getItem("assets-builder.theme");
      if ((savedLanguage !== null && !locales.includes(savedLanguage)) || (savedTheme !== null && !themes.includes(savedTheme))) {
        state.error = { key: "invalidPreference", values: {} };
      }
      if (locales.includes(savedLanguage)) state.language = savedLanguage;
      if (themes.includes(savedTheme)) state.theme = savedTheme;
    } catch (exception) {
      state.error = { key: "preferenceFailed", values: { detail: String(exception) } };
    }
  }

  function save(key, value) {
    state[key] = value;
    try {
      getStorage().setItem(`assets-builder.${key}`, value);
      state.error = null;
    } catch (exception) {
      state.error = { key: "preferenceFailed", values: { detail: String(exception) } };
    }
  }

  return { state, load, save };
};
