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

export function replaceRecordList(list, records) {
  const openIds = new Set(Array.from(list.querySelectorAll("li > details[open]"),
    (details) => details.parentElement.dataset.recordId));
  list.replaceChildren(...records.map((record) => {
    const box = renderCommandBox(element, record);
    box.open = openIds.has(record.id);
    return element("li", { "data-record-id": record.id }, box);
  }));
}
