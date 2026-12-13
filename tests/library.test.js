import test from "node:test";
import assert from "node:assert/strict";
import { selectImages } from "../src/library.js";

const images = [
  { name: "Peach.webp", tags: ["Food", "warm"], favorite: true, created: 100 },
  { name: "Apricot.png", tags: ["Food"], favorite: false, created: 200 },
  { name: "Unknown.jpg", tags: ["Other"], favorite: true, created: null },
];

test("searches filenames and tags with favorites filter", () => {
  assert.deepEqual(selectImages(images, " FOOD ", true, "name").map((image) => image.name), ["Peach.webp"]);
  assert.deepEqual(selectImages(images, "apri", false, "name").map((image) => image.name), ["Apricot.png"]);
});

test("sorts by creation date and puts unavailable dates last", () => {
  assert.deepEqual(selectImages(images, "", false, "newest").map((image) => image.name), ["Apricot.png", "Peach.webp", "Unknown.jpg"]);
  assert.deepEqual(selectImages(images, "", false, "oldest").map((image) => image.name), ["Peach.webp", "Apricot.png", "Unknown.jpg"]);
  assert.deepEqual(images.map((image) => image.name), ["Peach.webp", "Apricot.png", "Unknown.jpg"]);
});
