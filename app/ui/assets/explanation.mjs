// The browser supplies the space left after badges, status and the disclosure marker.
let titleMeasure;
export function fitCommandTitle(record, expanded) {
  let observer, details, update;
  return node => {
    observer?.disconnect();
    details?.removeEventListener("toggle", update);
    if (!node || typeof ResizeObserver === "undefined") return;
    const { title, summary, display } = record;
    const full = title || summary || node.textContent;
    const { name = full, suffix = "", count, pattern } = display || {};
    update = () => {
      const open = expanded ?? details?.open;
      node.style.whiteSpace = open ? "pre-wrap" : "nowrap";
      node.style.overflowWrap = "anywhere";
      let text = open && pattern ? name + suffix : full;
      const width = node.clientWidth;
      if (!open && width && display) {
        titleMeasure ??= node.ownerDocument.createElement("canvas").getContext("2d");
        const context = titleMeasure;
        context.font = getComputedStyle(node).font;
        const fits = s => context.measureText(s).width <= width - 1;
        if (!fits(text)) {
          const qualifier = suffix.replace("（同名时覆盖）", "（覆盖）").replace(/（仅当.*?成立(?:时)?）/, "（有条件）");
          const tail = pattern ? (count ? " 中的 " + count + " 个匹配条件" : " 中的“" + pattern + "”") : "";
          text = name + tail + suffix;
          const shorten = (value, format, middle) => {
            const chars = Array.from(value);
            let lo = 0, hi = chars.length;
            const build = n => {
              const extension = value.match(/\.[\w-]+$/)?.[0].length || 0;
              const end = middle ? Math.min(Math.max(n-1,0), Math.max(extension+1,Math.floor(n*.55))) : 0;
              return format(chars.slice(0,n-end).join("") + "…" + (end ? chars.slice(-end).join("") : ""));
            };
            while (lo < hi) {
              const n = Math.ceil((lo + hi) / 2);
              if (fits(build(n))) lo = n;
              else hi = n-1;
            }
            return build(lo);
          };
          if (!fits(text) && pattern && !count) {
            text = shorten(pattern, part => name + " " + part + suffix, false);
            if (!fits(text)) text = shorten(name, part => part + " " + pattern.slice(0,3) + "…" + suffix, true);
          } else if (!fits(text)) {
            const limit = fits(name.slice(0,2) + "…" + name.slice(-7) + tail + suffix) ? suffix : qualifier;
            text = fits(name + tail + limit) ? name + tail + limit : shorten(name, part => part + tail + limit, true);
          }
        }
      }
      if (node.textContent !== text) node.textContent = text;
    };
    if (display) {
      observer = new ResizeObserver(update);
      observer.observe(node);
    } else if (expanded) update();
    if (expanded === undefined) queueMicrotask(() => {
      if (!node.isConnected) return;
      details = node.closest("details");
      details?.addEventListener("toggle", update);
      update();
    });
  };
}

export function explanationContent(el, record) {
  const { display, summaryLines, summary } = record;
  const lines = display?.lines ?? (summaryLines?.some(Boolean) ? summaryLines : [summary || "暂无翻译"]);
  const content = [];
  const value = (label, text, split) => el("span", { "aria-label":label, style:{ display:"block", marginBottom:"4px" } },
    ...text.split(split).flatMap((part,i) => i ? [el("wbr",{}),part] : [part]));
  if (display?.pattern) content.push(value("搜索条件",display.pattern,/(?<=\|)/));
  if (display?.path) content.push("路径 ",value("路径",display.path,/(?<=[\\/])/));
  if (lines.length > 1) {
    if (display?.pattern) content.push(el("span", {style:{display:"block", marginBottom:"4px"}}, "步骤"));
    content.push(el("span", {role:"list", style:{ display:"grid", gap:"4px" }},
      ...lines.map(text => el("span", {role:"listitem", style:{ display:"grid", gridTemplateColumns:"0.9em minmax(0,1fr)" }},
        el("span", {"aria-hidden":"true"}, "·"), el("span", {}, text)))));
  } else if (lines.length) content.push(lines[0]);
  return content;
}
