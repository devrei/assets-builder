import { selectImages } from "../library.js";

const PAGE_SIZE = 48;

export function createGallery({ document, state, t, number, invoke, openImage }) {
  const $ = (selector) => document.querySelector(selector);

  function filterImages() {
    const sort = $("#sort").value;
    state.filtered = selectImages(state.images, $("#search").value, $("#favorites-only").checked, sort);
    $("#gallery").replaceChildren();
    state.shown = 0;
    state.rendering++;
    renderLibraryText();
    showMore();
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

  return { filterImages, renderLibraryText, showMore };
}
