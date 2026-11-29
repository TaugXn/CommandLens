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
  function Panel({ sessionId, eventSource, loadRules }) {
    const [revision, setRevision] = useState(0);
    const [ruleState, setRuleState] = useState({ rules, path: "", loading: true, error: "", customCount: 0 });
    useEffect(() => {
      let active = true;
      setRuleState((previous) => ({ ...previous, loading: true }));
      loadRules().then((result) => {
        if (active) setRuleState({ ...result, loading: false, error: result.ok ? "" : result.error });
      }).catch((error) => {
        if (active) setRuleState((previous) => ({ ...previous, loading: false, error: error.message }));
      });
      return () => { active = false; };
    }, [loadRules, revision]);
    const store = eventSource ?? emptySource;
    const getSnapshot = useMemo(() => store.getSnapshot.bind(store), [store]);
    const subscribe = useMemo(() => store.subscribe.bind(store), [store]);
    const snapshot = useSyncExternalStore(subscribe, getSnapshot);
    const records = useMemo(() => commandRecords(sessionId, fromDsh(sessionId, snapshot.entries), ruleState.rules), [sessionId, snapshot, ruleState.rules]);
    const list = useRef(null);
    const scroll = useRef({ sessionId, follow: true, top: 0 });
    useLayoutEffect(() => {
      if (scroll.current.sessionId !== sessionId) scroll.current = { sessionId, follow: true, top: 0 };
      if (list.current) list.current.scrollTop = scroll.current.follow ? list.current.scrollHeight : scroll.current.top;
    }, [records, sessionId]);
    return el("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 } },
      el("div", { style: { padding: 10, flexShrink: 0, maxHeight: "40%", overflow: "auto", borderBottom: "1px solid var(--dsw-alias-border-l3, #8885)" } },
        el("button", { type: "button", disabled: ruleState.loading, onClick: () => setRevision((value) => value + 1) }, ruleState.loading ? "加载中…" : "重新加载"),
        el("details", { style: { marginTop: 6 } },
          el("summary", null, "规则文件"),
          el("code", { style: { display: "block", overflowWrap: "anywhere", userSelect: "text", marginTop: 4 } }, ruleState.path || "正在读取文件位置…")),
        el("p", { role: "status", style: { margin: "6px 0 0", fontSize: "0.85em", overflowWrap: "anywhere" } },
          ruleState.error ? `加载失败，继续使用已加载的规则：${ruleState.error}` : `用户规则 ${ruleState.customCount} 条`)),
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
      const loadRules = async () => {
        const result = await ctx.connection.rpc.call("/api", "commandLens/rules", { args: {} });
        if (!result.ok) throw new Error(result.error.message);
        return result.value;
      };
      ctx.sidebarRightTabs.register(definition);
      ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
        name: "sidebar.right.pane.tab",
        key: definition.id,
        inject: (sessionId) => ({ sessionId, eventSource: ctx.sessions.binding(sessionId)?.eventSource, loadRules }),
      }, Panel));
    },
  };
}
