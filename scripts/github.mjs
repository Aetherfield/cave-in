import { readFileSync } from "node:fs";
import { isOurs } from "./report.mjs";

export const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
const repo = `${process.env.GITHUB_API_URL}/repos/${process.env.GITHUB_REPOSITORY}`;
const issue = `/issues/${event.issue.number}`;

async function api(method, path, body, allow = []) {
  const response = await fetch(repo + path, {
    method,
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
    body: body && JSON.stringify(body),
  });
  if (!response.ok && !allow.includes(response.status)) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
}

/** CI 在这个 Issue 里的那条核对评论，没有就是 undefined */
export async function ourComment() {
  for (let page = 1; ; page++) {
    const comments = await api("GET", `${issue}/comments?per_page=100&page=${page}`);
    const ours = comments.find((each) => each.user?.login === "github-actions[bot]" && isOurs(each.body));
    if (ours || comments.length < 100) return ours;
  }
}

/** 核对评论只留一条，重新核对就改它 */
export async function putComment(body) {
  const ours = await ourComment();
  if (ours) await api("PATCH", `/issues/comments/${ours.id}`, { body });
  else await say(body);
}

export const say = (body) => api("POST", `${issue}/comments`, { body });
export const addLabel = (name) => api("POST", `${issue}/labels`, { labels: [name] });
export const removeLabel = (name) => api("DELETE", `${issue}/labels/${name}`, undefined, [404]);
export const closeIssue = () => api("PATCH", issue, { state: "closed", state_reason: "completed" });

/** 客户端标签：打 confirmed 时一起记进名单 */
const CLIENTS = [
  ["官方网页", "1d76db", "用官方网页挖的"],
  ["hbcli", "5319e7", "用 hb-cli 挖的"],
  ["hbclimcp", "d93f0b", "用 hb-cli 的 MCP 挖的，算自动操作"],
  ["hbclilab", "8a63d2", "用 hb-cli-lab 挖的"],
  ["hbclilabmcp", "d93f0b", "用 hb-cli-lab 的 MCP 挖的，算自动操作"],
  ["hbclilabauto", "d93f0b", "用 hb-cli-lab 自动挖的，算自动操作"],
];
export const clientNames = CLIENTS.map(([name]) => name);

const LABELS = [
  ["checked", "0e8a16", "导播台核对过，等维护者看"],
  ["needs-info", "fbca04", "没核对成，要改一下 Issue"],
  ["confirmed", "b60205", "维护者确认，进名单"],
  ["revoked", "c5def5", "维护者撤销，移出名单"],
  ...CLIENTS,
];
/** 标签没有就建（422 是已经有了） */
export const ensureLabels = () =>
  Promise.all(LABELS.map(([name, color, description]) => api("POST", "/labels", { name, color, description }, [422])));
