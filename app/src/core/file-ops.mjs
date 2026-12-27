const actionLabels = { create: "新建", write: "写入", modify: "修改", delete: "删除", move: "移动", rename: "重命名", moveRename: "移动并重命名", pathChange: "变更路径" };

function pathKey(value, windows) {
  const pathname = windows ? value.replaceAll("\\", "/") : value;
  const parts = [];
  for (const part of pathname.split("/")) {
    if (part === "." || !part) continue;
    if (part === ".." && parts.length && parts.at(-1) !== "..") parts.pop();
    else parts.push(part);
  }
  const key = (pathname.startsWith("/") ? "/" : "") + parts.join("/");
  return windows ? key.toLowerCase() : key;
}

function fileName(value, windows) { return value.split(windows ? /[\\/]/ : "/").at(-1) || value; }

function moveAction(from, to, windows, keyOf, workdir) {
  const platform = value => /^[a-z]:[\\/]|^\\\\|^\/\//i.test(value) ? "windows" : value?.startsWith("/") ? "posix" : "";
  const source = platform(from) || platform(workdir);
  const target = platform(to) || platform(workdir);
  if (source !== target) return "pathChange";
  const directory = (value) => value.slice(0, Math.max(value.lastIndexOf("/"), windows ? value.lastIndexOf("\\") : -1) + 1);
  const sameDirectory = keyOf(directory(from)) === keyOf(directory(to));
  if (sameDirectory) return "rename";
  return fileName(from, windows) === fileName(to, windows) ? "move" : "moveRename";
}

export function fileActionSummary(item) {
  const { action, path, targetPath, note } = item;
  if (action === "create") return `新建文件「${path}」`;
  if (action === "write") return `写入文件「${path}」${note ? `，${note}` : ""}`;
  if (action === "modify") return `修改文件「${path}」的内容${note ? `，${note}` : ""}`;
  if (action === "delete") return `删除文件「${path}」`;
  if (action === "pathChange") return `原路径「${path}」，目标路径「${targetPath}」`;
  if (action === "rename") return `将「${path}」重命名为「${targetPath}」`;
  return `将文件从「${path}」移至「${targetPath}」${action === "moveRename" ? "，并更改文件名" : ""}`;
}

// Paths belong to the host filesystem, not necessarily the panel's platform.
export function filePresentation(actions, incomplete = false, workdir = "") {
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(workdir) || actions.some((item) => /^[a-z]:[\\/]|^\\\\/i.test(item.path) || /^[a-z]:[\\/]|^\\\\/i.test(item.targetPath));
  const keyOf = (value) => pathKey(workdir && !(windows ? /^[a-z]:[\\/]|^[\\/]/i : /^\//).test(value) ? `${workdir}/${value}` : value, windows);
  const groups = [];
  for (const entry of actions) {
    if (typeof entry.path !== "string" || !entry.path || !actionLabels[entry.action]) continue;
    const action = entry.targetPath ? moveAction(entry.path, entry.targetPath, windows, keyOf, workdir) : entry.action;
    const item = { ...entry, action, label: actionLabels[action] };
    const keys = [keyOf(item.path), ...(item.targetPath ? [keyOf(item.targetPath)] : [])];
    const matches = groups.filter((group) => keys.some((key) => group.keys.has(key)));
    const group = matches[0] ?? { keys: new Set(), actions: [] };
    if (!matches.length) groups.push(group);
    for (const other of matches.slice(1)) {
      other.keys.forEach((key) => group.keys.add(key));
      group.actions.push(...other.actions);
      groups.splice(groups.indexOf(other), 1);
    }
    keys.forEach((key) => group.keys.add(key));
    if (!group.actions.some((saved) => saved.action === item.action && keyOf(saved.path) === keyOf(item.path)
      && (!saved.targetPath && !item.targetPath || saved.targetPath && item.targetPath && keyOf(saved.targetPath) === keyOf(item.targetPath)) && saved.note === item.note)) group.actions.push(item);
  }
  const count = groups.length;
  const items = groups.flatMap(group => group.actions.map(item => ({ ...item, description:fileActionSummary(item) })));
  const counts = new Map();
  for (const group of groups) {
    const sequence = group.actions.map(item=>item.label).filter((label,i,all)=>label !== all[i-1]).join("后");
    counts.set(sequence, (counts.get(sequence) ?? 0) + 1);
  }
  const label = items[0]?.label || "文件变更";
  const single = count === 1 && items.length === 1;
  const description = single ? label + " " + fileName(items[0].targetPath ?? items[0].path, windows)
    : count ? [...counts].map(([action,n])=>action + " " + n + " 个").join("、") + "文件" : "文件明细待确认";
  const suffix = incomplete ? "（明细不完整）" : "";
  const name = description.slice(count ? label.length : 0).trimStart();
  return { count, incomplete, items, label, title:name + suffix, summary:description + suffix, display:{name,suffix} };
}

export function fileToolInput(host, tool, args, response) {
  let actions;
  if (host === "codex" && tool === "apply_patch") {
    const patch = typeof args === "string" ? args : args?.command ?? args?.input ?? args?.patch;
    if (typeof patch !== "string") return null;
    actions = [];
    for (const line of patch.split(/\r?\n/)) {
      const match = line.match(/^\*\*\* (Add|Update|Delete) File: (.+)$/);
      if (match) actions.push({ action: { Add: "create", Update: "modify", Delete: "delete" }[match[1]], path: match[2] });
      else if (line.startsWith("*** Move to: ") && actions.at(-1)?.action === "modify") actions.at(-1).targetPath = line.slice(13);
    }
    return { kind: "file", toolName: tool, fileActions: actions, fileActionsIncomplete: !patch.trimEnd().endsWith("*** End Patch"), rawCommand: patch };
  }
  if (host === "hana" && ["write", "edit"].includes(tool) && typeof args?.path === "string") {
    actions = [{ action: tool === "write" ? "write" : "modify", path: args.path }];
  } else if (host === "claude" && ["Write", "Edit"].includes(tool) && typeof args?.file_path === "string") {
    actions = [{ action: tool === "Edit" ? "modify" : response?.type === "create" ? "create" : "write", path: args.file_path,
      ...(tool === "Write" && response?.type === "update" ? { note: "已有内容将被替换" } : {}),
      ...(tool === "Edit" ? { note: args.replace_all ? "替换全部匹配文本" : "替换匹配文本" } : {}) }];
  } else if (host === "dsh" && ["write", "edit"].includes(tool) && typeof args?.file_path === "string") {
    actions = [{ action: tool === "write" ? "write" : "modify", path: args.file_path }];
  } else if (host === "dsh" && tool === "str_replace_editor" && ["create", "str_replace", "insert"].includes(args?.command) && typeof args.path === "string") {
    actions = [{ action: args.command === "create" ? "create" : "modify", path: args.path,
      ...(args.command !== "create" ? { note: args.command === "insert" ? "插入文本" : "替换匹配文本" } : {}) }];
  } else return null;
  return { kind: "file", toolName: tool, fileActions: actions, rawCommand: JSON.stringify(args, null, 2) };
}

export function codexFileChanges(changes) {
  const actions = [];
  let incomplete = false;
  for (const [path, change] of Object.entries(changes ?? {})) {
    const action = { add: "create", delete: "delete", update: "modify" }[change?.type];
    if (!action) { incomplete = true; continue; }
    actions.push({ action, path, ...(change.move_path ? { targetPath: change.move_path } : {}) });
  }
  return { fileActions: actions, fileActionsIncomplete: incomplete || actions.length === 0 };
}
