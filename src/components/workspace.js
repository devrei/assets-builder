export function createWorkspace({ document, state, t, number, openImage }) {
  const $ = (selector) => document.querySelector(selector);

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

  return { renderPrompts, renderHistory };
}
