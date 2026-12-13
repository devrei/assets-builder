import { locales, translate, translateDocument } from "./i18n.js";
import { createGallery } from "./components/gallery.js";
import { createWorkspace } from "./components/workspace.js";
import { createReviewResults } from "./components/review-results.js";

const { invoke } = window.__TAURI__.core;
const $ = (selector) => document.querySelector(selector);
const state = { images: [], filtered: [], shown: 0, results: [], folder: null, prompts: [], history: [], runId: null, runFolder: null, runSize: null, runDraft: null, current: null, rendering: 0, generating: false, reviewing: 0, autoReviewing: false, page: "library", language: "en", theme: "light", palette: "sage", review_mode: "manual", openai_enabled: "false", ollama_model: "", roboflow_model: "", notice: null, keyStatus: { key: "checkingStorage", values: {} }, imageError: null };
const palettes = ["sage", "neutral", "slate"];
let changingOpenAi = false;
let imageView = 0;
let suggestingTags = false;
let savingDetails = false;
let tagStatus = null;
const actionNotices = new Map();
const t = (key, values) => translate(state.language, key, values);
function validateFreeformLength(control) {
  control.setCustomValidity([...control.value].length > 500 ? t("freeformLimit") : "");
}
["#prompt", "#style"].forEach((selector) => $(selector).addEventListener("input", (event) => validateFreeformLength(event.target)));
const { filterImages, renderLibraryText, showMore } = createGallery({ document, state, t, number, invoke, openImage });
const { renderPrompts, renderHistory } = createWorkspace({ document, state, t, number, openImage });
const { renderResults } = createReviewResults({ document, state, t, number, reviewResult, useSuggestedPrompt });

function notice(key, error = false, values = {}, anchor = null) {
  if (anchor) {
    for (const [target] of actionNotices) if (!target.isConnected) actionNotices.delete(target);
    const target = anchor.closest(".actions, label.check") || anchor;
    let entry = actionNotices.get(target);
    if (!entry) {
      const element = document.createElement("div");
      element.className = "action-notice";
      element.setAttribute("role", "status");
      element.setAttribute("aria-live", "polite");
      target.insertAdjacentElement("afterend", element);
      entry = { element };
      actionNotices.set(target, entry);
    }
    Object.assign(entry, { key, error, values });
    renderActionNotice(entry);
    if (error && target.closest(".page")?.hidden) {
      state.notice = { key, error, values, origin: target };
      renderNotice();
    }
    return;
  }
  state.notice = { key, error, values };
  renderNotice();
}

function renderActionNotice(entry) {
  entry.element.textContent = t(entry.key, entry.values);
  entry.element.classList.toggle("error", entry.error);
}

function clearActionNotice(anchor) {
  const target = anchor.closest(".actions, label.check") || anchor;
  const entry = actionNotices.get(target);
  if (entry) {
    entry.element.remove();
    actionNotices.delete(target);
  }
  if (state.notice?.origin === target) {
    state.notice = null;
    $("#notice").hidden = true;
  }
}

function renderNotice() {
  if (!state.notice) return;
  const element = $("#notice");
  element.textContent = t(state.notice.key, state.notice.values);
  element.classList.toggle("error", state.notice.error);
  element.hidden = false;
}

function reportError(error, anchor = null) {
  notice("errorPrefix", true, { detail: String(error) }, anchor);
}

function showPage(name) {
  if (state.page === "image-detail" && name !== state.page && detailsDirty() &&
      !window.confirm(t("discardDetails"))) return false;
  if (name !== "image-detail") $("#roboflow-confirmation").hidden = true;
  if (name !== state.page && state.notice && !state.notice.error) {
    state.notice = null;
    $("#notice").hidden = true;
  }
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

async function loadImages(anchor = null) {
  if (!state.folder) return;
  const folder = state.folder;
  notice("scan", false, {}, anchor);
  try {
    const images = await invoke("list_images");
    if (folder !== state.folder) return;
    state.images = images;
    filterImages();
    renderHistory();
    notice(state.images.length === 1 ? "loadedOne" : "loadedMany", false, { count: number(state.images.length) }, anchor);
  } catch (error) {
    reportError(error, anchor);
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
  clearActionNotice($("#save-details"));
  $("#roboflow-confirmation").hidden = true;
  setTagStatus(null);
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

function useSuggestedPrompt(prompt, source) {
  if (state.folder !== state.runFolder) { notice("chooseRunFolder", true, {}, source); return; }
  if ($("#prompt").value !== state.runDraft.body && !window.confirm(t("replaceDraft"))) return;
  if (!showPage("library")) return;
  $("#saved-prompts").value = "";
  $("#attach-prompt").hidden = true;
  $("#prompt").value = prompt;
  validateFreeformLength($("#prompt"));
  $("#filename-hint").value = state.runDraft.filenameHint;
  const size = state.runSize ? `${state.runSize[0]}x${state.runSize[1]}` : "";
  document.querySelectorAll('input[name="size"]').forEach((input) => { input.checked = input.value === size; });
  $("#prompt").focus();
  notice("suggestionLoaded", false, {}, $("#prompt"));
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
    try { await loadWorkspace(); } catch (error) { reportError(error, $("#review-folder")); }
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

function setTagStatus(key, values = {}) {
  tagStatus = key ? { key, values } : null;
  $("#tag-status").hidden = !tagStatus;
  if (tagStatus) $("#tag-status").textContent = t(tagStatus.key, tagStatus.values);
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
  ["#prompt", "#style"].forEach((selector) => validateFreeformLength($(selector)));
  renderTagModels();
  renderLibraryText();
  renderCreatedDate();
  renderNotice();
  actionNotices.forEach(renderActionNotice);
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
  if (tagStatus) $("#tag-status").textContent = t(tagStatus.key, tagStatus.values);
  renderResults();
}

function renderTagModels() {
  $("#ollama-tag-help").textContent = t("suggestTagsHelp", { model: state.ollama_model });
  $("#roboflow-tag-help").textContent = t("roboflowPrivacy", { model: state.roboflow_model });
  $("#roboflow-confirm-text").textContent = t("roboflowConfirm", { model: state.roboflow_model });
}

for (const provider of ["ollama", "roboflow"]) {
  $(`#${provider}-model-form`).addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $(`#${provider}-model`);
    const button = $(`#save-${provider}-model`);
    const key = `${provider}_model`;
    const value = input.value.trim();
    clearActionNotice(button);
    input.disabled = button.disabled = true;
    try {
      await invoke("save_preference", { key, value });
      state[key] = value;
      input.value = value;
      renderTagModels();
      notice("modelSaved", false, {}, button);
    } catch (error) {
      notice("preferenceFailed", true, { detail: String(error) }, button);
    } finally {
      input.disabled = button.disabled = false;
    }
  });
}

async function changePreference(key, value, control) {
  clearActionNotice(control);
  control.disabled = true;
  try {
    await invoke("save_preference", { key, value });
    state[key] = value;
    renderPreferences();
  } catch (error) {
    control.value = state[key];
    notice("preferenceFailed", true, { detail: String(error) }, control);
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
  clearActionNotice(control);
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
    notice("preferenceFailed", true, { detail: String(error) }, control);
  } finally {
    changingOpenAi = false;
    control.disabled = state.generating || state.reviewing > 0;
  }
});
document.querySelectorAll(".nav").forEach((button) => button.addEventListener("click", () => showPage(button.dataset.page)));
$("#choose-folder").addEventListener("click", async () => {
  clearActionNotice($("#choose-folder"));
  try {
    const folder = await invoke("choose_folder");
    if (folder) {
      state.folder = folder;
      state.prompts = [];
      state.history = [];
      $("#saved-prompts").value = "";
      $("#folder-name").textContent = folder;
      await loadImages($("#choose-folder"));
      await loadWorkspace();
    }
  } catch (error) { reportError(error, $("#choose-folder")); }
});
$("#refresh").addEventListener("click", () => loadImages($("#refresh")));
["#search", "#sort", "#favorites-only"].forEach((selector) => $(selector).addEventListener("input", filterImages));
$("#more").addEventListener("click", showMore);
$("#back-to-library").addEventListener("click", () => showPage("library"));
["#tags", "#favorite"].forEach((selector) => $(selector).addEventListener("input", () => clearActionNotice($("#save-details"))));
$("#tag-provider").addEventListener("change", () => {
  const roboflow = $("#tag-provider").value === "roboflow";
  $("#roboflow-confirmation").hidden = true;
  setTagStatus(null);
  $("#ollama-tag-help").hidden = roboflow;
  $("#roboflow-tag-help").hidden = !roboflow;
});
$("#suggest-tags").addEventListener("click", () => {
  if (suggestingTags || !state.current || state.page !== "image-detail") return;
  const provider = $("#tag-provider").value;
  if (provider === "roboflow") {
    $("#image-error").hidden = true;
    state.imageError = null;
    setTagStatus(null);
    $("#roboflow-image-name").textContent = state.current.name;
    $("#roboflow-confirmation").hidden = false;
    $("#confirm-roboflow").focus();
    return;
  }
  suggestImageTags(provider);
});
$("#cancel-roboflow").addEventListener("click", () => {
  $("#roboflow-confirmation").hidden = true;
  setTagStatus("roboflowNotSent");
  $("#suggest-tags").focus();
});
$("#confirm-roboflow").addEventListener("click", () => {
  if ($("#roboflow-confirmation").hidden || $("#tag-provider").value !== "roboflow" ||
      state.page !== "image-detail" || suggestingTags || !state.current) return;
  $("#roboflow-confirmation").hidden = true;
  suggestImageTags("roboflow");
});
async function suggestImageTags(provider) {
  const image = state.current;
  const view = imageView;
  suggestingTags = true;
  $("#suggest-tags").disabled = true;
  $("#tag-provider").disabled = true;
  $("#suggest-tags").textContent = t("suggestingTags");
  setTagStatus("suggestingTags");
  $("#image-error").hidden = true;
  state.imageError = null;
  try {
    const args = provider === "roboflow" ? { path: image.path, expectedModel: state.roboflow_model } : { path: image.path };
    const suggestions = await invoke(provider === "roboflow" ? "suggest_tags_roboflow" : "suggest_tags", args);
    if (state.page !== "image-detail" || imageView !== view) return;
    const tags = $("#tags").value.split(",").map((tag) => tag.trim()).filter(Boolean);
    const originalCount = tags.length;
    for (const suggestion of suggestions) {
      if (!tags.some((tag) => tag.toLocaleLowerCase() === suggestion.toLocaleLowerCase())) tags.push(suggestion);
    }
    const value = tags.join(", ");
    if (tags.length > 30 || value.length > $("#tags").maxLength) {
      throw new Error(t("suggestTagsTooMany"));
    }
    $("#tags").value = value;
    const added = tags.length - originalCount;
    setTagStatus(added ? "suggestedTagsAdded" : "suggestedTagsNone", { count: number(added) });
  } catch (error) {
    if (state.page === "image-detail" && imageView === view) {
      setTagStatus(null);
      state.imageError = String(error);
      $("#image-error").textContent = t("errorPrefix", { detail: state.imageError });
      $("#image-error").hidden = false;
    }
  } finally {
    suggestingTags = false;
    $("#suggest-tags").disabled = false;
    $("#tag-provider").disabled = false;
    $("#suggest-tags").textContent = t("suggestTags");
  }
}
$("#roboflow-key-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const anchor = $("#save-roboflow-key");
  clearActionNotice(anchor);
  try {
    await invoke("save_roboflow_key", { key: $("#roboflow-key").value });
    $("#roboflow-key").value = "";
    notice("keySaved", false, {}, anchor);
  } catch (error) { reportError(error, anchor); }
});
$("#remove-roboflow-key").addEventListener("click", async () => {
  const anchor = $("#remove-roboflow-key");
  clearActionNotice(anchor);
  try {
    await invoke("remove_roboflow_key");
    notice("keyRemoved", false, {}, anchor);
  } catch (error) { reportError(error, anchor); }
});
$("#image-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (savingDetails || !state.current) return;
  const image = state.current;
  const view = imageView;
  const anchor = $("#save-details");
  clearActionNotice(anchor);
  const enteredTags = $("#tags").value;
  const tags = [...new Set(enteredTags.split(",").map((tag) => tag.trim()).filter(Boolean))];
  const favorite = $("#favorite").checked;
  savingDetails = true;
  anchor.disabled = true;
  try {
    await invoke("update_image", { id: image.id, path: image.path, tags, favorite });
    Object.assign(image, { tags, favorite });
    filterImages();
    if (imageView !== view || state.page !== "image-detail") return;
    const changedDuringSave = $("#tags").value !== enteredTags || $("#favorite").checked !== favorite;
    if ($("#tags").value === enteredTags) $("#tags").value = tags.join(", ");
    state.imageError = null;
    $("#image-error").hidden = true;
    notice(changedDuringSave ? "savedDetailsWithEdits" : "savedDetails", false, {}, anchor);
  } catch (error) {
    if (imageView === view && state.page === "image-detail") reportError(error, anchor);
    else reportError(error);
  } finally {
    savingDetails = false;
    anchor.disabled = false;
  }
});
$("#style-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const anchor = $("#save-style");
  clearActionNotice(anchor);
  try {
    await invoke("save_style", { style: $("#style").value });
    notice("styleSaved", false, {}, anchor);
  } catch (error) { reportError(error, anchor); }
});
$("#key-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const anchor = $("#save-key");
  clearActionNotice(anchor);
  try {
    await invoke("save_key", { key: $("#key").value });
    $("#key").value = "";
    const status = await refreshKeyStatus();
    if (status === true) notice("keySaved", false, {}, anchor);
    else notice(state.keyStatus.key, true, state.keyStatus.values, anchor);
  } catch (error) { reportError(error, anchor); }
});
$("#remove-key").addEventListener("click", async () => {
  const anchor = $("#remove-key");
  clearActionNotice(anchor);
  try {
    await invoke("remove_key");
    const status = await refreshKeyStatus();
    if (status === false) notice("keyRemoved", false, {}, anchor);
    else notice(state.keyStatus.key, true, state.keyStatus.values, anchor);
  } catch (error) { reportError(error, anchor); }
});
$("#saved-prompts").addEventListener("change", () => {
  const prompt = state.prompts.find((item) => item.id === $("#saved-prompts").value);
  if (prompt) {
    $("#prompt").value = prompt.body;
    validateFreeformLength($("#prompt"));
    $("#filename-hint").value = prompt.filename_hint;
    $("#share-prompt").checked = prompt.shared;
    const value = prompt.width && prompt.height ? `${prompt.width}x${prompt.height}` : "";
    document.querySelectorAll('input[name="size"]').forEach((input) => { input.checked = input.value === value; });
  }
  renderPrompts();
});
$("#save-prompt").addEventListener("click", async () => {
  const anchor = $("#save-prompt");
  clearActionNotice(anchor);
  if (!$("#prompt").reportValidity()) return;
  try {
    await invoke("save_prompt", { ...promptValues(), shared: $("#share-prompt").checked });
    await loadWorkspace();
    notice("promptSaved", false, {}, anchor);
  } catch (error) { reportError(error, anchor); }
});
$("#attach-prompt").addEventListener("click", async () => {
  const anchor = $("#attach-prompt");
  clearActionNotice(anchor);
  try {
    await invoke("attach_prompt", { id: $("#saved-prompts").value });
    await loadWorkspace();
    notice("promptAdded", false, {}, anchor);
  } catch (error) { reportError(error, anchor); }
});
$("#count").addEventListener("change", () => {
  $("#generate-button").textContent = t($("#count").value === "1" ? "generateOne" : "generateFive");
});
$("#generate-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (changingOpenAi || state.openai_enabled !== "true" || state.generating || state.reviewing) return;
  const anchor = $("#generate-button");
  clearActionNotice(anchor);
  const selectedPrompt = state.prompts.find((item) => item.id === $("#saved-prompts").value);
  if (selectedPrompt && !selectedPrompt.in_folder) { notice("addPromptFirst", true, {}, anchor); return; }
  if (state.results.some((result) => !result.saved) && !window.confirm(t("discardResults"))) return;
  state.generating = true;
  $("#openai-enabled").disabled = true;
  $("#generate-button").disabled = true;
  $("#choose-folder").disabled = true;
  notice("generating", false, {}, anchor);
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
    clearActionNotice(anchor);
    notice("resultsReady", false, {}, $("#review-folder"));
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
  } catch (error) { reportError(error, anchor); }
  finally {
    state.generating = false;
    $("#openai-enabled").disabled = state.reviewing > 0;
    $("#generate-button").disabled = false;
    $("#choose-folder").disabled = false;
    try { await loadWorkspace(); } catch (error) { reportError(error, anchor); }
  }
});
$("#save-selected").addEventListener("click", async () => {
  const anchor = $("#save-selected");
  clearActionNotice(anchor);
  const selected = [...$("#results").querySelectorAll('input:checked:not(:disabled)')].map((checkbox) => ({ index: Number(checkbox.value), data: state.results[Number(checkbox.value)].data }));
  if (!selected.length) { notice("selectOne", true, {}, anchor); return; }
  $("#save-selected").disabled = true;
  try {
    const count = await invoke("save_images", { runId: state.runId, images: selected, resize: $("#resize-results").checked });
    for (const result of selected) state.results[result.index].saved = true;
    renderResults();
    if (state.folder === state.runFolder) { await loadImages($("#refresh")); await loadWorkspace(); }
    notice(count === 1 ? "savedOne" : "savedMany", false, { count: number(count) }, anchor);
  } catch (error) { reportError(error, anchor); }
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
    state.ollama_model = settings.ollama_model;
    state.roboflow_model = settings.roboflow_model;
    $("#ollama-model").value = state.ollama_model;
    $("#roboflow-model").value = state.roboflow_model;
    $("#style").value = settings.style_guide;
    renderPreferences();
    filterImages();
    if (state.folder) { await loadImages(); await loadWorkspace(); }
    if (!validPreferences) notice("invalidPreference", true);
  } catch (error) { reportError(error); }
  if (state.openai_enabled === "true") await refreshKeyStatus();
}
initialize();
