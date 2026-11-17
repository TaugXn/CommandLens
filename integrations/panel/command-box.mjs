const clipped = { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const wrapped = { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" };
const divider = "1px solid var(--dsw-alias-border-l3, #8885)";
const separated = { ...wrapped, paddingTop: "8px", borderTop: divider };

export function commandTooltip(command, summary) {
  const characters = Array.from(command.replace(/\s+/gu, " ").trim());
  const preview = characters.length > 100 ? `${characters.slice(0, 99).join("")}…` : characters.join("");
  return `${preview}\n${summary || "暂无翻译"}`;
}

export function renderCommandBox(el, { command, summary, details, status, exitCode, output, outputTruncated }) {
  const translation = summary || "暂无翻译";
  const result = exitCode == null ? status : `${status} (${exitCode})`;
  const outputText = output?.trim() ? `输出：\n${outputTruncated ? "[输出已截断]\n" : ""}${output}` : "无输出";
  return el("details", { title: commandTooltip(command, translation) },
    el("summary", { style: { cursor: "pointer", padding: "8px 0" } },
      el("span", { style: { display: "inline-block", verticalAlign: "top", width: "calc(100% - 1.4em)" } },
        el("span", { style: { display: "flex", gap: "8px" } },
          el("code", { style: { ...clipped, flex: "1" } }, command),
          el("span", { style: { flexShrink: 0 } }, result)),
        summary ? el("span", { style: { ...clipped, marginTop: "3px" } }, summary) : "")),
    el("div", { style: { display: "grid", gap: "8px", padding: "8px 10px", marginBottom: "8px", borderTop: divider } },
      el("pre", { "aria-label": "命令原文", style: wrapped }, `命令：\n${command}`),
      el("div", { "aria-label": "命令翻译", style: separated }, `说明：\n${translation}`,
        ...(Array.isArray(details) && details.length
          ? [el("ul", { "aria-label": "补充说明", style: { margin: "4px 0 0", paddingInlineStart: "1.4em" } },
            ...details.map((line) => el("li", { style: { borderBottom: "none" } }, line)))]
          : [])),
      el("pre", { "aria-label": "执行输出", style: separated }, outputText)));
}
