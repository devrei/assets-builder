import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { translate } from "../src/i18n.js";
import { createGallery } from "../src/components/gallery.js";
import { createWorkspace } from "../src/components/workspace.js";
import { createReviewResults } from "../src/components/review-results.js";

const t = (key, values) => translate("en", key, values);
const number = String;
const flush = () => new Promise(setImmediate);

test("workspace preserves shared prompt selection and links only matching history images", () => {
  const dom = new JSDOM('<select id="saved-prompts"></select><button id="attach-prompt"></button><div id="run-history"></div>');
  const { document } = dom.window;
  const image = { id: "image-1", path: "/images/apple.png" };
  const state = {
    language: "en",
    prompts: [
      { id: "local", body: "Local prompt", in_folder: true },
      { id: "shared", body: "Shared prompt", in_folder: false },
    ],
    images: [image],
    history: [{
      status: "ready", created_at: 0, prompt: "<b>literal prompt</b>", error: null,
      images: [
        { image_id: "image-1", path: "/images/apple.png" },
        { image_id: "image-1", path: "/images/moved.png" },
      ],
      reviews: [{ result_index: 0, feedback: "Clear", revised_prompt: "Try blue" }],
    }],
  };
  let opened;
  const workspace = createWorkspace({ document, state, t, number, openImage: (value) => { opened = value; } });
  workspace.renderPrompts();
  const select = document.querySelector("#saved-prompts");
  select.value = "shared";
  workspace.renderPrompts();
  assert.equal(select.value, "shared");
  assert.equal(document.querySelector("#attach-prompt").hidden, false);
  select.value = "local";
  workspace.renderPrompts();
  assert.equal(document.querySelector("#attach-prompt").hidden, true);

  workspace.renderHistory();
  assert.equal(document.querySelector("pre").textContent, "<b>literal prompt</b>");
  assert.equal(document.querySelector("pre b"), null);
  const buttons = document.querySelectorAll(".history-images button");
  buttons[0].click();
  assert.equal(opened, image);
  assert.equal(buttons[1].disabled, true);
  assert.match(buttons[1].title, /moved\.png/);
  assert.match(document.querySelector(".review-feedback").textContent, /Clear.*Try blue/s);
  dom.window.close();
});

test("gallery pages images and exposes thumbnail failures without losing navigation", async () => {
  const dom = new JSDOM(`
    <select id="sort"><option value="name">Name</option></select>
    <input id="search"><input id="favorites-only" type="checkbox">
    <p id="library-count"></p><div id="gallery"></div>
    <div id="empty"><h2></h2><p></p></div><span id="folder-name"></span><button id="more"></button>
  `);
  const { document } = dom.window;
  const images = Array.from({ length: 49 }, (_, index) => ({
    id: String(index), name: `image-${String(index).padStart(2, "0")}.png`,
    path: `/images/${index}.png`, tags: [], favorite: false, created: null,
  }));
  const state = { images, filtered: [], folder: "/images", shown: 0, rendering: 0 };
  let opened;
  const gallery = createGallery({
    document, state, t, number, openImage: (image) => { opened = image; },
    invoke: async (_command, { path }) => {
      if (path === "/images/0.png") throw new Error("thumbnail unavailable");
      return "data:image/png;base64,abc";
    },
  });
  gallery.filterImages();
  await flush();
  assert.equal(document.querySelectorAll(".image-card").length, 48);
  assert.equal(document.querySelector("#more").hidden, false);
  assert.match(document.querySelector(".image-card img").alt, /thumbnail unavailable/);
  document.querySelector(".image-card").click();
  assert.equal(opened, images[0]);
  await gallery.showMore();
  assert.equal(document.querySelectorAll(".image-card").length, 49);
  assert.equal(document.querySelector("#more").hidden, true);
  dom.window.close();
});

test("gallery does not append stale images after filters change during thumbnail loading", async () => {
  const dom = new JSDOM(`
    <select id="sort"><option value="name">Name</option></select>
    <input id="search"><input id="favorites-only" type="checkbox">
    <p id="library-count"></p><div id="gallery"></div>
    <div id="empty"><h2></h2><p></p></div><span id="folder-name"></span><button id="more"></button>
  `);
  const { document } = dom.window;
  const images = ["apple", "banana"].map((name) => ({ name, path: name, tags: [], favorite: false, created: null }));
  const state = { images, filtered: [], folder: "/images", shown: 0, rendering: 0 };
  let finishApple;
  const gallery = createGallery({
    document, state, t, number, openImage: () => {},
    invoke: (_command, { path }) => path === "apple"
      ? new Promise((resolve) => { finishApple = resolve; })
      : Promise.resolve("data:image/png;base64,abc"),
  });
  gallery.filterImages();
  document.querySelector("#search").value = "banana";
  gallery.filterImages();
  finishApple("data:image/png;base64,abc");
  await flush();
  assert.deepEqual([...document.querySelectorAll(".card-title")].map((node) => node.textContent), ["banana"]);
  dom.window.close();
});

test("review results preserve selection and expose review and suggestion actions", () => {
  const dom = new JSDOM('<span id="review-count"></span><div id="results"></div><div id="results-empty"></div><button id="save-selected"></button>');
  const { document } = dom.window;
  const state = {
    autoReviewing: false,
    results: [
      { data: "abc", saved: false, reviewing: false, review: null, error: null },
      { data: "def", saved: true, reviewing: false, review: null, error: null },
    ],
  };
  let reviewed;
  let suggested;
  const component = createReviewResults({
    document, state, t, number,
    reviewResult: (...args) => { reviewed = args; },
    useSuggestedPrompt: (prompt) => { suggested = prompt; },
  });
  component.renderResults();
  let choices = document.querySelectorAll('#results input[type="checkbox"]');
  choices[0].checked = false;
  assert.equal(choices[1].disabled, true);
  state.results[0].review = { feedback: "Good", revised_prompt: "Try blue", save_error: "disk full" };
  component.renderResults();
  choices = document.querySelectorAll('#results input[type="checkbox"]');
  assert.equal(choices[0].checked, false);
  assert.match(document.querySelector(".review-feedback").textContent, /disk full/);
  document.querySelector(".review-actions button").click();
  assert.deepEqual(reviewed, [0, true]);
  document.querySelector(".review-feedback button").click();
  assert.equal(suggested, "Try blue");
  state.autoReviewing = true;
  component.renderResults();
  assert.equal(document.querySelector(".review-actions button").disabled, true);
  dom.window.close();
});
