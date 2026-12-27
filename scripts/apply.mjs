// 维护者打了 confirmed / revoked：改名单、提交、回一句。
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { clientNames } from "./clients.mjs";
import { closeIssue, event, ourComment, removeLabel, say } from "./github.mjs";
import { confirm, renderJson, renderText, revoke } from "./list.mjs";
import { parseReport, readMark, ReportError } from "./report.mjs";

const label = event.label.name;
const { number } = event.issue;
const branch = event.repository.default_branch;
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

/** 核对评论里的那一份；核对以后 Issue 又改成别人、别的局了就不认 */
async function checkedMark() {
  const comment = await ourComment();
  const mark = comment && readMark(comment.body);
  if (!mark) return null;
  try {
    const { hb, name } = parseReport(event.issue.body);
    return hb === mark.hb && name.toLowerCase() === mark.name.toLowerCase() ? mark : null;
  } catch (error) {
    if (error instanceof ReportError) return null;
    throw error;
  }
}

/** 改完推上去；别的 Issue 抢先推了就从最新的重来 */
function update(change, message) {
  git("config", "user.name", "github-actions[bot]");
  git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
  for (let attempt = 1; ; attempt++) {
    git("fetch", "origin", branch);
    git("reset", "--hard", `origin/${branch}`);
    const list = change(JSON.parse(readFileSync("list.json", "utf8")));
    writeFileSync("list.json", renderJson(list));
    writeFileSync("list.txt", renderText(list));
    if (!git("status", "--porcelain", "list.json", "list.txt")) return;
    git("add", "list.json", "list.txt");
    git("commit", "-m", message);
    try {
      git("push", "origin", `HEAD:${branch}`);
      return;
    } catch (error) {
      if (attempt === 5) throw error;
    }
  }
}

if (label === "confirmed") {
  const mark = await checkedMark();
  if (!mark) {
    await removeLabel("confirmed");
    await say("没有和现在的 Issue 对得上的核对记录，没进名单。编辑一下 Issue 重新核对，再打 `confirmed`。");
  } else {
    const clients = event.issue.labels.map((each) => each.name).filter((name) => clientNames.includes(name));
    update((list) => confirm(list, { ...mark, clients }, number, new Date().toISOString().slice(0, 10)), `名单：加入 ${mark.name}（#${number}）`);
    await removeLabel("revoked");
    await say(`\`${mark.name}\` 已进名单。`);
    await closeIssue();
  }
} else {
  update((list) => revoke(list, number), `名单：撤销 #${number}`);
  await removeLabel("confirmed");
  await say("这个 Issue 的记录已从名单撤掉。");
}
