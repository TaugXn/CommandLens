const definition = {
  id: "command-lens/dsh",
  kind: "command-lens",
  title: () => "命令透镜",
  guide: [{ id: "command-lens", title: () => "命令透镜", description: () => "查看当前会话最近执行的命令", order: 30 }],
};

function sidebarPlugin(React, rules) {
  const { createElement: el, useMemo, useSyncExternalStore } = React;
  const empty = { entries: [] };
  const emptySource = { getSnapshot: () => empty, subscribe: () => () => {} };
  function Panel({ sessionId, eventSource }) {
    const store = eventSource ?? emptySource;
    const getSnapshot = useMemo(() => store.getSnapshot.bind(store), [store]);
    const subscribe = useMemo(() => store.subscribe.bind(store), [store]);
    const snapshot = useSyncExternalStore(subscribe, getSnapshot);
    const records = useMemo(() => commandRecords(sessionId, fromDsh(sessionId, snapshot.entries), rules), [sessionId, snapshot]);
    if (!records.length) return el("p", { style: { margin: 12 } }, "当前会话暂无命令记录");
    return el("ol", {
      "aria-label": "当前会话最近执行的命令",
      style: { listStyle: "none", padding: "0 10px", margin: 0, height: "100%", overflow: "auto" },
    }, records.map((record) => el("li", {
      key: record.id,
      style: { borderBottom: "1px solid var(--dsw-alias-border-l3, #8885)" },
    }, renderCommandBox(el, {
      command: record.fullCommand,
      summary: record.explanation.summary,
      status: statusLabels[record.status],
      exitCode: record.exitCode,
      output: record.output,
      outputTruncated: record.outputTruncated || record.hostOutputTruncated,
    }))));
  }

  return {
    inject: ["slots", "sessions", "sidebarRightTabs"],
    apply(ctx) {
      ctx.sidebarRightTabs.register(definition);
      ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
        name: "sidebar.right.pane.tab",
        key: definition.id,
        inject: (sessionId) => ({ sessionId, eventSource: ctx.sessions.binding(sessionId)?.eventSource }),
      }, Panel));
    },
  };
}
