(function () {
  const ns = window.ToychainExplorer = window.ToychainExplorer || {};
  const script = document.currentScript;
  const dataEl = script.previousElementSibling;
  const root = dataEl.previousElementSibling;
  let data = JSON.parse(dataEl.textContent);

  const liveEndpoint = root.dataset.liveEndpoint || "";
  const blockchainRoot = root.querySelector('[data-role="blockchain-card"]');
  const blockCardRoot = root.querySelector('[data-role="block-card"]');
  const stateCardRoot = root.querySelector('[data-role="state-card"]');

  const viewState = {
    playing: true,
    currentTime: Number(data.meta.startTime || 0),
    lastFrameTs: 0,
    pinnedHash: null,
  };

  function showLatest() {
    viewState.pinnedHash = null;
    viewState.currentTime = Number(data.meta.maxTime || data.meta.startTime || 0);
    viewState.lastFrameTs = 0;
    render();
  }

  root.querySelectorAll('[data-action="show-latest"]').forEach((button) => {
    button.addEventListener("click", showLatest);
  });

  const blockchainCard = ns.createBlockchainCard(blockchainRoot, {
    liveEndpoint,
    onToggle() {
      if (viewState.playing) {
        pause();
      } else {
        play();
      }
    },
    onRestart() {
      viewState.currentTime = Number(data.meta.startTime || 0);
      render();
      if (!viewState.playing) {
        play();
      }
    },
    onTimeInput(value) {
      viewState.currentTime = Number(value);
      render();
    },
    onBlockClick(hash, node) {
      viewState.pinnedHash = hash;
      if (node && node.firstSeenAt != null && Number(node.firstSeenAt) > Number(viewState.currentTime || 0)) {
        viewState.currentTime = Number(node.firstSeenAt);
        viewState.lastFrameTs = 0;
      }
      render();
    },
  });

  blockchainCard.setData(data);

  function clampCurrentTime() {
    viewState.currentTime = ns.clamp(
      Number(viewState.currentTime || 0),
      Number(data.meta.startTime || 0),
      Number(data.meta.maxTime || 0),
    );
  }

  function playbackRate() {
    const span = Math.max(
      Number(data.meta.maxTime || 0) - Number(data.meta.startTime || 0),
      Number(data.meta.sliderStep || 0.1),
    );
    const durationMs = Math.max(Number(data.meta.animationDurationSeconds || 12) * 1000, 1);
    return span / durationMs;
  }

  function render() {
    clampCurrentTime();
    const detail = blockchainCard.render({
      currentTime: viewState.currentTime,
      playing: viewState.playing,
      preferredHash: viewState.pinnedHash,
    });

    ns.renderBlockCard(blockCardRoot, detail);
    ns.renderStateCard(stateCardRoot, detail);
  }

  function animate(frameTs) {
    if (!viewState.playing) {
      return;
    }

    if (!viewState.lastFrameTs) {
      viewState.lastFrameTs = frameTs;
    }

    const deltaMs = frameTs - viewState.lastFrameTs;
    viewState.lastFrameTs = frameTs;
    viewState.currentTime += deltaMs * playbackRate();

    if (!liveEndpoint && viewState.currentTime >= Number(data.meta.maxTime || 0)) {
      viewState.currentTime = Number(data.meta.maxTime || 0);
      pause();
    }

    render();
    window.requestAnimationFrame(animate);
  }

  function play() {
    if (viewState.playing) {
      return;
    }
    viewState.playing = true;
    viewState.lastFrameTs = 0;
    render();
    window.requestAnimationFrame(animate);
  }

  function pause() {
    viewState.playing = false;
    viewState.lastFrameTs = 0;
    render();
  }

  async function pollLive() {
    if (!liveEndpoint) {
      return;
    }

    try {
      const response = await fetch(liveEndpoint, { cache: "no-store" });
      if (response.ok) {
        const nextData = await response.json();
        if ((nextData.meta.version || 0) !== (data.meta.version || 0)) {
          const tolerance = Math.max(Number(data.meta.sliderStep || 0.1), 0.1) * 2;
          const wasNearEnd = Math.abs(Number(viewState.currentTime || 0) - Number(data.meta.maxTime || 0)) <= tolerance;
          data = nextData;
          blockchainCard.setData(data);
          if (wasNearEnd) {
            viewState.currentTime = Number(data.meta.maxTime || 0);
          } else {
            clampCurrentTime();
          }
          render();
        }
      }
    } catch (error) {
      console.debug("Live explorer poll failed", error);
    } finally {
      window.setTimeout(pollLive, Number(data.meta.pollIntervalMs || 750));
    }
  }

  render();
  window.requestAnimationFrame(animate);
  pollLive();

  root.__bcController = {
    getData: () => data,
    pause,
    play,
    render,
    setTime(value) {
      viewState.currentTime = Number(value);
      render();
    },
  };
}());
