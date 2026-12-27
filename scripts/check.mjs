// Issue 提了、改了：读那一局的导播台，把这个人的节奏写成评论；hb 遥测里有他，就打上客户端标签。
import { clientNames, hbUsage } from "./clients.mjs";
import { addLabel, ensureLabels, event, ourComment, putComment, removeLabel } from "./github.mjs";
import { analyze, loadReplay, parseReport, problemComment, readMark, ReportError, reportComment } from "./report.mjs";

await ensureLabels();
let comment;
let ok = true;
let clients = [];
let same = false;
const before = readMark((await ourComment())?.body ?? "");
try {
  const { hb, name } = parseReport(event.issue.body);
  const result = analyze(await loadReplay(hb), name);
  const usage = await hbUsage(hb, result.uid);
  comment = reportComment(hb, result, usage);
  // 只给认识的打标签：三方客户端的名字是自己起的
  clients = (usage ?? []).map(([client]) => client).filter((client) => clientNames.includes(client));
  same = before?.hb === hb && before.uid === result.uid;
} catch (error) {
  if (!(error instanceof ReportError)) throw error;
  comment = problemComment(error.message);
  ok = false;
}
await putComment(comment);
await addLabel(ok ? "checked" : "needs-info");
await removeLabel(ok ? "needs-info" : "checked");
// 换了人、换了局、没核对成：以前打的客户端标签不算数了
if (before && !same)
  for (const { name } of event.issue.labels) if (clientNames.includes(name)) await removeLabel(encodeURIComponent(name));
for (const client of clients) await addLabel(client);
