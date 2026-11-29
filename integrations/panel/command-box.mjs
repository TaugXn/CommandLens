const clipped = { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const wrapped = { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" };
const divider = "1px solid var(--dsw-alias-border-l3, #8885)";
const separated = { ...wrapped, paddingTop: "8px", borderTop: divider };
const typeStyle = { flexShrink: 0, fontSize: "10px", border: divider, borderRadius: "3px", padding: "0 3px" };

function renderFileBox(el, record) {
  const { fileView: view, command, commandTruncated, output, outputTruncated, status } = record;
  const section = (key, title, body) => el("details", { "data-section": key },
    el("summary", { style: { cursor: "pointer" } }, title),
    el("pre", { style: { ...wrapped, marginTop: "6px", maxHeight: "150px", overflow: "auto" } }, body));
  return el("details", { title: view.items.map((item) => item.description).join("\n") },
    el("summary", { style: { cursor: "pointer", padding: "8px 0" } },
      el("span", { style: { display: "inline-block", verticalAlign: "top", width: "calc(100% - 1.4em)" } },
        el("span", { style: { display: "flex", gap: "4px", alignItems: "center" } },
          el("span", { style: typeStyle }, view.label),
          el("code", { style: { ...clipped, flex: "1", minWidth: 0 } }, view.title),
          el("span", { style: { flexShrink: 0 } }, status)),
        view.summary ? el("span", { style: { ...clipped, marginTop: "3px" } }, view.summary) : "")),
    el("div", { style: { display: "grid", gap: "8px", padding: "8px 10px", marginBottom: "8px", borderTop: divider } },
      ...(view.incomplete ? [el("p", { style: wrapped }, "宿主提供的文件明细不完整，仅列出已识别的文件。")] : []),
      ...view.items.map((item) => el("div", { style: { display: "grid", gap: "4px" } },
        el("span", {}, item.label),
        el("pre", { style: wrapped }, item.targetPath ? `原路径：${item.path}\n目标路径：${item.targetPath}` : item.path),
        ...(item.note ? [el("p", { style: wrapped }, item.note)] : []))),
      section("original", commandTruncated ? "工具原文（不完整）" : "工具原文",
        `${commandTruncated ? "以下为已保存的原文片段。\n" : ""}${record.toolName}\n${command || "宿主未提供工具原文。"}`),
      section("result", outputTruncated ? "执行结果（不完整）" : "执行结果",
        `${outputTruncated ? "[输出已截断]\n" : ""}${output?.trim() ? output : "无输出"}`)));
}

export function commandTooltip(command, summary) {
  const characters = Array.from(command.replace(/\s+/gu, " ").trim());
  const preview = characters.length > 100 ? `${characters.slice(0, 99).join("")}…` : characters.join("");
  return `${preview}\n${summary || "暂无翻译"}`;
}

export function renderCommandBox(el, record, host) {
  if (record.kind === "file") return renderFileBox(el, record);
  const { command, summary, summaryLines, effects = [], commandTruncated, status, exitCode, output, outputTruncated } = record;
  const translation = summary || "暂无翻译";
  const result = exitCode == null ? status : `${status} (${exitCode})`;
  const outputText = output?.trim() ? `输出：\n${outputTruncated ? "[输出已截断]\n" : ""}${output}` : "无输出";
  const explanation = el("div", { "aria-label": "命令翻译", style: separated }, `说明：\n${summaryLines?.join("\n") || translation}`,
    ...(effects.length ? [el("div", { "aria-label": "命令影响", style: { marginTop: "4px" } }, "可能导致：",
      el("ul", { style: { margin: "4px 0 0", paddingInlineStart: "1.4em" } },
        ...effects.map((line) => el("li", { style: { borderBottom: "none" } }, line))))] : []));
  const section = (key, label, text, truncated) => el("details", { "data-section": key, style: { minWidth: 0 } },
    el("summary", { style: { cursor: "pointer", overflow: "hidden" } },
      el("span", { style: { ...clipped, display: "inline-block", verticalAlign: "top", width: "calc(100% - 1.5em)" } }, `${label}${truncated ? "（不完整）" : ""}  ${text.replace(/\s+/g, " ")}`)),
    el("pre", { "aria-label": label, style: wrapped }, `${truncated ? "[内容已截断]\n" : ""}${text}`));
  return el("details", { title: commandTooltip(command, translation) },
    el("summary", { style: { cursor: "pointer", padding: "8px 0" } },
      el("span", { style: { display: "inline-block", verticalAlign: "top", width: "calc(100% - 1.4em)" } },
        el("span", { style: { display: "flex", gap: "8px" } },
          el("span", { style: typeStyle }, "终端"),
          el("code", { style: { ...clipped, flex: "1", minWidth: 0 } }, command),
          el("span", { style: { flexShrink: 0 } }, result)),
        summary ? el("span", { style: { ...clipped, marginTop: "3px" } }, summary) : "")),
    el("div", { style: { display: "grid", ...(host === "codex" ? { gridTemplateColumns: "minmax(0, 1fr)" } : {}), gap: "8px", padding: "8px 10px", marginBottom: "8px", borderTop: divider } },
      ...(host === "codex" ? [explanation, section("original", "命令原文", command, commandTruncated), section("result", "执行输出", output?.trim() ? output : "无输出", outputTruncated)] : [
      el("pre", { "aria-label": "命令原文", style: wrapped }, `命令：\n${command}`),
      explanation,
      ...(commandTruncated ? [el("p", { style: wrapped }, "命令原文已截断，显示已保存的片段。")] : []),
      el("pre", { "aria-label": "执行输出", style: separated }, outputText)])));
}
