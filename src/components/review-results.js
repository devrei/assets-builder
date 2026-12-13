export function createReviewResults({ document, state, t, number, reviewResult, useSuggestedPrompt }) {
  const $ = (selector) => document.querySelector(selector);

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
        use.addEventListener("click", () => useSuggestedPrompt(result.review.revised_prompt, use));
        feedback.append(heading, message, suggested, prompt, use);
      }
      card.append(feedback);
      $("#results").append(card);
    });
  }

  return { renderResults };
}
