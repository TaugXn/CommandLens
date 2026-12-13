const definition = {
  id: "command-lens/dsh",
  kind: "command-lens",
  title: () => "命令透镜",
  guide: [{ id: "command-lens", title: () => "命令透镜", description: () => "查看当前会话的命令与文件操作记录", order: 30 }],
};

function sidebarPlugin(React) {
  const { createElement: el, useMemo, useSyncExternalStore, useLayoutEffect, useRef, useState, useEffect } = React;
  const empty = { entries: [] };
  const emptySource = { getSnapshot: () => empty, subscribe: () => () => {} };
  function Panel({ sessionId, eventSource, loadRules, openRules, requestUpdate }) {
    const [program, setProgram] = useState({});
    const updates = useRef(null);
    useEffect(() => {
      updates.current = updateController(requestUpdate, setProgram);
      return () => updates.current.stop();
    }, [requestUpdate]);
    const [revision, setRevision] = useState(0);
    const [ruleState, setRuleState] = useState({ rules: [], path: "", loading: true, error: "", notice: "" });
    const [openState, setOpenState] = useState({ busy: false, error: "" });
    const [menu, setMenu] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const replace = useRef(false);
    useEffect(() => {
      let active = true, timer;
      setRuleState((previous) => ({ ...previous, loading: true, error: "", notice: "" }));
      const update = replace.current;
      replace.current = false;
      loadRules(update).then((result) => {
        if (!active) return;
        setRuleState({ ...result, loading: false, error: result.ok ? "" : `加载失败：${result.error}`,
          notice: update && result.ok
            ? "默认词典已更新。" + (result.backup ? "备份：" + result.backup : "原默认文件已删除。")
              + (result.conflicts.length ? " 自定义优先：" + result.conflicts.join("、") : "")
            : revision && result.ok ? "规则已重新加载" : "" });
        if (!update && revision && result.ok) timer = setTimeout(() => {
          if (active) setRuleState((previous) => ({ ...previous, notice: "" }));
        }, 3000);
      }).catch((error) => {
        if (active) setRuleState((previous) => ({ ...previous, loading: false, error: `加载失败：${error.message}` }));
      });
      return () => { active = false; clearTimeout(timer); };
    }, [loadRules, revision]);
    useEffect(() => {
      if (!openState.error) return;
      const timer = setTimeout(() => setOpenState({ busy: false, error: "" }), 10_000);
      return () => clearTimeout(timer);
    }, [openState]);
    async function openFile(kind) {
      setMenu(false);
      setOpenState({ busy: true, error: "" });
      try {
        await openRules(kind);
        setOpenState({ busy: false, error: "" });
      } catch (error) {
        const path = ruleState.paths?.[kind];
        setOpenState({ busy: false, error: "无法打开规则文件：" + error.message + (path && !error.message.includes(path) ? " " + path : "") });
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
          el("button", { type: "button", style: buttonStyle, disabled: ruleState.loading || openState.busy || !ruleState.path, "aria-expanded": menu, onClick: () => setMenu(value => !value) }, "规则文件"),
          el("button", { type: "button", style: buttonStyle, disabled: ruleState.loading, onClick: () => {
            setMenu(false); setConfirming(false);
            setOpenState((previous) => ({ ...previous, error: "" }));
            setRevision((value) => value + 1);
          } }, "重新加载"),
          el("button", { style: buttonStyle, disabled: program.busy, onClick: () => updates.current.run("check") }, "检查更新")),
        program.message && el("div", { role: "status", style: { overflowWrap: "anywhere" } },
          el("div", null, program.message),
          program.version && el("button", { style: buttonStyle, onClick: () => updates.current.run("install", program.version) }, "立即更新"),
          program.version && el("button", { style: buttonStyle, onClick: () => updates.current.run("later", program.version) }, "稍后提醒"),
          !program.busy && el("button", { style: buttonStyle, onClick: () => setProgram({}) }, "收起")),
        menu && el("div", { style: { display: "grid", gap: 4, marginTop: 4 } },
          el("button", { style: buttonStyle, onClick: () => openFile("builtin") }, "打开默认规则文件"),
          el("button", { style: buttonStyle, onClick: () => openFile("custom") }, "打开自定义规则文件")),
        ruleState.updateAvailable && (confirming
          ? el("div", {}, "更新将重置默认规则的改写、删除和清空。保留自定义规则，先备份现有默认文件。",
            el("button", { style: buttonStyle, onClick: () => {
              setConfirming(false); replace.current = true; setRevision(value => value + 1);
            } }, "确认更新"),
            el("button", { style: buttonStyle, onClick: () => setConfirming(false) }, "取消"))
          : el("button", { style: buttonStyle, disabled: ruleState.loading, onClick: () => setConfirming(true) }, "更新默认词典")),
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
      const rulesRequest = async (method, args = {}) => {
        const result = await ctx.connection.rpc.call("/api", `commandLens/${method}`, { args });
        if (!result.ok) throw new Error(result.error.message);
        return result.value;
      };
      const requestUpdate = input => rulesRequest("programUpdate", { input });
      const loadRules = update => rulesRequest(update ? "replaceDefaults" : "rules");
      const openRules = kind => rulesRequest(kind === "builtin" ? "openBuiltin" : "openCustom");
      ctx.sidebarRightTabs.register(definition);
      ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
        name: "sidebar.right.pane.tab",
        key: definition.id,
        inject: (sessionId) => ({ sessionId, eventSource: ctx.sessions.binding(sessionId)?.eventSource, loadRules, openRules, requestUpdate }),
      }, Panel));
    },
  };
}
