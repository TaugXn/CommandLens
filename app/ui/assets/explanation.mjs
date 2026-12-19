// The browser supplies the space left after badges, status and the disclosure marker.
let titleMeasure;
// Older records may have only a fragment of the command. Use their saved scope.
export function readableExplanation(record) {
  const {display,summaryLines} = record;
  if (!display?.pattern && !display?.lines?.some(s=>s.includes("上方条件"))) return record;
  const {name,path,pattern,suffix = ""} = display || {};
  const words = pattern && /^[\p{L}\d _-]+$/u.test(pattern) ? "“" + pattern + "”" : "";
  const title = (name || path || "指定范围") + (words ? " 中的" + words : "") + suffix;
  const lines = (summaryLines?.length ? summaryLines : display?.lines || []).filter(Boolean).map(s=>{
    let text = s.replaceAll("上方条件",words || "指定内容");
    if (pattern && !words) {
      for (const quoted of ["「" + pattern + "」","“" + pattern + "”"]) text = text.replaceAll(quoted,"指定内容");
      if (text === pattern) text = "在 " + (path || name || "指定范围") + " 中搜索";
    }
    return text;
  });
  return {...record,title,summary:(record.label || "搜索") + " " + title,display:{name:title,suffix:""},
    summaryLines:lines.length ? lines : ["在 " + (path || name || "指定范围") + " 中搜索" + words + suffix]};
}

export function titleParts(record) {
  const {label,title,summary} = record;
  const verb = label && !["终端","文件变更"].includes(label) ? label : "";
  const value = title || summary || "暂时无法判断操作";
  const body = verb && value.startsWith(verb) && !summary?.startsWith(verb + " " + value) ? value.slice(verb.length).trimStart() : value;
  const space = verb && !/^[\p{Script=Han}（「“]/u.test(body) ? " " : "";
  return [verb,space + body];
}

export function fitCommandTitle(record, expanded, tooltip) {
  let observer, details, update;
  return node => {
    observer?.disconnect();
    details?.removeEventListener("toggle", update);
    if (!node || typeof ResizeObserver === "undefined") return;
    const [verb,full] = titleParts(record);
    const {display} = record;
    const {suffix = ""} = display || {};
    const name = suffix && full.endsWith(suffix) ? full.slice(0,-suffix.length) : full;
    update = () => {
      const open = expanded ?? details?.open;
      if (tooltip && details) {
        const summary = details.firstElementChild;
        if (open) summary.removeAttribute("title");
        else summary.title = tooltip;
      }
      node.style.whiteSpace = open ? "pre-wrap" : "nowrap";
      node.style.overflowWrap = "anywhere";
      let text = full;
      const width = node.clientWidth;
      if (!open && width && display) {
        titleMeasure ??= node.ownerDocument.createElement("canvas").getContext("2d");
        const context = titleMeasure;
        context.font = getComputedStyle(node.firstElementChild || node).font;
        const available = width - context.measureText(verb).width - 1;
        context.font = getComputedStyle(node).font;
        const fits = s => context.measureText(s).width <= available;
        if (!fits(text) && display.compact) text = display.compact;
        if (!fits(text)) {
          const qualifier = suffix.replace(/（同名(?:时)?覆盖）/, "（覆盖）").replace(/（仅当.*?成立(?:时)?）/, "（有条件）");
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
          const limit = fits(name.slice(0,2) + "…" + name.slice(-7) + suffix) ? suffix : qualifier;
          text = fits(name + limit) ? name + limit : shorten(name, part => part + limit, !record.display?.search);
        }
      }
      if (node.lastChild?.nodeType === 3 && node.lastChild.data !== text) node.lastChild.data = text;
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
  const {summaryLines,summary} = record;
  const lines = summaryLines?.some(Boolean) ? summaryLines : [summary || "暂无翻译"];
  const content = [];
  if (lines.length > 1) {
    content.push(el("span", {role:"list", style:{ display:"grid", gap:"4px" }},
      ...lines.map(text => el("span", {role:"listitem", style:{ display:"grid", gridTemplateColumns:"0.9em minmax(0,1fr)" }},
        el("span", {"aria-hidden":"true",style:{width:"0.3em",height:"0.3em",borderRadius:"50%",background:"currentColor",marginTop:"calc(0.5lh - 0.15em)",userSelect:"none"}}), el("span", {}, text)))));
  } else if (lines.length) content.push(lines[0]);
  return content;
}
