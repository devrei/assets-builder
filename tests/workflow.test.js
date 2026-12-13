import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

test("gallery, tagging, and five-image review workflow", async () => {
  const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: "http://localhost/" });
  const { window } = dom;
  const calls = [];
  let rejectTags = true;
  let rejectPreference = false;
  let rejectKeyStatus = false;
  let keyExists = false;
  const prompts = [];
  const history = [];
  let runCount = 0;
  let failReview = false;
  window.__TAURI__ = { core: { invoke: async (command, args) => {
    calls.push({ command, args });
    switch (command) {
      case "settings": return { folder: null, style_guide: "", language: "en", theme: "light", palette: "sage", review_mode: "manual", openai_enabled: "false" };
      case "key_status":
        if (rejectKeyStatus) throw new Error("credential access denied");
        return keyExists;
      case "save_key": keyExists = true; return null;
      case "remove_key": keyExists = false; return null;
      case "save_preference":
        if (rejectPreference) throw new Error("storage unavailable");
        return null;
      case "choose_folder": return "/images";
      case "list_images": return [{ id: "1e76ab69-71c4-4322-a7f8-084424b6c8c0", path: "/images/apple.png", name: "apple.png", created: 1, tags: [], favorite: false }];
      case "list_prompts": return prompts;
      case "run_history": return history;
      case "save_prompt":
        prompts.push({ id: "prompt-1", body: args.body, filename_hint: args.filenameHint, width: args.width, height: args.height, shared: args.shared, in_folder: true });
        return null;
      case "attach_prompt": prompts.find((prompt) => prompt.id === args.id).in_folder = true; return null;
      case "image_data": return "data:image/png;base64,abc";
      case "thumbnail_data": return "data:image/png;base64,abc";
      case "update_image":
        if (rejectTags) throw new Error("Cannot save tags");
        return null;
      case "generate":
        runCount++;
        history.unshift({ id: `run-${runCount}`, prompt: args.prompt, status: "ready", created_at: 1, images: [], reviews: [] });
        return { id: `run-${runCount}`, folder: "/images", images: ["a", "b", "c", "d", "e"] };
      case "review_generated_image": {
        if (failReview && args.index === 2) throw new Error("review unavailable");
        const review = { feedback: "Looks red", revised_prompt: "A bright red apple", save_error: failReview && args.index === 1 ? "storage unavailable" : null };
        if (!review.save_error) history.find((run) => run.id === args.runId).reviews.push({ result_index: args.index, ...review });
        return review;
      }
      case "save_images": return args.images.length;
      default: throw new Error(`Unexpected command: ${command}`);
    }
  } } };
  let confirmDiscard = false;
  window.confirm = () => confirmDiscard;
  globalThis.window = window;
  globalThis.document = window.document;
  await import("../src/main.js");
  const $ = (selector) => window.document.querySelector(selector);
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise(setImmediate); };
  const submit = (selector) => $(selector).dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));

  await flush();
  assert.equal(window.document.documentElement.dataset.palette, "sage");
  assert.equal($("#openai-enabled").checked, false);
  assert.equal($("#openai-settings").hidden, true);
  assert.equal($('[data-page="review"]').hidden, true);
  assert.equal(calls.some((call) => call.command === "key_status"), false);
  $("#choose-folder").click();
  await flush();
  assert.equal($("#folder-workspace").hidden, true);
  submit("#generate-form");
  await flush();
  assert.equal(calls.some((call) => call.command === "generate"), false);
  rejectPreference = true;
  $("#openai-enabled").click();
  await flush();
  assert.equal($("#openai-enabled").checked, false);
  assert.equal($("#openai-settings").hidden, true);
  assert.match($("#notice").textContent, /storage unavailable/);
  rejectPreference = false;
  $("#openai-enabled").click();
  await flush();
  assert.equal($("#openai-settings").hidden, false);
  assert.equal($('[data-page="review"]').hidden, false);
  assert.equal($("#folder-workspace").hidden, false);
  assert.deepEqual(calls.filter((call) => call.command === "save_preference").at(-1).args, { key: "openai_enabled", value: "true" });
  rejectKeyStatus = true;
  $("#key").value = "test-key";
  submit("#key-form");
  await flush();
  assert.match($("#notice").textContent, /credential access denied/);
  assert.equal($("#notice").classList.contains("error"), true);
  assert.doesNotMatch($("#notice").textContent, /API key saved/);
  assert.equal($("#key").value, "");
  rejectKeyStatus = false;
  $("#remove-key").click();
  await flush();
  assert.match($("#notice").textContent, /API key removed/);
  $("#choose-folder").click();
  await flush();
  assert.equal($(".card-title").textContent, "apple.png");
  assert.equal($("#folder-workspace").hidden, false);
  $(".image-card").click();
  await flush();
  assert.equal($("#image-detail").hidden, false);
  assert.equal($("#library").hidden, true);
  assert.equal($("#image-title").textContent, "apple.png");
  $("#tags").value = "fruit, red";
  $("#language").value = "es-MX";
  $("#language").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  assert.equal(window.document.documentElement.lang, "es-MX");
  assert.equal($("#tags").value, "fruit, red", "language changes preserve unsaved user content");
  $("#theme").value = "dark";
  $("#theme").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  assert.equal(window.document.documentElement.dataset.theme, "dark");
  assert.deepEqual(calls.filter((call) => call.command === "save_preference").map((call) => call.args),
    [{ key: "openai_enabled", value: "true" }, { key: "openai_enabled", value: "true" }, { key: "language", value: "es-MX" }, { key: "theme", value: "dark" }]);
  $("#palette").value = "neutral";
  $("#palette").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  assert.equal(window.document.documentElement.dataset.palette, "neutral");
  assert.equal(window.document.documentElement.dataset.theme, "dark");
  assert.equal($("#tags").value, "fruit, red");
  assert.deepEqual(calls.filter((call) => call.command === "save_preference").at(-1).args,
    { key: "palette", value: "neutral" });
  rejectPreference = true;
  $("#palette").value = "slate";
  $("#palette").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  assert.equal($("#palette").value, "neutral");
  assert.equal(window.document.documentElement.dataset.palette, "neutral");
  assert.match($("#notice").textContent, /storage unavailable/);
  $("#theme").value = "light";
  $("#theme").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  assert.equal($("#theme").value, "dark");
  assert.match($("#notice").textContent, /storage unavailable/);
  rejectPreference = false;
  $("#palette").value = "slate";
  $("#palette").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  assert.equal(window.document.documentElement.dataset.palette, "slate");
  for (const language of ["tl", "ko", "hi", "zh-CN", "ja", "es-MX"]) {
    $("#language").value = language;
    $("#language").dispatchEvent(new window.Event("change", { bubbles: true }));
    await flush();
    assert.equal(window.document.documentElement.lang, language);
    assert.equal(window.document.documentElement.dataset.palette, "slate");
    assert.equal(window.document.documentElement.dataset.theme, "dark");
    assert.equal($("#tags").value, "fruit, red");
    assert.equal($('[data-page="library"]').textContent, globalThis.assetsBuilderMessages[language].library);
  }
  $("#back-to-library").click();
  assert.equal($("#image-detail").hidden, false, "declining preserves unsaved details");
  submit("#image-form");
  await flush();
  assert.equal($("#image-error").hidden, false);
  assert.match($("#image-error").textContent, /Cannot save tags/);
  rejectTags = false;
  submit("#image-form");
  await flush();
  assert.deepEqual(calls.filter((call) => call.command === "update_image").at(-1).args, {
    id: "1e76ab69-71c4-4322-a7f8-084424b6c8c0",
    path: "/images/apple.png",
    tags: ["fruit", "red"],
    favorite: false,
  });
  assert.equal($("#image-detail").hidden, false, "saving stays on the detail page");
  $("#back-to-library").click();
  assert.equal($("#library").hidden, false);
  $("#search").value = "fruit";
  $("#search").dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal($(".card-title").textContent, "apple.png");

  $("#language").value = "en";
  $("#language").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  confirmDiscard = true;
  $("#prompt").value = "A red apple";
  $("#filename-hint").value = "apple-icon.png";
  $('input[name="size"][value="1200x630"]').checked = true;
  $("#share-prompt").checked = true;
  $("#save-prompt").click();
  await flush();
  assert.deepEqual(calls.find((call) => call.command === "save_prompt").args, {
    body: "A red apple", filenameHint: "apple-icon.png", width: 1200, height: 630, shared: true,
  });
  prompts[0].in_folder = false;
  $("#choose-folder").click();
  await flush();
  $("#saved-prompts").value = "prompt-1";
  $("#saved-prompts").dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal($("#attach-prompt").hidden, false);
  submit("#generate-form");
  await flush();
  assert.equal(calls.some((call) => call.command === "generate"), false);
  $("#attach-prompt").click();
  await flush();
  assert.equal($("#attach-prompt").hidden, true);
  $("#count").value = "5";
  submit("#generate-form");
  await flush();
  assert.deepEqual(calls.find((call) => call.command === "generate").args, {
    prompt: "A red apple", filenameHint: "apple-icon.png", width: 1200, height: 630, promptId: "prompt-1", count: 5,
  });
  assert.match($("#run-history").textContent, /A red apple/);
  assert.equal($("#review").hidden, false);
  assert.equal($("#resize-option").hidden, false);
  assert.match($("#review-folder").textContent, /\/images/);
  assert.equal($("#results").querySelectorAll('input[type="checkbox"]').length, 5);
  assert.equal(calls.filter((call) => call.command === "review_generated_image").length, 0, "manual review does not call AI automatically");
  $(".review-actions button").click();
  await flush();
  assert.deepEqual(calls.find((call) => call.command === "review_generated_image").args, {
    runId: "run-1", index: 0, data: "a", basePrompt: "A red apple",
  });
  assert.match($("#results .review-feedback").textContent, /Looks red/);
  assert.match($("#run-history").textContent, /Looks red/);
  $("#results .review-feedback button").click();
  assert.equal($("#library").hidden, false);
  assert.equal($("#prompt").value, "A bright red apple");
  assert.equal(calls.filter((call) => call.command === "generate").length, 1, "using a suggestion does not generate automatically");
  $('[data-page="review"]').click();
  $("#results input").checked = false;
  $("#language").value = "ko";
  $("#language").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  assert.equal($("#results input").checked, false, "language changes preserve review selections");
  assert.equal($("#results").querySelector("[data-result-index]").textContent.trim(), "이미지 1 보관");
  $("#language").value = "en";
  $("#language").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  $("#resize-results").checked = true;
  $("#save-selected").click();
  await flush();
  const save = calls.find((call) => call.command === "save_images").args;
  assert.equal(save.images.length, 4);
  assert.equal(save.runId, "run-1");
  assert.equal(save.resize, true);
  assert.equal($("#results input").checked, false, "an unselected result stays unselected after saving");
  assert.match($("#notice").textContent, /Saved 4 images/);
  $("#review-mode").value = "automatic";
  $("#review-mode").dispatchEvent(new window.Event("change", { bubbles: true }));
  await flush();
  assert.deepEqual(calls.filter((call) => call.command === "save_preference").at(-1).args, { key: "review_mode", value: "automatic" });
  failReview = true;
  $('[data-page="library"]').click();
  submit("#generate-form");
  await flush();
  const autoCalls = calls.filter((call) => call.command === "review_generated_image" && call.args.runId === "run-2");
  assert.equal(autoCalls.length, 5);
  assert.deepEqual(autoCalls.map((call) => call.args.index), [0, 1, 2, 3, 4]);
  assert.match($("#results").textContent, /review unavailable/);
  assert.match($("#results").textContent, /could not be saved to history: storage unavailable/);
  assert.equal($("#results").querySelectorAll(".review-feedback button").length, 4);
  $('[data-page="settings"]').click();
  $("#openai-enabled").click();
  await flush();
  assert.equal($("#folder-workspace").hidden, true);
  assert.equal($('[data-page="review"]').hidden, true);
  $("#openai-enabled").click();
  await flush();
  assert.equal($("#results").querySelectorAll(".review-feedback button").length, 4, "re-enabling preserves session results");
  dom.window.close();
});

test("restores a saved palette and reports an invalid stored palette", async () => {
  const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
  for (const [stored, expected] of [["slate", "slate"], ["invalid", "sage"]]) {
    const dom = new JSDOM(html, { url: "http://localhost/" });
    const { window } = dom;
    window.__TAURI__ = { core: { invoke: async (command) => {
      if (command === "settings") return { folder: null, style_guide: "", language: "en", theme: "dark", palette: stored, review_mode: "manual", openai_enabled: "false" };
      if (command === "key_status") return false;
      throw new Error(`Unexpected command: ${command}`);
    } } };
    globalThis.window = window;
    globalThis.document = window.document;
    await import(`../src/main.js?palette-${stored}`);
    for (let i = 0; i < 10; i++) await new Promise(setImmediate);
    assert.equal(window.document.documentElement.dataset.palette, expected);
    assert.equal(window.document.querySelector("#palette").value, expected);
    assert.equal(window.document.documentElement.dataset.theme, "dark");
    const notice = window.document.querySelector("#notice");
    assert.equal(notice.hidden, stored !== "invalid");
    if (stored === "invalid") assert.equal(notice.classList.contains("error"), true);
    dom.window.close();
  }
});

test("restores OpenAI opt-in", async () => {
  const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: "http://localhost/" });
  const { window } = dom;
  const calls = [];
  window.__TAURI__ = { core: { invoke: async (command) => {
    calls.push(command);
    if (command === "settings") return { folder: null, style_guide: "", language: "en", theme: "light", palette: "sage", review_mode: "manual", openai_enabled: "true" };
    if (command === "key_status") return false;
    throw new Error(`Unexpected command: ${command}`);
  } } };
  globalThis.window = window;
  globalThis.document = window.document;
  await import("../src/main.js?openai-restored");
  for (let i = 0; i < 10; i++) await new Promise(setImmediate);
  assert.equal(window.document.querySelector("#openai-enabled").checked, true);
  assert.equal(window.document.querySelector("#openai-settings").hidden, false);
  assert.ok(calls.includes("key_status"));
  dom.window.close();
});

test("local tag suggestions preserve edits, require saving, and ignore stale results", async () => {
  const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: "http://localhost/" });
  const { window } = dom;
  const calls = [];
  let resolveSuggestion;
  let failSuggestion = false;
  const images = [
    { id: "1", path: "/images/apple.png", name: "apple.png", created: 1, tags: [], favorite: false },
    { id: "2", path: "/images/pear.png", name: "pear.png", created: 1, tags: [], favorite: false },
  ];
  window.__TAURI__ = { core: { invoke: async (command, args) => {
    calls.push({ command, args });
    switch (command) {
      case "settings": return { folder: null, style_guide: "", language: "en", theme: "light", palette: "sage", review_mode: "manual", openai_enabled: "false" };
      case "choose_folder": return "/images";
      case "list_images": return images;
      case "list_prompts": case "run_history": return [];
      case "thumbnail_data": case "image_data": return "data:image/png;base64,abc";
      case "update_image": return null;
      case "suggest_tags":
        if (failSuggestion) throw new Error("Ollama unavailable");
        return new Promise((resolve) => { resolveSuggestion = resolve; });
      default: throw new Error(`Unexpected command: ${command}`);
    }
  } } };
  window.confirm = () => true;
  globalThis.window = window;
  globalThis.document = window.document;
  await import("../src/main.js?tag-suggestions");
  const $ = (selector) => window.document.querySelector(selector);
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise(setImmediate); };
  await flush();
  $("#choose-folder").click();
  await flush();
  window.document.querySelectorAll(".image-card")[0].click();
  await flush();
  $("#tags").value = "fruit";
  $("#suggest-tags").click();
  assert.equal($("#suggest-tags").disabled, true);
  $("#tags").value = "fruit, red";
  resolveSuggestion(["Fruit", "apple"]);
  await flush();
  assert.equal($("#tags").value, "fruit, red, apple");
  assert.equal(calls.some((call) => call.command === "update_image"), false);
  $("#image-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await flush();
  assert.deepEqual(calls.find((call) => call.command === "update_image").args.tags, ["fruit", "red", "apple"]);
  $("#suggest-tags").click();
  $("#back-to-library").click();
  window.document.querySelectorAll(".image-card")[1].click();
  await flush();
  resolveSuggestion(["wrong image"]);
  await flush();
  assert.equal($("#tags").value, "");
  failSuggestion = true;
  $("#suggest-tags").click();
  await flush();
  assert.match($("#image-error").textContent, /Ollama unavailable/);
  assert.equal($("#suggest-tags").disabled, false);
  dom.window.close();
});
