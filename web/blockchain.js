(function () {
  const ns = window.ToychainExplorer = window.ToychainExplorer || {};

  ns.clamp = ns.clamp || function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  };

  ns.formatTime = ns.formatTime || function formatTime(value) {
    const numeric = Number(value || 0);
    if (Math.abs(numeric - Math.round(numeric)) < 0.001) {
      return String(Math.round(numeric));
    }
    return numeric.toFixed(2);
  };

  ns.formatHash = ns.formatHash || function formatHash(value) {
    if (value === null || value === undefined) {
      return "None";
    }

    const normalized = String(value).replace(/^0x/i, "");
    return `0x${normalized.slice(0, 5)}`;
  };

  ns.createBlockchainCard = function createBlockchainCard(root, options = {}) {
    const svgNs = "http://www.w3.org/2000/svg";
    const stage = root.querySelector('[data-role="stage"]');
    const stageWrap = root.querySelector('.bc-stage-wrap');
    const visualsEl = root.querySelector('.bc-visuals');
    const axisEl = root.querySelector('[data-role="axis"]');
    const slider = root.querySelector('[data-role="slider"]');
    const nodesValue = root.querySelector('[data-role="nodes"]');
    const blocksValue = root.querySelector('[data-role="blocks"]');
    const txValue = root.querySelector('[data-role="transactions"]');
    const endValue = root.querySelector('[data-role="end-time"]');
    const modeBadge = root.querySelector('[data-role="mode-badge"]');
    const tooltipEl = root.querySelector('[data-role="tooltip"]');
    const toggleBtn = root.querySelector('[data-action="toggle"]');
    const restartBtn = root.querySelector('[data-action="restart"]');

    let data = {
      meta: {
        startTime: 0,
        maxTime: 0,
        sliderStep: 1,
        totalNodes: 0,
        totalTransactions: 0,
        blockCount: 0,
        stageAspectRatio: 16 / 9,
      },
      nodes: [],
      events: [],
      axisTicks: [],
    };
    let nodesByHash = new Map();

    const uiState = {
      hoveredHash: null,
      pointerClientX: null,
      pointerClientY: null,
    };

    function svgEl(name) {
      return document.createElementNS(svgNs, name);
    }

    function hashKey(value) {
      return String(value ?? "");
    }

    function hashCode(value) {
      let hash = 0;
      for (const char of String(value || "")) {
        hash = ((hash << 5) - hash) + char.charCodeAt(0);
        hash |= 0;
      }
      return Math.abs(hash);
    }

    function buildFrame(targetTime) {
      const visible = new Set();
      const acceptance = new Map();
      const levelEnteredAt = new Map();
      let visibleTransactions = 0;
      const txByHash = new Map();

      for (const node of data.nodes) {
        if (node.isPlaceholder) {
          visible.add(hashKey(node.hash));
        }
      }

      for (const event of data.events) {
        if (event.time > targetTime) {
          break;
        }

        const eventHash = hashKey(event.hash);
        if (event.type === "produce") {
          visible.add(eventHash);
          if (!levelEnteredAt.has(eventHash)) {
            levelEnteredAt.set(eventHash, event.time);
          }
          if (!txByHash.has(eventHash)) {
            const node = nodesByHash.get(eventHash);
            if (node) {
              txByHash.set(eventHash, node.txs);
              visibleTransactions += node.txs;
            }
          }
        } else if (event.type === "adopt") {
          visible.add(eventHash);
          const observers = acceptance.get(eventHash) || new Set();
          const previousSize = observers.size;
          observers.add(event.observer);
          acceptance.set(eventHash, observers);
          if (observers.size !== previousSize) {
            levelEnteredAt.set(eventHash, event.time);
          }
        }
      }

      return {
        visible,
        acceptance,
        levelEnteredAt,
        visibleTransactions,
      };
    }

    function acceptanceCount(frame, hash) {
      return frame.acceptance.get(hashKey(hash))?.size || 0;
    }

    function adoptionLevel(node, frame) {
      if (node.isPlaceholder) {
        return Math.max(data.meta.adoptionScaleNodes, 1);
      }

      const maxLevel = Math.max(data.meta.adoptionScaleNodes, 1);
      return ns.clamp(Math.max(acceptanceCount(frame, node.hash), 1), 1, maxLevel);
    }

    function levelEntryTime(frame, hash) {
      return frame.levelEnteredAt.get(hashKey(hash)) ?? Number.NEGATIVE_INFINITY;
    }

    function stackGroupKey(node, frame) {
      return `${node.blockNumber}:${adoptionLevel(node, frame)}`;
    }

    function compareStackMembers(left, right, frame) {
      const leftEntryTime = levelEntryTime(frame, left.hash);
      const rightEntryTime = levelEntryTime(frame, right.hash);
      if (leftEntryTime !== rightEntryTime) {
        return leftEntryTime - rightEntryTime;
      }

      const leftTimestamp = Number(left.timestamp || 0);
      const rightTimestamp = Number(right.timestamp || 0);
      if (leftTimestamp !== rightTimestamp) {
        return leftTimestamp - rightTimestamp;
      }

      const leftIndex = Number(left.renderIndex || 0);
      const rightIndex = Number(right.renderIndex || 0);
      if (leftIndex !== rightIndex) {
        return leftIndex - rightIndex;
      }

      return left.hash.localeCompare(right.hash);
    }

    function yForNode(node, frame) {
      if (node.isPlaceholder) {
        return data.meta.mainchainY;
      }

      const level = adoptionLevel(node, frame);
      return data.meta.acceptanceSlotY[level] ?? data.meta.mainchainY;
    }

    function computeOffsets(frame) {
      const groups = new Map();

      for (const node of data.nodes) {
        if (node.isPlaceholder || !frame.visible.has(hashKey(node.hash))) {
          continue;
        }

        const key = `${node.blockNumber}:${adoptionLevel(node, frame)}`;
        const group = groups.get(key) || [];
        group.push(node);
        groups.set(key, group);
      }

      const offsets = new Map();
      for (const group of groups.values()) {
        if (group.length === 1) {
          offsets.set(hashKey(group[0].hash), 0);
          continue;
        }

        group.sort((left, right) => compareStackMembers(left, right, frame));
        const center = (group.length - 1) / 2;
        group.forEach((node, index) => {
          offsets.set(hashKey(node.hash), (index - center) * data.meta.collisionStep);
        });
      }

      return offsets;
    }

    function colorForNode(node, frame) {
      if (node.isPlaceholder) {
        return { fill: "#dde5de", stroke: "#7b8d80" };
      }

      const accepted = adoptionLevel(node, frame);
      const ratio = Math.max(0, Math.min(accepted / Math.max(data.meta.totalNodes || 1, 1), 1));
      const hue = hashCode(node.miner) % 360;
      return {
        fill: `hsl(${hue} 62% ${86 - (ratio * 28)}%)`,
        stroke: `hsl(${hue} 58% ${34 - (ratio * 8)}%)`,
      };
    }

    function hideTooltip() {
      tooltipEl.classList.remove("is-visible");
      tooltipEl.setAttribute("aria-hidden", "true");
    }

    function moveTooltip(clientX, clientY) {
      const wrapRect = stageWrap.getBoundingClientRect();
      const tooltipRect = tooltipEl.getBoundingClientRect();
      const offset = 14;
      const minX = 8;
      const minY = 8;
      const maxX = Math.max(minX, wrapRect.width - tooltipRect.width - 8);
      const maxY = Math.max(minY, wrapRect.height - tooltipRect.height - 8);
      const left = ns.clamp((clientX - wrapRect.left) + offset, minX, maxX);
      const top = ns.clamp((clientY - wrapRect.top) + offset, minY, maxY);

      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `${top}px`;
    }

    function formatTooltipContent(content) {
      return String(content || "").replace(/\\n/g, "\n").replace(/\/n/g, "\n");
    }

    function tooltipContentForNode(node, frame) {
      const accepted = adoptionLevel(node, frame);
      return [
        node.isPlaceholder ? "Genesis anchor" : `Block #${node.blockNumber}`,
        `Hash: ${ns.formatHash(node.hash)}`,
        `Parent: ${ns.formatHash(node.parent)}`,
        `Miner: ${node.miner}`,
        `Produced at: ${node.timestamp ?? "-"}`,
        `Txs: ${node.txs}`,
        `Difficulty: ${node.difficulty}`,
        `Total diff: ${node.totalDifficulty}`,
        `Accepted by ${accepted}/${Math.max(data.meta.totalNodes, 0)} publishing nodes`,
      ].join("\n");
    }

    function showTooltip(content, clientX, clientY) {
      tooltipEl.textContent = formatTooltipContent(content);
      tooltipEl.classList.add("is-visible");
      tooltipEl.setAttribute("aria-hidden", "false");
      moveTooltip(clientX, clientY);
    }

    function clearHoveredBlock() {
      uiState.hoveredHash = null;
      uiState.pointerClientX = null;
      uiState.pointerClientY = null;
      hideTooltip();
    }

    function selectNode(node) {
      if (!node || node.isPlaceholder) {
        return;
      }

      if (typeof options.onBlockClick === "function") {
        options.onBlockClick(node.hash, node);
      }
    }

    function syncAxis() {
      axisEl.replaceChildren();
      const stageWidth = Math.max(Number(data.meta.stageWidth || 1), 1);

      for (const tick of data.axisTicks || []) {
        const tickEl = document.createElement("div");
        tickEl.className = "bc-axis__tick";
        tickEl.style.left = `${(Number(tick.x || 0) / stageWidth) * 100}%`;

        const valueEl = document.createElement("span");
        valueEl.className = "bc-axis__value";
        valueEl.textContent = String(tick.height);
        tickEl.appendChild(valueEl);
        axisEl.appendChild(tickEl);
      }
    }

    function syncLaneMarkers() {
      const stageHeight = Math.max(Number(data.meta.stageHeight || 1), 1);
      visualsEl.style.setProperty("--bc-top-lane", `${(Number(data.meta.topAdoptionY || 0) / stageHeight) * 100}%`);
      visualsEl.style.setProperty("--bc-bottom-lane", `${(Number(data.meta.mainchainY || 0) / stageHeight) * 100}%`);
    }

    function latestVisibleRealNode(frame) {
      const visibleRealNodes = data.nodes
        .filter((node) => !node.isPlaceholder && frame.visible.has(hashKey(node.hash)))
        .sort((left, right) => {
          if (left.blockNumber !== right.blockNumber) {
            return left.blockNumber - right.blockNumber;
          }
          const leftAccepted = adoptionLevel(left, frame);
          const rightAccepted = adoptionLevel(right, frame);
          if (leftAccepted !== rightAccepted) {
            return leftAccepted - rightAccepted;
          }
          const leftTimestamp = Number(left.timestamp || 0);
          const rightTimestamp = Number(right.timestamp || 0);
          if (leftTimestamp !== rightTimestamp) {
            return leftTimestamp - rightTimestamp;
          }
          const leftIndex = Number(left.renderIndex || 0);
          const rightIndex = Number(right.renderIndex || 0);
          if (leftIndex !== rightIndex) {
            return leftIndex - rightIndex;
          }
          return left.hash.localeCompare(right.hash);
        });

      return visibleRealNodes[visibleRealNodes.length - 1] || null;
    }

    function resolveActiveDetail(frame, preferredHash) {
      const latestNode = latestVisibleRealNode(frame);
      let activeNode = null;
      let selectionMode = "latest";

      if (preferredHash) {
        const preferredNode = nodesByHash.get(hashKey(preferredHash));
        if (preferredNode && !preferredNode.isPlaceholder && frame.visible.has(hashKey(preferredNode.hash))) {
          activeNode = preferredNode;
          selectionMode = "selected";
        }
      }

      if (!activeNode) {
        activeNode = latestNode;
      }

      const accepted = activeNode ? adoptionLevel(activeNode, frame) : 0;
      return {
        activeHash: activeNode ? activeNode.hash : null,
        activeNode,
        activeColor: activeNode ? colorForNode(activeNode, frame) : null,
        accepted,
        totalNodes: data.meta.totalNodes,
        selectionMode,
      };
    }

    function drawScene(frame, selectedHash, viewState) {
      stage.replaceChildren();

      const offsets = computeOffsets(frame);
      const positionByHash = new Map();
      const tooltipByHash = new Map();
      const visibleNodes = data.nodes.filter((node) => frame.visible.has(hashKey(node.hash)));
      const orderedVisibleNodes = [...visibleNodes].sort((left, right) => {
        const leftGroupKey = stackGroupKey(left, frame);
        const rightGroupKey = stackGroupKey(right, frame);
        if (leftGroupKey === rightGroupKey) {
          return compareStackMembers(left, right, frame);
        }
        return Number(left.renderIndex || 0) - Number(right.renderIndex || 0);
      });
      const stageWidth = data.meta.stageWidth;
      const stageHeight = data.meta.stageHeight;
      const gridTop = Math.max(data.meta.plotTop - 4, 2);
      const gridBottom = Math.min(stageHeight - 1, data.meta.mainchainY + data.meta.corridorHalfHeight);

      const gridLayer = svgEl("g");
      const linkLayer = svgEl("g");
      const nodeLayer = svgEl("g");
      stage.append(gridLayer, linkLayer, nodeLayer);

      const background = svgEl("rect");
      background.setAttribute("x", "0");
      background.setAttribute("y", "0");
      background.setAttribute("width", String(stageWidth));
      background.setAttribute("height", String(stageHeight));
      background.setAttribute("fill", "transparent");
      gridLayer.appendChild(background);

      function addCorridor(centerY) {
        const corridor = svgEl("rect");
        corridor.setAttribute("x", "0");
        corridor.setAttribute("y", String(centerY - data.meta.corridorHalfHeight));
        corridor.setAttribute("width", String(stageWidth));
        corridor.setAttribute("height", String(data.meta.corridorHalfHeight * 2));
        corridor.setAttribute("fill", "rgba(29, 106, 69, 0.08)");
        corridor.setAttribute("stroke", "rgba(29, 106, 69, 0.18)");
        gridLayer.appendChild(corridor);
      }

      addCorridor(data.meta.topAdoptionY);
      addCorridor(data.meta.mainchainY);

      for (const tick of data.axisTicks) {
        const line = svgEl("line");
        line.setAttribute("x1", String(tick.x));
        line.setAttribute("y1", String(gridTop));
        line.setAttribute("x2", String(tick.x));
        line.setAttribute("y2", String(gridBottom));
        line.setAttribute("stroke", "rgba(79, 106, 87, 0.16)");
        line.setAttribute("stroke-width", "0.35");
        gridLayer.appendChild(line);
      }

      visibleNodes.forEach((node) => {
        const yValue = yForNode(node, frame);
        const xValue = node.x + (offsets.get(hashKey(node.hash)) || 0);
        positionByHash.set(hashKey(node.hash), { x: xValue, y: yValue, width: node.width, height: node.height });
      });

      visibleNodes.forEach((node) => {
        const parentHash = hashKey(node.parent);
        if (!node.parent || !positionByHash.has(parentHash)) {
          return;
        }

        const parentPos = positionByHash.get(parentHash);
        const childPos = positionByHash.get(hashKey(node.hash));
        const link = svgEl("path");
        const startX = parentPos.x + (parentPos.width * 0.28);
        const endX = childPos.x - (childPos.width * 0.28);
        const midX = (startX + endX) / 2;
        const path = `M ${startX.toFixed(3)} ${parentPos.y.toFixed(3)} C ${midX.toFixed(3)} ${parentPos.y.toFixed(3)}, ${midX.toFixed(3)} ${childPos.y.toFixed(3)}, ${endX.toFixed(3)} ${childPos.y.toFixed(3)}`;
        link.setAttribute("d", path);
        link.setAttribute("fill", "none");
        link.setAttribute("stroke", "rgba(28, 49, 38, 0.20)");
        link.setAttribute("stroke-width", "0.45");
        linkLayer.appendChild(link);
      });

      orderedVisibleNodes.forEach((node) => {
        const position = positionByHash.get(hashKey(node.hash));
        const palette = colorForNode(node, frame);
        const group = svgEl("g");
        tooltipByHash.set(hashKey(node.hash), tooltipContentForNode(node, frame));

        const rect = svgEl("rect");
        rect.setAttribute("x", String(position.x - (position.width / 2)));
        rect.setAttribute("y", String(position.y - (position.height / 2)));
        rect.setAttribute("width", String(position.width));
        rect.setAttribute("height", String(position.height));
        rect.setAttribute("rx", "1.5");
        rect.setAttribute("fill", palette.fill);
        rect.setAttribute("stroke", hashKey(node.hash) === hashKey(selectedHash) ? "#143629" : palette.stroke);
        rect.setAttribute("stroke-width", hashKey(node.hash) === hashKey(selectedHash) ? "0.9" : "0.35");
        group.appendChild(rect);
        group.style.cursor = node.isPlaceholder ? "default" : "pointer";
        group.setAttribute("data-block-hash", hashKey(node.hash));
        group.addEventListener("pointerup", (event) => {
          event.preventDefault();
          event.stopPropagation();
          selectNode(node);
        });
        nodeLayer.appendChild(group);
      });

      if (
        uiState.hoveredHash &&
        tooltipByHash.has(uiState.hoveredHash) &&
        uiState.pointerClientX !== null &&
        uiState.pointerClientY !== null
      ) {
        showTooltip(
          tooltipByHash.get(uiState.hoveredHash),
          uiState.pointerClientX,
          uiState.pointerClientY,
        );
      } else {
        hideTooltip();
      }

      const visibleRealBlocks = visibleNodes.filter((node) => !node.isPlaceholder).length;
      nodesValue.textContent = String(data.meta.totalNodes);
      blocksValue.textContent = `${visibleRealBlocks} / ${data.meta.blockCount}`;
      txValue.textContent = `${frame.visibleTransactions} / ${data.meta.totalTransactions}`;

      slider.min = String(data.meta.startTime);
      slider.max = String(Math.max(data.meta.maxTime, data.meta.startTime));
      slider.step = String(data.meta.sliderStep || 1);
      slider.value = String(ns.clamp(viewState.currentTime, data.meta.startTime, data.meta.maxTime));
      endValue.textContent = ns.formatTime(viewState.currentTime);
      toggleBtn.textContent = viewState.playing ? "Pause" : "Play";
      stage.style.aspectRatio = String(data.meta.stageAspectRatio || (data.meta.stageWidth / data.meta.stageHeight));
      modeBadge.textContent = options.liveEndpoint ? "Live server" : "Static snapshot";
    }

    function render(viewState) {
      const frame = buildFrame(viewState.currentTime);
      const detail = resolveActiveDetail(frame, viewState.preferredHash);
      drawScene(frame, detail.activeHash, viewState);
      return Object.assign({ currentTime: viewState.currentTime, frame }, detail);
    }

    function setData(nextData) {
      data = nextData;
      nodesByHash = new Map((data.nodes || []).map((node) => [hashKey(node.hash), node]));
      syncAxis();
      syncLaneMarkers();
    }

    toggleBtn.addEventListener("click", () => {
      if (typeof options.onToggle === "function") {
        options.onToggle();
      }
    });

    restartBtn.addEventListener("click", () => {
      if (typeof options.onRestart === "function") {
        options.onRestart();
      }
    });

    slider.addEventListener("input", () => {
      if (typeof options.onTimeInput === "function") {
        options.onTimeInput(Number(slider.value));
      }
    });

    stage.addEventListener("pointermove", (event) => {
      const blockGroup = event.target.closest ? event.target.closest("[data-block-hash]") : null;
      if (!blockGroup) {
        clearHoveredBlock();
        return;
      }

      const blockHash = blockGroup.dataset.blockHash;
      const node = nodesByHash.get(hashKey(blockHash));
      if (!blockHash || !node) {
        clearHoveredBlock();
        return;
      }

      uiState.hoveredHash = blockHash;
      uiState.pointerClientX = event.clientX;
      uiState.pointerClientY = event.clientY;

      const frame = buildFrame(Number(slider.value || data.meta.startTime || 0));
      showTooltip(tooltipContentForNode(node, frame), event.clientX, event.clientY);
    });

    stage.addEventListener("pointerup", (event) => {
      const blockGroup = event.target.closest ? event.target.closest("[data-block-hash]") : null;
      const blockHash = blockGroup ? blockGroup.dataset.blockHash : uiState.hoveredHash;
      const node = nodesByHash.get(hashKey(blockHash));
      if (!blockHash || !node || node.isPlaceholder) {
        return;
      }

      selectNode(node);
    });

    stage.addEventListener("pointerleave", clearHoveredBlock);
    stageWrap.addEventListener("pointerleave", clearHoveredBlock);

    return {
      setData,
      render,
    };
  };
}());
