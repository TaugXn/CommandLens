import { renderCommandBox } from "./command-box.mjs";

function element(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key === "style") Object.assign(node.style, value);
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== ""));
  return node;
}

export function replaceRecordList(list, records, host) {
  const scroller = list.ownerDocument.scrollingElement;
  const previousTop = scroller.scrollTop;
  const follow = !list.childElementCount || scroller.scrollHeight - previousTop - scroller.clientHeight <= 2;
  const openIds = new Set(Array.from(list.querySelectorAll("li > details[open]"),
    (details) => details.parentElement.dataset.recordId));
  const sections = new Map(Array.from(list.querySelectorAll("li"), (row) => [row.dataset.recordId,
    new Set(Array.from(row.querySelectorAll("details[data-section][open]"), (details) => details.dataset.section))]));
  list.replaceChildren(...records.map((record) => {
    const box = renderCommandBox(element, record, host);
    box.open = openIds.has(record.id);
    const row = element("li", { "data-record-id": record.id }, box);
    for (const details of row.querySelectorAll("details[data-section]")) details.open = sections.get(record.id)?.has(details.dataset.section) ?? false;
    return row;
  }));
  scroller.scrollTop = follow ? scroller.scrollHeight : previousTop;
}
