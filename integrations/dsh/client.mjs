const definition = {
  id: "command-lens/dsh",
  kind: "command-lens",
  title: () => "命令透镜",
  guide: [{ id: "command-lens", title: () => "命令透镜", description: () => "查看当前会话的命令与文件操作记录", order: 30 }],
};

function sidebarPlugin(React, rules) {
  const { createElement: el, useMemo, useSyncExternalStore, useLayoutEffect, useRef, useState, useEffect } = React;
  const empty = { entries: [] };
  const emptySource = { getSnapshot: () => empty, subscribe: () => () => {} };
  function Panel({ sessionId, eventSource, invoke }) {
    const [active, setActive] = useState(rules);
    const [notice, setNotice] = useState("");
    const [available, setAvailable] = useState(false);
    const [busy, setBusy] = useState(false);
    async function action(method) {
      setBusy(true);
      setNotice(method === "check" ? "检查中…" : method === "update" ? "下载／安装中…" : "正在加载规则…");
      try {
        const result = await invoke(method);
        if (method === "rules") { setActive(result.rules); setNotice(result.ok ? `${result.path} · 已加载 ${result.count} 条规则` : `${result.path} · ${result.error}`); }
        else if (method === "check") { setAvailable(result.available); setNotice(`${result.available ? "可更新" : "已是最新版"}：${result.version}\n${result.notes}`); }
        else setNotice(result.status === "restart_required" ? "安装已提交，待重启 DSH" : `更新状态：${result.status}`);
      } catch (error) { setNotice(`失败：${error.message}，可点击重试。`); }
      finally { setBusy(false); }
    }
    useEffect(() => { action("rules"); }, []);
    const store = eventSource ?? emptySource;
    const getSnapshot = useMemo(() => store.getSnapshot.bind(store), [store]);
    const subscribe = useMemo(() => store.subscribe.bind(store), [store]);
    const snapshot = useSyncExternalStore(subscribe, getSnapshot);
    const records = useMemo(() => commandRecords(sessionId, fromDsh(sessionId, snapshot.entries), active), [sessionId, snapshot, active]);
    const list = useRef(null);
    const scroll = useRef({ sessionId, follow: true, top: 0 });
    useLayoutEffect(() => {
      if (scroll.current.sessionId !== sessionId) scroll.current = { sessionId, follow: true, top: 0 };
      if (list.current) list.current.scrollTop = scroll.current.follow ? list.current.scrollHeight : scroll.current.top;
    }, [records, sessionId]);
    return el("div", { style: { height: "100%", display: "flex", flexDirection: "column" } },
      el("div", { style: { padding: "8px", flexShrink: 0 } }, `命令透镜 ${CURRENT_VERSION} `,
        el("button", { disabled: busy, onClick: () => action("rules") }, "规则文件／重新加载"),
        el("button", { disabled: busy, onClick: () => action("check") }, "检查更新"),
        available ? el("button", { disabled: busy, onClick: () => action("update") }, "安装更新") : "",
        el("p", { style: { ...wrapped, userSelect: "text" }, role: "status" }, notice)),
      !records.length ? el("p", { style: { margin: 12 } }, "当前会话暂无记录") : el("ol", {
      ref: list,
      onScroll: ({ currentTarget: node }) => {
        scroll.current = { sessionId, top: node.scrollTop, follow: node.scrollHeight - node.scrollTop - node.clientHeight <= 2 };
      },
      "aria-label": "当前会话的操作记录",
      style: { listStyle: "none", padding: "0 10px", margin: 0, flex: 1, minHeight: 0, overflow: "auto" },
    }, records.map((record) => el("li", {
      key: record.id,
      style: { borderBottom: "1px solid var(--dsw-alias-border-l3, #8885)" },
    }, renderCommandBox(el, panelRecord(record))))));
  }

  return {
    inject: ["slots", "sessions", "sidebarRightTabs", "connection"],
    apply(ctx) {
      ctx.sidebarRightTabs.register(definition);
      ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
        name: "sidebar.right.pane.tab",
        key: definition.id,
        inject: (sessionId) => ({ sessionId, eventSource: ctx.sessions.binding(sessionId)?.eventSource,
          invoke: async (method) => {
            const result = await ctx.connection.rpc.call("/api", `commandLens/${method}`, { args: {} });
            if (!result.ok) throw new Error(result.error.message);
            return result.value;
          } }),
      }, Panel));
    },
  };
}
