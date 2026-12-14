// Read again only after the previous read completes; explicit refreshes supersede it.
export function createPanelPoller(read, interval = 1_000) {
  let timer, generation = 0, delay = interval, started = false, stopped = false;

  async function run(background) {
    started = true;
    clearTimeout(timer);
    const current = ++generation;
    if (!background) delay = interval;
    if (stopped || document.hidden) return;
    const isCurrent = () => !stopped && current === generation;
    let changed = false;
    try { changed = await read(background, isCurrent); }
    finally {
      if (isCurrent() && !document.hidden) {
        delay = changed || !background ? interval : Math.min(delay * 2, 10_000);
        timer = setTimeout(() => { void run(true).catch(() => {}); }, delay);
      }
    }
  }

  function visibilityChanged() {
    clearTimeout(timer);
    generation += 1;
    delay = interval;
    if (started && !stopped && !document.hidden) void run(true).catch(() => {});
  }
  document.addEventListener("visibilitychange", visibilityChanged);
  return {
    refresh: () => run(false),
    stop() {
      stopped = true;
      generation += 1;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibilityChanged);
    },
  };
}

// Keep selection and empty states visible, but announce each read failure only once.
export function panelStatus(element) {
  let timer, previous;
  return (message, temporary = false) => {
    if (temporary && previous === message) return;
    previous = temporary ? message : null;
    clearTimeout(timer);
    element.textContent = message;
    if (temporary) timer = setTimeout(() => { element.textContent = ""; }, 3000);
  };
}
