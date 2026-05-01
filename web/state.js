(function () {
  const ns = window.ToychainExplorer = window.ToychainExplorer || {};
  const openStateValues = new Set();

  function clearElement(element) {
    element.replaceChildren();
  }

  function createEmpty(message) {
    const empty = document.createElement("div");
    empty.className = "bc-empty";
    empty.textContent = message;
    return empty;
  }

  function formatValueText(value) {
    if (value === null || value === undefined) {
      return "-";
    }

    if (typeof value === "object") {
      return JSON.stringify(value, null, 2);
    }

    return String(value);
  }

  function isCompactValue(value, text) {
    if (value && typeof value === "object") {
      return false;
    }

    return text.length <= 72 && !text.includes("\n");
  }

  function nestedSize(value) {
    if (Array.isArray(value)) {
      return value.length + value.reduce((total, item) => total + nestedSize(item), 0);
    }

    if (value && typeof value === "object") {
      return Object.values(value).reduce((total, item) => total + 1 + nestedSize(item), 0);
    }

    return 0;
  }

  function formatStructuredSummary(value) {
    if (Array.isArray(value)) {
      const nested = value.reduce((total, item) => total + nestedSize(item), 0);
      return `${value.length} item${value.length === 1 ? "" : "s"}${nested ? `, ${value.length + nested} total nested items` : ""}`;
    }

    if (value && typeof value === "object") {
      const keys = Object.keys(value);
      const nested = keys.reduce((total, key) => total + nestedSize(value[key]), 0);
      return `${keys.length} field${keys.length === 1 ? "" : "s"}${nested ? `, ${keys.length + nested} total nested fields/items` : ""}`;
    }

    return String(value);
  }

  function syncStateDisclosure(disclosure, key) {
    const isOpen = openStateValues.has(key);
    disclosure.classList.toggle("is-open", isOpen);
    const valueBlock = disclosure.querySelector("pre");
    if (valueBlock) {
      valueBlock.hidden = !isOpen;
    }
  }

  function ensureDisclosureHandlers(cardEl) {
    if (cardEl.__bcStateDisclosureHandlers) {
      return;
    }

    cardEl.__bcStateDisclosureHandlers = true;
    cardEl.addEventListener("pointerdown", (event) => {
      const button = event.target.closest ? event.target.closest("[data-state-disclosure-key]") : null;
      if (!button || !cardEl.contains(button)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      const key = button.dataset.stateDisclosureKey;
      if (openStateValues.has(key)) {
        openStateValues.delete(key);
      } else {
        openStateValues.add(key);
      }

      const disclosure = button.closest(".bc-disclosure");
      if (disclosure) {
        syncStateDisclosure(disclosure, key);
      }
    }, true);
  }

  function createStateItem(key, value) {
    const item = document.createElement("article");
    item.className = "bc-state-item";

    const label = document.createElement("div");
    label.className = "bc-state-item__label";
    label.textContent = key;

    const text = formatValueText(value);
    const valueEl = document.createElement("div");
    valueEl.className = "bc-state-item__value";

    if (isCompactValue(value, text)) {
      valueEl.textContent = text;
    } else {
      const summaryText = document.createElement("div");
      summaryText.className = "bc-state-item__summary";
      summaryText.textContent = formatStructuredSummary(value);
      valueEl.appendChild(summaryText);

      const disclosure = document.createElement("div");
      disclosure.className = "bc-disclosure bc-disclosure--state";
      disclosure.classList.toggle("is-open", openStateValues.has(key));

      const button = document.createElement("button");
      button.className = "bc-disclosure__summary";
      button.type = "button";
      button.textContent = "Show value";
      button.dataset.stateDisclosureKey = key;
      disclosure.appendChild(button);

      const pre = document.createElement("pre");
      pre.hidden = !openStateValues.has(key);
      pre.textContent = text;
      disclosure.appendChild(pre);
      valueEl.appendChild(disclosure);
    }

    item.append(label, valueEl);
    return item;
  }

  ns.renderStateCard = function renderStateCard(cardEl, detail) {
    ensureDisclosureHandlers(cardEl);

    const titleEl = cardEl.querySelector('[data-role="state-title"]');
    const badgeEl = cardEl.querySelector('[data-role="state-badge"]');
    const countEl = cardEl.querySelector('[data-role="state-count"]');
    const contentEl = cardEl.querySelector('[data-role="state-content"]');

    clearElement(contentEl);

    if (!detail.activeNode) {
      titleEl.textContent = "Latest visible state";
      badgeEl.textContent = "Waiting";
      countEl.textContent = "0 entries";
      contentEl.appendChild(createEmpty("No visible block is available yet, so there is no state card to show."));
      return;
    }

    const node = detail.activeNode;
    const stateVariables = node.stateVariables && typeof node.stateVariables === "object"
      ? node.stateVariables
      : null;

    titleEl.textContent = `State for Block #${node.blockNumber}`;
    badgeEl.textContent = node.stateHash ? ns.formatHash(node.stateHash) : "No state hash";

    if (!stateVariables) {
      countEl.textContent = "0 entries";
      contentEl.appendChild(createEmpty("No serialized state variables were captured for this block."));
      return;
    }

    const keys = Object.keys(stateVariables);
    countEl.textContent = `${keys.length} entr${keys.length === 1 ? "y" : "ies"}`;

    if (!keys.length) {
      contentEl.appendChild(createEmpty("This block state has no public variables to display."));
      return;
    }

    keys.sort().forEach((key) => {
      contentEl.appendChild(createStateItem(key, stateVariables[key]));
    });
  };
}());
