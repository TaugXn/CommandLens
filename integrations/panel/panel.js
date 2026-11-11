import { renderCommandBox } from "./command-box.mjs";

const list = document.getElementById("records");
const status = document.getElementById("status");
let previous;

function element(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key === "style") Object.assign(node.style, value);
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== ""));
  return node;
}

async function update() {
  try {
    const response = await fetch("./records");
    if (!response.ok) throw new Error();
    const json = await response.text();
    if (json !== previous) {
      const records = JSON.parse(json);
      const openIds = new Set(Array.from(list.querySelectorAll("li > details[open]"),
        (details) => details.parentElement.dataset.recordId));
      list.replaceChildren(...records.map((record) => {
        const box = renderCommandBox(element, record);
        box.open = openIds.has(record.id);
        return element("li", { "data-record-id": record.id }, box);
      }));
      previous = json;
    }
    status.textContent = list.childElementCount ? "" : "当前会话暂无命令记录";
  } catch {
    status.textContent = "无法读取当前会话";
  } finally {
    setTimeout(update, 1_000);
  }
}

update();
