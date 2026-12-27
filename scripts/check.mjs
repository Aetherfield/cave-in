// Issue 提了、改了：读那一局的导播台，把这个人的节奏写成评论。
import { addLabel, ensureLabels, event, putComment, removeLabel } from "./github.mjs";
import { analyze, loadReplay, parseReport, problemComment, ReportError, reportComment } from "./report.mjs";

await ensureLabels();
let comment;
let ok = true;
try {
  const { hb, name } = parseReport(event.issue.body);
  comment = reportComment(hb, analyze(await loadReplay(hb), name));
} catch (error) {
  if (!(error instanceof ReportError)) throw error;
  comment = problemComment(error.message);
  ok = false;
}
await putComment(comment);
await addLabel(ok ? "checked" : "needs-info");
await removeLabel(ok ? "needs-info" : "checked");
