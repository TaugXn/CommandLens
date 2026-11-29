import { replaceRecordList } from "./record-list.mjs";

const list = document.getElementById("records");
const status = document.getElementById("status");
let previous;
const recordsUrl = `./records${window.location.search}`;

async function update() {
  try {
    const response = await fetch(recordsUrl);
    if (!response.ok) throw new Error();
    const json = await response.text();
    if (json !== previous) {
      replaceRecordList(list, JSON.parse(json), document.querySelector("main").dataset.host);
      previous = json;
    }
    status.textContent = list.childElementCount ? "" : "当前会话暂无记录";
  } catch {
    status.textContent = "无法读取当前会话";
  } finally {
    setTimeout(update, 1_000);
  }
}

update();
