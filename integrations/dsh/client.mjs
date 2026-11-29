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
  function Panel({ sessionId, eventSource, loadRules, openRules }) {
    const [revision, setRevision] = useState(0);
    const [ruleState, setRuleState] = useState({ rules, path: "", loading: true, error: "", notice: "" });
    const [openState, setOpenState] = useState({ busy: false, error: "" });
    useEffect(() => {
      let active = true, timer;
      setRuleState((previous) => ({ ...previous, loading: true, error: "", notice: "" }));
      loadRules().then((result) => {
        if (!active) return;
        setRuleState({ ...result, loading: false, error: result.ok ? "" : `加载失败，继续使用已加载的规则：${result.error}`,
          notice: revision && result.ok ? "规则已重新加载" : "" });
        if (revision && result.ok) timer = setTimeout(() => {
          if (active) setRuleState((previous) => ({ ...previous, notice: "" }));
        }, 3000);
      }).catch((error) => {
        if (active) setRuleState((previous) => ({ ...previous, loading: false, error: `加载失败，继续使用已加载的规则：${error.message}` }));
      });
      return () => { active = false; clearTimeout(timer); };
    }, [loadRules, revision]);
    async function openFile() {
      setOpenState({ busy: true, error: "" });
      try {
        await openRules();
        setOpenState({ busy: false, error: "" });
      } catch (error) {
        setOpenState({ busy: false, error: `无法打开规则文件：${error.message}` });
      }
    }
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
    const buttonStyle = { flex: 1, minWidth: 0, height: 28, padding: "0 10px", font: "inherit", color: "inherit", background: "#ffffff09", border: "1px solid var(--dsw-alias-border-l3, #8885)", borderRadius: 5, cursor: "pointer" };
    const error = openState.error || ruleState.error;
    return el("div", { "data-command-lens-dsh": "", style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0, fontSize: 14, fontWeight: 400, lineHeight: 1.5 } },
      el("div", { style: { padding: "8px 10px", flexShrink: 0, maxHeight: "40%", overflow: "auto", borderBottom: "1px solid var(--dsw-alias-border-l3, #8885)" } },
        el("div", { style: { display: "flex", gap: 8 } },
          el("button", { type: "button", style: buttonStyle, disabled: ruleState.loading || openState.busy || !ruleState.path, onClick: openFile }, "规则文件"),
          el("button", { type: "button", style: buttonStyle, disabled: ruleState.loading, onClick: () => {
            setOpenState((previous) => ({ ...previous, error: "" }));
            setRevision((value) => value + 1);
          } }, "重新加载")),
        error || ruleState.notice ? el("p", { role: "status", style: { margin: "6px 0 0", fontSize: "0.85em", overflowWrap: "anywhere", color: error ? "#f28b82" : "inherit" } }, error || ruleState.notice) : null),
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
    }, renderCommandBox(el, panelRecord(record))))),
      el("style", null, '[data-command-lens-dsh] summary { font-size: inherit; font-weight: 400; line-height: inherit; } [data-command-lens-dsh] code, [data-command-lens-dsh] pre { font-size: inherit; font-weight: 400; } [data-command-lens-dsh] button:hover:not(:disabled) { background: #ffffff14 !important; } [data-command-lens-dsh] button:disabled { opacity: .5; cursor: default !important; }'));
  }

  return {
    inject: ["slots", "sessions", "sidebarRightTabs", "connection"],
    apply(ctx) {
      const rulesRequest = async (method) => {
        const result = await ctx.connection.rpc.call("/api", `commandLens/${method}`, { args: {} });
        if (!result.ok) throw new Error(result.error.message);
        return result.value;
      };
      const loadRules = () => rulesRequest("rules");
      const openRules = () => rulesRequest("openRules");
      ctx.sidebarRightTabs.register(definition);
      ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
        name: "sidebar.right.pane.tab",
        key: definition.id,
        inject: (sessionId) => ({ sessionId, eventSource: ctx.sessions.binding(sessionId)?.eventSource, loadRules, openRules }),
      }, Panel));
    },
  };
}
