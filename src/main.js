import { selectImages } from "./library.js";
import { locales, translate, translateDocument } from "./i18n.js";

const { invoke } = window.__TAURI__.core;
const $ = (selector) => document.querySelector(selector);
const state = { images: [], filtered: [], shown: 0, results: [], folder: null, prompts: [], history: [], runId: null, runFolder: null, runSize: null, runDraft: null, current: null, rendering: 0, generating: false, reviewing: 0, autoReviewing: false, page: "library", language: "en", theme: "light", review_mode: "manual", notice: null, keyStatus: { key: "checkingStorage", values: {} }, imageError: null };
const PAGE_SIZE = 48;
const t = (key, values) => translate(state.language, key, values);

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
  $("#folder-workspace").hidden = !state.folder;
  if (!state.folder) return;
  const folder = state.folder;
  const [prompts, history] = await Promise.all([invoke("list_prompts"), invoke("run_history")]);
  if (folder !== state.folder) return;
  state.prompts = prompts;
  state.history = history;
  renderPrompts();
  renderHistory();
}

function renderPrompts() {
  const selected = $("#saved-prompts").value;
  $("#saved-prompts").replaceChildren();
  const initial = document.createElement("option");
  initial.value = "";
  initial.textContent = t("newPrompt");
  $("#saved-prompts").append(initial);
  for (const prompt of state.prompts) {
    const option = document.createElement("option");
    option.value = prompt.id;
    option.textContent = `${prompt.in_folder ? "" : `${t("sharedPrompt")}: `}${prompt.body.slice(0, 100)}`;
    $("#saved-prompts").append(option);
  }
  $("#saved-prompts").value = state.prompts.some((prompt) => prompt.id === selected) ? selected : "";
  const current = state.prompts.find((prompt) => prompt.id === $("#saved-prompts").value);
  $("#attach-prompt").hidden = !current || current.in_folder;
}

function renderHistory() {
  const container = $("#run-history");
  container.replaceChildren();
  if (!state.history.length) {
    const empty = document.createElement("p");
    empty.className = "help";
    empty.textContent = t("historyEmpty");
    container.append(empty);
    return;
  }
  for (const run of state.history) {
    const entry = document.createElement("article");
    entry.className = "history-entry";
    const heading = document.createElement("strong");
    const status = { started: "historyStarted", ready: "historyReady", failed: "historyFailed" }[run.status];
    heading.textContent = `${new Date(run.created_at).toLocaleString(state.language)} · ${t(status)}`;
    const prompt = document.createElement("pre");
    prompt.textContent = run.prompt;
    entry.append(heading, prompt);
    if (run.error) {
      const error = document.createElement("p");
      error.className = "detail-error";
      error.textContent = run.error;
      entry.append(error);
    }
    const assets = document.createElement("div");
    assets.className = "history-images";
    for (const saved of run.images) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary";
      button.textContent = saved.path.split(/[\\/]/).pop();
      button.title = saved.path;
      const image = state.images.find((item) => item.id === saved.image_id && item.path === saved.path);
      if (image) button.addEventListener("click", () => openImage(image));
      else { button.disabled = true; button.title = t("historyMissing", { path: saved.path }); }
      assets.append(button);
    }
    if (!run.images.length) assets.textContent = t("historyNoImages");
    entry.append(assets);
    for (const review of run.reviews) {
      const section = document.createElement("div");
      section.className = "review-feedback";
      const title = document.createElement("h3");
      title.textContent = t("reviewForImage", { count: number(review.result_index + 1) });
      const feedback = document.createElement("p");
      feedback.textContent = review.feedback;
      const revisedTitle = document.createElement("h3");
      revisedTitle.textContent = t("suggestedPrompt");
      const revised = document.createElement("p");
      revised.textContent = review.revised_prompt;
      section.append(title, feedback, revisedTitle, revised);
      entry.append(section);
    }
    container.append(entry);
  }
}

function filterImages() {
  const sort = $("#sort").value;
  state.filtered = selectImages(state.images, $("#search").value, $("#favorites-only").checked, sort);
  $("#gallery").replaceChildren();
  state.shown = 0;
  state.rendering++;
  renderLibraryText();
  showMore();
}

function number(value) {
  return new Intl.NumberFormat(state.language).format(value);
}

function renderLibraryText() {
  const count = state.filtered.length;
  $("#library-count").textContent = t(count === 1 ? "imageCountOne" : "imageCountMany", { count: number(count) }) + ($("#sort").value === "name" ? "" : t("noDateSuffix"));
  $("#empty").hidden = state.filtered.length > 0;
  $("#empty h2").textContent = t(state.folder ? "noImages" : "emptyTitle");
  $("#empty p").textContent = t(state.folder ? "noImagesHelp" : "emptyDesc");
  $("#folder-name").textContent = state.folder || t("folderNone");
  document.querySelectorAll(".card-tags[data-empty='true']").forEach((element) => { element.textContent = t("addTags"); });
}

async function showMore() {
  const render = state.rendering;
  const next = state.filtered.slice(state.shown, state.shown + PAGE_SIZE);
  state.shown += next.length;
  $("#more").hidden = state.shown >= state.filtered.length;
  for (const image of next) {
    if (render !== state.rendering) return;
    const button = document.createElement("button");
    button.className = "image-card";
    button.type = "button";
    const preview = document.createElement("img");
    preview.alt = "";
    preview.loading = "lazy";
    const title = document.createElement("span");
    title.className = "card-title";
    title.textContent = `${image.favorite ? "★ " : ""}${image.name}`;
    const tags = document.createElement("span");
    tags.className = "card-tags";
    tags.dataset.empty = String(image.tags.length === 0);
    tags.textContent = image.tags.join(" · ") || t("addTags");
    button.append(preview, title, tags);
    button.addEventListener("click", () => openImage(image));
    $("#gallery").append(button);
    try {
      preview.src = await invoke("thumbnail_data", { path: image.path });
    } catch (error) {
      preview.dataset.error = String(error);
      preview.alt = t("previewError", { detail: preview.dataset.error });
    }
  }
}

async function openImage(image) {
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

function renderResults(reset = false) {
  const choices = new Map([...$("#results").querySelectorAll('input[type="checkbox"]')].map((input) => [Number(input.value), input.checked]));
  $("#results").replaceChildren();
  $("#review-count").textContent = state.results.length ? String(state.results.length) : "";
  $("#results-empty").hidden = state.results.length > 0;
  $("#save-selected").hidden = !state.results.some((result) => !result.saved);
  state.results.forEach((result, index) => {
    const card = document.createElement("article");
    card.className = "result-card";
    const img = document.createElement("img");
    img.src = `data:image/png;base64,${result.data}`;
    img.alt = t("generatedAlt", { count: number(index + 1) });
    const choice = document.createElement("span");
    choice.dataset.resultIndex = String(index);
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = !result.saved && (reset || (choices.get(index) ?? true));
    checkbox.disabled = result.saved;
    checkbox.value = String(index);
    choice.append(checkbox, document.createTextNode(` ${t("keepImage", { count: number(index + 1) })}`));
    const label = document.createElement("label");
    label.append(img, choice);
    const actions = document.createElement("div");
    actions.className = "review-actions";
    const reviewButton = document.createElement("button");
    reviewButton.type = "button";
    reviewButton.className = "secondary";
    reviewButton.disabled = result.reviewing || state.autoReviewing;
    reviewButton.textContent = t(result.reviewing ? "reviewingImage" : result.review ? "reviewAgain" : "reviewWithAi");
    reviewButton.addEventListener("click", () => reviewResult(index, true));
    actions.append(reviewButton);
    card.append(label, actions);
    const feedback = document.createElement("div");
    feedback.className = "review-feedback";
    feedback.setAttribute("aria-live", "polite");
    if (result.error) {
      const error = document.createElement("p");
      error.className = "detail-error";
      error.textContent = t("errorPrefix", { detail: result.error });
      feedback.append(error);
    }
    if (result.review?.save_error) {
      const error = document.createElement("p");
      error.className = "detail-error";
      error.textContent = t("reviewNotSaved", { detail: result.review.save_error });
      feedback.append(error);
    }
    if (result.review) {
      const heading = document.createElement("h3");
      heading.textContent = t("aiFeedback");
      const message = document.createElement("p");
      message.textContent = result.review.feedback;
      const suggested = document.createElement("h3");
      suggested.textContent = t("suggestedPrompt");
      const prompt = document.createElement("p");
      prompt.textContent = result.review.revised_prompt;
      const use = document.createElement("button");
      use.type = "button";
      use.className = "secondary";
      use.textContent = t("useSuggestedPrompt");
      use.addEventListener("click", () => useSuggestedPrompt(result.review.revised_prompt));
      feedback.append(heading, message, suggested, prompt, use);
    }
    card.append(feedback);
    $("#results").append(card);
  });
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
  if (!result || result.reviewing || (state.autoReviewing && refreshHistory)) return;
  const runId = state.runId;
  result.reviewing = true;
  result.error = null;
  state.reviewing++;
  $("#generate-button").disabled = true;
  renderResults();
  try {
    result.review = await invoke("review_generated_image", { runId, index, data: result.data, basePrompt: state.runDraft.body });
  } catch (error) {
    result.error = String(error);
  } finally {
    result.reviewing = false;
    state.reviewing--;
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
  $("#language").value = state.language;
  $("#theme").value = state.theme;
  $("#review-mode").value = state.review_mode;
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
$("#review-mode").addEventListener("change", (event) => changePreference("review_mode", event.target.value, event.target));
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
  if (state.generating || state.reviewing) return;
  const selectedPrompt = state.prompts.find((item) => item.id === $("#saved-prompts").value);
  if (selectedPrompt && !selectedPrompt.in_folder) { notice("addPromptFirst", true); return; }
  if (state.results.some((result) => !result.saved) && !window.confirm(t("discardResults"))) return;
  state.generating = true;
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
    const validPreferences = locales.includes(settings.language) && ["light", "dark"].includes(settings.theme) && ["manual", "automatic"].includes(settings.review_mode);
    state.language = locales.includes(settings.language) ? settings.language : "en";
    state.theme = ["light", "dark"].includes(settings.theme) ? settings.theme : "light";
    state.review_mode = ["manual", "automatic"].includes(settings.review_mode) ? settings.review_mode : "manual";
    $("#style").value = settings.style_guide;
    renderPreferences();
    filterImages();
    if (state.folder) { await loadImages(); await loadWorkspace(); }
    if (!validPreferences) notice("invalidPreference", true);
  } catch (error) { reportError(error); }
  await refreshKeyStatus();
}
initialize();
