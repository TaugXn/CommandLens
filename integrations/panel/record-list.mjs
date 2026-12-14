import { renderCommandBox } from "./command-box.mjs";

function element(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key === "ref") value(node);
    else if (key === "style") Object.assign(node.style, value);
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== ""));
  return node;
}

export function replaceRecordList(list, records) {
  const scroller = list.ownerDocument.scrollingElement;
  const focused = list.ownerDocument.activeElement;
  const focusId = focused.closest("li")?.dataset.recordId;
  const section = focused.closest("[data-section]")?.dataset.section;
  const previousTop = scroller.scrollTop;
  const follow = !list.childElementCount || scroller.scrollHeight - previousTop - scroller.clientHeight <= 2;
  const previous = new Map(Array.from(list.children, row => [row.dataset.recordId, row]));
  list.replaceChildren(...records.map(record => {
    const old = previous.get(record.id);
    const signature = JSON.stringify(record);
    if (old?.signature === signature) return old;
    const box = renderCommandBox(element, record);
    box.open = old?.firstElementChild.open ?? false;
    const row = element("li", { "data-record-id": record.id }, box);
    row.signature = signature;
    for (const details of row.querySelectorAll("details[data-section]")) {
      details.open = old?.querySelector('[data-section="' + details.dataset.section + '"]')?.open ?? false;
    }
    return row;
  }));
  if (focusId) {
    const row = [...list.children].find(item => item.dataset.recordId === focusId);
    row?.querySelector(section ? '[data-section="' + section + '"] summary' : "summary")?.focus({preventScroll:true});
  }
  scroller.scrollTop = follow ? scroller.scrollHeight : previousTop;
}
