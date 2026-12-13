import { locales, translate, translateDocument } from "./i18n.js";
import { createGallery } from "./components/gallery.js";
import { createWorkspace } from "./components/workspace.js";
import { createReviewResults } from "./components/review-results.js";

const { invoke } = window.__TAURI__.core;
const $ = (selector) => document.querySelector(selector);
const state = { images: [], filtered: [], shown: 0, results: [], folder: null, prompts: [], history: [], runId: null, runFolder: null, runSize: null, runDraft: null, current: null, rendering: 0, generating: false, reviewing: 0, autoReviewing: false, page: "library", language: "en", theme: "light", palette: "sage", review_mode: "manual", openai_enabled: "false", notice: null, keyStatus: { key: "checkingStorage", values: {} }, imageError: null };
const palettes = ["sage", "neutral", "slate"];
let changingOpenAi = false;
let imageView = 0;
let suggestingTags = false;
const t = (key, values) => translate(state.language, key, values);
const { filterImages, renderLibraryText, showMore } = createGallery({ document, state, t, number, invoke, openImage });
const { renderPrompts, renderHistory } = createWorkspace({ document, state, t, number, openImage });
const { renderResults } = createReviewResults({ document, state, t, number, reviewResult, useSuggestedPrompt });

function notice(key, error = false, values = {}) {
  state.notice = { key, error, values };
  renderNotice();
}

function renderNotice() {
  if (!state.notice) return;
  const element = $("#notice");
  element.textContent = t(state.notice.key, state.notice.values);
  element.classList.toggle("error", state.notice.error);
  element.hidden = false;
}

function reportError(error) {
  notice("errorPrefix", true, { detail: String(error) });
}

function showPage(name) {
  if (state.page === "image-detail" && name !== state.page && detailsDirty() &&
      !window.confirm(t("discardDetails"))) return false;
  document.querySelectorAll(".page").forEach((page) => { page.hidden = page.id !== name; });
  document.querySelectorAll(".nav").forEach((button) => {
    const active = button.dataset.page === (name === "image-detail" ? "library" : name);
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  state.page = name;
  return true;
}

function detailsDirty() {
  return state.current && ($("#tags").value !== state.current.tags.join(", ") ||
    $("#favorite").checked !== state.current.favorite);
}

async function loadImages() {
  if (!state.folder) return;
  const folder = state.folder;
  notice("scan");
  try {
    const images = await invoke("list_images");
    if (folder !== state.folder) return;
    state.images = images;
    filterImages();
    renderHistory();
    notice(state.images.length === 1 ? "loadedOne" : "loadedMany", false, { count: number(state.images.length) });
  } catch (error) {
    reportError(error);
  }
}

function selectedSize() {
  const value = document.querySelector('input[name="size"]:checked').value;
  return value ? value.split("x").map(Number) : [null, null];
}

function promptValues() {
  const [width, height] = selectedSize();
  return { body: $("#prompt").value, filenameHint: $("#filename-hint").value, width, height };
}

async function loadWorkspace() {
  $("#folder-workspace").hidden = !state.folder || state.openai_enabled !== "true";
  if (!state.folder) return;
  const folder = state.folder;
  const [prompts, history] = await Promise.all([invoke("list_prompts"), invoke("run_history")]);
  if (folder !== state.folder) return;
  state.prompts = prompts;
  state.history = history;
  renderPrompts();
  renderHistory();
}

function number(value) {
  return new Intl.NumberFormat(state.language).format(value);
}

async function openImage(image) {
  imageView++;
  state.current = image;
  $("#image-title").textContent = image.name;
  $("#image-path").textContent = image.path;
  renderCreatedDate();
  $("#image-preview").removeAttribute("src");
  $("#image-preview").alt = image.name;
  $("#tags").value = image.tags.join(", ");
  $("#favorite").checked = image.favorite;
  state.imageError = null;
  $("#image-error").hidden = true;
  showPage("image-detail");
  $("#image-title").focus();
  try {
    const data = await invoke("image_data", { path: image.path });
    if (state.current === image && state.page === "image-detail") $("#image-preview").src = data;
  } catch (error) {
    if (state.current === image && state.page === "image-detail") {
      state.imageError = String(error);
      $("#image-error").textContent = t("errorPrefix", { detail: state.imageError });
      $("#image-error").hidden = false;
    }
  }
}

function renderCreatedDate() {
  if (!state.current) return;
  $("#image-created").textContent = state.current.created === null
    ? t("creationUnknown")
    : t("createdAt", { date: new Date(state.current.created).toLocaleString(state.language) });
}

function useSuggestedPrompt(prompt) {
  if (state.folder !== state.runFolder) { notice("chooseRunFolder", true); return; }
  if ($("#prompt").value !== state.runDraft.body && !window.confirm(t("replaceDraft"))) return;
  if (!showPage("library")) return;
  $("#saved-prompts").value = "";
  $("#attach-prompt").hidden = true;
  $("#prompt").value = prompt;
  $("#filename-hint").value = state.runDraft.filenameHint;
  const size = state.runSize ? `${state.runSize[0]}x${state.runSize[1]}` : "";
  document.querySelectorAll('input[name="size"]').forEach((input) => { input.checked = input.value === size; });
  $("#prompt").focus();
  notice("suggestionLoaded");
}

async function reviewResult(index, refreshHistory) {
  const result = state.results[index];
  if (changingOpenAi || state.openai_enabled !== "true" || !result || result.reviewing || (state.autoReviewing && refreshHistory)) return;
  const runId = state.runId;
  result.reviewing = true;
  result.error = null;
  state.reviewing++;
  $("#openai-enabled").disabled = true;
  $("#generate-button").disabled = true;
  renderResults();
  try {
    result.review = await invoke("review_generated_image", { runId, index, data: result.data, basePrompt: state.runDraft.body });
  } catch (error) {
    result.error = String(error);
  } finally {
    result.reviewing = false;
    state.reviewing--;
    $("#openai-enabled").disabled = state.generating || state.reviewing > 0;
    $("#generate-button").disabled = state.generating || state.reviewing > 0;
    if (state.runId === runId) renderResults();
  }
  if (refreshHistory && state.folder === state.runFolder) {
    try { await loadWorkspace(); } catch (error) { reportError(error); }
  }
}

async function refreshKeyStatus() {
  try {
    const hasKey = await invoke("key_status");
    state.keyStatus = { key: hasKey ? "keyExists" : "keyMissing", values: {} };
    renderKeyStatus();
    return hasKey;
  } catch (error) {
    state.keyStatus = { key: "keyError", values: { detail: String(error) } };
    renderKeyStatus();
    return null;
  }
}

function renderKeyStatus() {
  if (state.keyStatus) $("#key-status").textContent = t(state.keyStatus.key, state.keyStatus.values);
}

function renderPreferences() {
  document.documentElement.dataset.theme = state.theme;
  document.documentElement.dataset.palette = state.palette;
  $("#language").value = state.language;
  $("#theme").value = state.theme;
  $("#palette").value = state.palette;
  $("#review-mode").value = state.review_mode;
  $("#openai-enabled").checked = state.openai_enabled === "true";
  $("#openai-settings").hidden = state.openai_enabled !== "true";
  $('[data-page="review"]').hidden = state.openai_enabled !== "true";
  $("#folder-workspace").hidden = !state.folder || state.openai_enabled !== "true";
  translateDocument(document, state.language);
  renderLibraryText();
  renderCreatedDate();
  renderNotice();
  renderKeyStatus();
  renderPrompts();
  renderHistory();
  if (state.runFolder) $("#review-folder").textContent = t("savingToFolder", { folder: state.runFolder });
  if (state.imageError) $("#image-error").textContent = t("errorPrefix", { detail: state.imageError });
  document.querySelectorAll(".image-card img[data-error]").forEach((image) => {
    image.alt = t("previewError", { detail: image.dataset.error });
  });
  $("#generate-button").textContent = t($("#count").value === "1" ? "generateOne" : "generateFive");
  $("#suggest-tags").textContent = t(suggestingTags ? "suggestingTags" : "suggestTags");
  renderResults();
}

async function changePreference(key, value, control) {
  control.disabled = true;
  try {
    await invoke("save_preference", { key, value });
    state[key] = value;
    renderPreferences();
  } catch (error) {
    control.value = state[key];
    notice("preferenceFailed", true, { detail: String(error) });
  } finally {
    control.disabled = false;
  }
}

$("#language").addEventListener("change", (event) => changePreference("language", event.target.value, event.target));
$("#theme").addEventListener("change", (event) => changePreference("theme", event.target.value, event.target));
$("#palette").addEventListener("change", (event) => changePreference("palette", event.target.value, event.target));
$("#review-mode").addEventListener("change", (event) => changePreference("review_mode", event.target.value, event.target));
$("#openai-enabled").addEventListener("change", async (event) => {
  const control = event.target;
  changingOpenAi = true;
  control.disabled = true;
  try {
    const value = String(control.checked);
    await invoke("save_preference", { key: "openai_enabled", value });
    state.openai_enabled = value;
    renderPreferences();
    if (value === "true") await refreshKeyStatus();
  } catch (error) {
    control.checked = state.openai_enabled === "true";
    notice("preferenceFailed", true, { detail: String(error) });
  } finally {
    changingOpenAi = false;
    control.disabled = state.generating || state.reviewing > 0;
  }
});
document.querySelectorAll(".nav").forEach((button) => button.addEventListener("click", () => showPage(button.dataset.page)));
$("#choose-folder").addEventListener("click", async () => {
  try {
    const folder = await invoke("choose_folder");
    if (folder) {
      state.folder = folder;
      state.prompts = [];
      state.history = [];
      $("#saved-prompts").value = "";
      $("#folder-name").textContent = folder;
      await loadImages();
      await loadWorkspace();
    }
  } catch (error) { reportError(error); }
});
$("#refresh").addEventListener("click", loadImages);
["#search", "#sort", "#favorites-only"].forEach((selector) => $(selector).addEventListener("input", filterImages));
$("#more").addEventListener("click", showMore);
$("#back-to-library").addEventListener("click", () => showPage("library"));
$("#suggest-tags").addEventListener("click", async () => {
  if (suggestingTags || !state.current) return;
  const image = state.current;
  const view = imageView;
  suggestingTags = true;
  $("#suggest-tags").disabled = true;
  $("#suggest-tags").textContent = t("suggestingTags");
  $("#image-error").hidden = true;
  state.imageError = null;
  try {
    const suggestions = await invoke("suggest_tags", { path: image.path });
    if (state.page !== "image-detail" || imageView !== view) return;
    const tags = $("#tags").value.split(",").map((tag) => tag.trim()).filter(Boolean);
    for (const suggestion of suggestions) {
      if (!tags.some((tag) => tag.toLocaleLowerCase() === suggestion.toLocaleLowerCase())) tags.push(suggestion);
    }
    const value = tags.join(", ");
    if (tags.length > 30 || value.length > $("#tags").maxLength) {
      throw new Error(t("suggestTagsTooMany"));
    }
    $("#tags").value = value;
  } catch (error) {
    if (state.page === "image-detail" && imageView === view) {
      state.imageError = String(error);
      $("#image-error").textContent = t("errorPrefix", { detail: state.imageError });
      $("#image-error").hidden = false;
    }
  } finally {
    suggestingTags = false;
    $("#suggest-tags").disabled = false;
    $("#suggest-tags").textContent = t("suggestTags");
  }
});
$("#image-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const tags = [...new Set($("#tags").value.split(",").map((tag) => tag.trim()).filter(Boolean))];
  const favorite = $("#favorite").checked;
  try {
    await invoke("update_image", { id: state.current.id, path: state.current.path, tags, favorite });
    Object.assign(state.current, { tags, favorite });
    $("#tags").value = tags.join(", ");
    state.imageError = null;
    $("#image-error").hidden = true;
    filterImages();
    notice("savedDetails");
  } catch (error) {
    state.imageError = String(error);
    $("#image-error").textContent = t("errorPrefix", { detail: state.imageError });
    $("#image-error").hidden = false;
  }
});
$("#style-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await invoke("save_style", { style: $("#style").value });
    notice("styleSaved");
  } catch (error) { reportError(error); }
});
$("#key-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await invoke("save_key", { key: $("#key").value });
    $("#key").value = "";
    const status = await refreshKeyStatus();
    if (status === true) notice("keySaved");
    else notice(state.keyStatus.key, true, state.keyStatus.values);
  } catch (error) { reportError(error); }
});
$("#remove-key").addEventListener("click", async () => {
  try {
    await invoke("remove_key");
    const status = await refreshKeyStatus();
    if (status === false) notice("keyRemoved");
    else notice(state.keyStatus.key, true, state.keyStatus.values);
  } catch (error) { reportError(error); }
});
$("#saved-prompts").addEventListener("change", () => {
  const prompt = state.prompts.find((item) => item.id === $("#saved-prompts").value);
  if (prompt) {
    $("#prompt").value = prompt.body;
    $("#filename-hint").value = prompt.filename_hint;
    $("#share-prompt").checked = prompt.shared;
    const value = prompt.width && prompt.height ? `${prompt.width}x${prompt.height}` : "";
    document.querySelectorAll('input[name="size"]').forEach((input) => { input.checked = input.value === value; });
  }
  renderPrompts();
});
$("#save-prompt").addEventListener("click", async () => {
  try {
    await invoke("save_prompt", { ...promptValues(), shared: $("#share-prompt").checked });
    await loadWorkspace();
    notice("promptSaved");
  } catch (error) { reportError(error); }
});
$("#attach-prompt").addEventListener("click", async () => {
  try {
    await invoke("attach_prompt", { id: $("#saved-prompts").value });
    await loadWorkspace();
    notice("promptAdded");
  } catch (error) { reportError(error); }
});
$("#count").addEventListener("change", () => {
  $("#generate-button").textContent = t($("#count").value === "1" ? "generateOne" : "generateFive");
});
$("#generate-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (changingOpenAi || state.openai_enabled !== "true" || state.generating || state.reviewing) return;
  const selectedPrompt = state.prompts.find((item) => item.id === $("#saved-prompts").value);
  if (selectedPrompt && !selectedPrompt.in_folder) { notice("addPromptFirst", true); return; }
  if (state.results.some((result) => !result.saved) && !window.confirm(t("discardResults"))) return;
  state.generating = true;
  $("#openai-enabled").disabled = true;
  $("#generate-button").disabled = true;
  $("#choose-folder").disabled = true;
  notice("generating");
  try {
    const values = promptValues();
    const automaticReview = state.review_mode === "automatic";
    const results = await invoke("generate", { prompt: values.body, filenameHint: values.filenameHint, width: values.width, height: values.height, promptId: selectedPrompt?.id || null, count: Number($("#count").value) });
    state.results = results.images.map((data) => ({ data, saved: false, review: null, reviewing: false, error: null }));
    state.runId = results.id;
    state.runFolder = results.folder;
    state.runSize = values.width ? [values.width, values.height] : null;
    state.runDraft = values;
    $("#review-folder").textContent = t("savingToFolder", { folder: state.runFolder });
    $("#resize-option").hidden = !state.runSize;
    $("#resize-results").checked = false;
    renderResults(true);
    showPage("review");
    notice("resultsReady");
    if (automaticReview) {
      state.autoReviewing = true;
      renderResults();
      try {
        for (let index = 0; index < state.results.length; index++) await reviewResult(index, false);
      } finally {
        state.autoReviewing = false;
        renderResults();
      }
    }
  } catch (error) { reportError(error); }
  finally {
    state.generating = false;
    $("#openai-enabled").disabled = state.reviewing > 0;
    $("#generate-button").disabled = false;
    $("#choose-folder").disabled = false;
    try { await loadWorkspace(); } catch (error) { reportError(error); }
  }
});
$("#save-selected").addEventListener("click", async () => {
  const selected = [...$("#results").querySelectorAll('input:checked:not(:disabled)')].map((checkbox) => ({ index: Number(checkbox.value), data: state.results[Number(checkbox.value)].data }));
  if (!selected.length) { notice("selectOne", true); return; }
  $("#save-selected").disabled = true;
  try {
    const count = await invoke("save_images", { runId: state.runId, images: selected, resize: $("#resize-results").checked });
    for (const result of selected) state.results[result.index].saved = true;
    renderResults();
    if (state.folder === state.runFolder) { await loadImages(); await loadWorkspace(); }
    notice(count === 1 ? "savedOne" : "savedMany", false, { count: number(count) });
  } catch (error) { reportError(error); }
  finally { $("#save-selected").disabled = false; }
});
window.addEventListener("beforeunload", (event) => {
  if (state.results.some((result) => !result.saved) || state.generating || state.reviewing || (state.page === "image-detail" && detailsDirty())) event.preventDefault();
});

async function initialize() {
  try {
    const settings = await invoke("settings");
    state.folder = settings.folder;
    const validPreferences = locales.includes(settings.language) && ["light", "dark"].includes(settings.theme) && palettes.includes(settings.palette) && ["manual", "automatic"].includes(settings.review_mode) && ["true", "false"].includes(settings.openai_enabled);
    state.language = locales.includes(settings.language) ? settings.language : "en";
    state.theme = ["light", "dark"].includes(settings.theme) ? settings.theme : "light";
    state.palette = palettes.includes(settings.palette) ? settings.palette : "sage";
    state.review_mode = ["manual", "automatic"].includes(settings.review_mode) ? settings.review_mode : "manual";
    state.openai_enabled = settings.openai_enabled === "true" ? "true" : "false";
    $("#style").value = settings.style_guide;
    renderPreferences();
    filterImages();
    if (state.folder) { await loadImages(); await loadWorkspace(); }
    if (!validPreferences) notice("invalidPreference", true);
  } catch (error) { reportError(error); }
  if (state.openai_enabled === "true") await refreshKeyStatus();
}
initialize();
