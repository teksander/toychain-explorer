(function () {
  const ns = window.ToychainExplorer = window.ToychainExplorer || {};
  const openTransactions = new Set();

  function clearElement(element) {
    element.replaceChildren();
  }

  function createSummaryItem(label, value) {
    const wrapper = document.createElement("div");
    wrapper.className = "bc-detail-stat";

    const labelEl = document.createElement("div");
    labelEl.className = "bc-detail-stat__label";
    labelEl.textContent = label;

    const valueEl = document.createElement("div");
    valueEl.className = "bc-detail-stat__value";
    valueEl.textContent = value;

    wrapper.append(labelEl, valueEl);
    return wrapper;
  }

  function createTransactionMeta(label, value) {
    const item = document.createElement("span");
    item.className = "bc-transaction-card__meta-item";
    item.textContent = `${label}: ${value}`;
    return item;
  }

  function createEmpty(message) {
    const empty = document.createElement("div");
    empty.className = "bc-empty";
    empty.textContent = message;
    return empty;
  }

  function transactionKey(transaction, index) {
    return String(transaction.id || `${index}:${transaction.nonce ?? ""}:${transaction.timestamp ?? ""}`);
  }

  function syncTransactionDisclosure(disclosure, key) {
    const isOpen = openTransactions.has(key);
    disclosure.classList.toggle("is-open", isOpen);
    const dataBlock = disclosure.querySelector(".bc-transaction-card__data");
    if (dataBlock) {
      dataBlock.hidden = !isOpen;
    }
  }

  function ensureDisclosureHandlers(cardEl) {
    if (cardEl.__bcTransactionDisclosureHandlers) {
      return;
    }

    cardEl.__bcTransactionDisclosureHandlers = true;
    cardEl.addEventListener("pointerdown", (event) => {
      const button = event.target.closest ? event.target.closest("[data-tx-disclosure-key]") : null;
      if (!button || !cardEl.contains(button)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      const key = button.dataset.txDisclosureKey;
      if (openTransactions.has(key)) {
        openTransactions.delete(key);
      } else {
        openTransactions.add(key);
      }

      const disclosure = button.closest(".bc-disclosure");
      if (disclosure) {
        syncTransactionDisclosure(disclosure, key);
      }
    }, true);
  }

  function createTransactionCard(transaction, index) {
    const key = transactionKey(transaction, index);
    const card = document.createElement("article");
    card.className = "bc-transaction-card";

    const header = document.createElement("div");
    header.className = "bc-transaction-card__header";

    const title = document.createElement("h4");
    title.className = "bc-transaction-card__title";
    title.textContent = `Tx: ${transaction.id || `#${index + 1}`}`;
    header.appendChild(title);
    card.appendChild(header);

    const summary = document.createElement("p");
    summary.className = "bc-transaction-card__meta";
    summary.append(
      createTransactionMeta("Sender", String(transaction.sender ?? transaction.source ?? "-")),
      createTransactionMeta("Receiver", String(transaction.receiver ?? transaction.destination ?? "-")),
      createTransactionMeta("Timestamp", transaction.timestamp == null ? "-" : ns.formatTime(transaction.timestamp)),
      createTransactionMeta("Nonce", transaction.nonce == null ? "-" : String(transaction.nonce)),
    );
    card.appendChild(summary);

    if (transaction.data && Object.keys(transaction.data).length > 0) {
      const disclosure = document.createElement("div");
      disclosure.className = "bc-disclosure bc-disclosure--transaction";
      disclosure.classList.toggle("is-open", openTransactions.has(key));

      const button = document.createElement("button");
      button.className = "bc-disclosure__summary";
      button.type = "button";
      button.textContent = "Show data";
      button.title = "Show data";
      button.dataset.txDisclosureKey = key;
      disclosure.appendChild(button);

      const dataBlock = document.createElement("pre");
      dataBlock.className = "bc-transaction-card__data";
      dataBlock.hidden = !openTransactions.has(key);
      dataBlock.textContent = JSON.stringify(transaction.data, null, 2);
      disclosure.appendChild(dataBlock);
      card.appendChild(disclosure);
    }

    return card;
  }

  ns.renderBlockCard = function renderBlockCard(cardEl, detail) {
    ensureDisclosureHandlers(cardEl);

    const titleEl = cardEl.querySelector('[data-role="block-title"]');
    const badgeEl = cardEl.querySelector('[data-role="block-badge"]');
    const summaryEl = cardEl.querySelector('[data-role="block-summary"]');
    const txCountEl = cardEl.querySelector('[data-role="block-tx-count"]');
    const txListEl = cardEl.querySelector('[data-role="block-transactions"]');

    clearElement(summaryEl);
    clearElement(txListEl);

    if (!detail.activeNode) {
      titleEl.textContent = "Latest visible block";
      badgeEl.textContent = "Waiting";
      badgeEl.removeAttribute("style");
      txCountEl.textContent = "0 tx";
      txListEl.appendChild(createEmpty("No visible block is available at the current timeline position yet."));
      return;
    }

    const node = detail.activeNode;
    const transactions = Array.isArray(node.transactions) ? node.transactions : [];

    titleEl.textContent = `Block #${node.blockNumber}`;
    badgeEl.textContent = detail.selectionMode === "selected" ? ns.formatHash(node.hash) : "Latest";
    if (detail.activeColor) {
      badgeEl.style.backgroundColor = detail.activeColor.fill;
      badgeEl.style.borderColor = detail.activeColor.stroke;
      badgeEl.style.color = detail.activeColor.stroke;
    } else {
      badgeEl.removeAttribute("style");
    }
    txCountEl.textContent = `${transactions.length} tx`;

    const summaryItems = [
      ["Hash", ns.formatHash(node.hash)],
      ["Parent", ns.formatHash(node.parent)],
      ["Miner", String(node.miner ?? "-")],
      ["Produced at", node.timestamp == null ? "-" : ns.formatTime(node.timestamp)],
      ["First seen", node.firstSeenAt == null ? "-" : ns.formatTime(node.firstSeenAt)],
      ["Accepted by", `${detail.accepted}/${Math.max(detail.totalNodes || 0, 0)}`],
      ["Difficulty", String(node.difficulty ?? "-")],
      ["Total diff", String(node.totalDifficulty ?? "-")],
      ["Nonce", node.nonce == null ? "-" : String(node.nonce)],
      ["Txs root", node.transactionsRoot ? ns.formatHash(node.transactionsRoot) : "-"],
      ["State hash", node.stateHash ? ns.formatHash(node.stateHash) : "-"],
      ["Tx count", String(node.txs ?? transactions.length)],
    ];

    for (const [label, value] of summaryItems) {
      summaryEl.appendChild(createSummaryItem(label, value));
    }

    if (!transactions.length) {
      txListEl.appendChild(createEmpty("This block has no transactions."));
      return;
    }

    transactions.forEach((transaction, index) => {
      txListEl.appendChild(createTransactionCard(transaction, index));
    });
  };
}());
