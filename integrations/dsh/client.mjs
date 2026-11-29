const definition = {
  id: "command-lens/dsh",
  kind: "command-lens",
  title: () => "命令透镜",
  guide: [{ id: "command-lens", title: () => "命令透镜", description: () => "查看当前会话的命令与文件操作记录", order: 30 }],
};

function sidebarPlugin(React, rules) {
  const { createElement: el, useMemo, useSyncExternalStore, useLayoutEffect, useRef } = React;
  const empty = { entries: [] };
  const emptySource = { getSnapshot: () => empty, subscribe: () => () => {} };
  function Panel({ sessionId, eventSource }) {
    const store = eventSource ?? emptySource;
    const getSnapshot = useMemo(() => store.getSnapshot.bind(store), [store]);
    const subscribe = useMemo(() => store.subscribe.bind(store), [store]);
    const snapshot = useSyncExternalStore(subscribe, getSnapshot);
    const records = useMemo(() => commandRecords(sessionId, fromDsh(sessionId, snapshot.entries), rules), [sessionId, snapshot]);
    const list = useRef(null);
    const scroll = useRef({ sessionId, follow: true, top: 0 });
    useLayoutEffect(() => {
      if (scroll.current.sessionId !== sessionId) scroll.current = { sessionId, follow: true, top: 0 };
      if (list.current) list.current.scrollTop = scroll.current.follow ? list.current.scrollHeight : scroll.current.top;
    }, [records, sessionId]);
    if (!records.length) return el("p", { style: { margin: 12 } }, "当前会话暂无记录");
    return el("ol", {
      ref: list,
      onScroll: ({ currentTarget: node }) => {
        scroll.current = { sessionId, top: node.scrollTop, follow: node.scrollHeight - node.scrollTop - node.clientHeight <= 2 };
      },
      "aria-label": "当前会话的操作记录",
      style: { listStyle: "none", padding: "0 10px", margin: 0, height: "100%", overflow: "auto" },
    }, records.map((record) => el("li", {
      key: record.id,
      style: { borderBottom: "1px solid var(--dsw-alias-border-l3, #8885)" },
    }, renderCommandBox(el, panelRecord(record)))));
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
