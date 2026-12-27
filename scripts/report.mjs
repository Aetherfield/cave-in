// 举报的解析、导播台数据的统计、评论的样子。都是纯函数，读导播台的 loadReplay 除外。

const KDDB = process.env.KDDB_ORIGIN ?? "https://hbweb-kddb.lafi.sh";
const DIRECTOR_HOST = "hbweb-kddb.lafi.sh";
const HONGBAO_ID = /^[A-Za-z0-9_-]{1,64}$/; // 和游戏站的 HONGBAO_ID 一样
const NAME = /^[\p{L}\p{N}_.-]{1,60}$/u;

/** 隔得比这久就算歇过了 */
const REST_MS = 60_000;
/** 冷却好了以后这么快又挖，算贴着冷却 */
const TIGHT_MS = 300;
/** 挖得比这少，不拿来和别人比 */
const ENOUGH_DIGS = 20;

/** 给举报的人看的错：写进评论里 */
export class ReportError extends Error {}

/** 取 Issue 表单里的一栏；同名的只认第一个 */
function field(body, label) {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const start = lines.indexOf(`### ${label}`);
  if (start < 0) throw new ReportError("这个 Issue 没有按模板填，请用「举报自动操作」模板重新提一个。");
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("### "));
  return rest.slice(0, end < 0 ? undefined : end).join("\n").trim();
}

export function parseReport(body) {
  const link = field(body ?? "", "导播台链接");
  const name = field(body, "用户名").replace(/^@/, "");
  let url;
  try {
    url = new URL(link);
  } catch {
    throw new ReportError("导播台链接不是一个网址。");
  }
  const hb = url.searchParams.get("hb") ?? "";
  if (url.host !== DIRECTOR_HOST || !/^\/v3\/director(\.html)?$/.test(url.pathname) || !HONGBAO_ID.test(hb))
    throw new ReportError(`导播台链接应该长这样：\`https://${DIRECTOR_HOST}/v3/director?hb=...\``);
  if (!NAME.test(name)) throw new ReportError("用户名那一栏只写一个 LINUX DO 用户名。");
  return { hb, name };
}

export const directorUrl = (hb) => `https://${DIRECTOR_HOST}/v3/director?hb=${hb}`;

export async function loadReplay(hb) {
  const url = `${KDDB}/v3/api/replay?hb=${hb}`;
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (response?.status === 401) throw new ReportError("这一局还没结束。结束以后随便编辑一下这个 Issue，会重新核对。");
    if (response?.status === 404) throw new ReportError("找不到这一局，看看链接是不是复制全了。");
    if (response?.ok) {
      const replay = await response.json();
      if (!replay.over) throw new ReportError("这一局还没结束。结束以后随便编辑一下这个 Issue，会重新核对。");
      return replay;
    }
    if (attempt === 3) throw new ReportError(`导播台暂时读不到（${response?.status ?? "连不上"}）。过一会儿编辑一下这个 Issue，会重新核对。`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
  }
}

const quantile = (sorted, q) => sorted[Math.floor((sorted.length - 1) * q)];
const median = (values) => quantile([...values].sort((a, b) => a - b), 0.5);

/** 一个人的节奏。用道具炸开的格子（v）不是自己一下一下挖的，不算间隔 */
function paceOf(digs, cooldown) {
  const times = digs.filter((dig) => !dig.v).map((dig) => dig.t);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const working = gaps.filter((gap) => gap <= REST_MS).sort((a, b) => a - b);
  let streak = { digs: 0, ms: 0 };
  for (let from = 0, i = 1; i <= times.length; i++) {
    if (i < times.length && times[i] - times[i - 1] <= REST_MS) continue;
    if (i - from > streak.digs) streak = { digs: i - from, ms: times[i - 1] - times[from] };
    from = i;
  }
  return {
    digs: digs.length,
    median: working.length ? quantile(working, 0.5) : null,
    spread: working.length ? quantile(working, 0.75) - quantile(working, 0.25) : null,
    tight: gaps.length ? gaps.filter((gap) => gap <= cooldown + TIGHT_MS).length / gaps.length : null,
    streak,
    gaps,
  };
}

export function analyze(replay, name) {
  // 改过名的人，名字以这一局里的为准；认人用数字编号
  const found = Object.entries(replay.names).filter(([, each]) => each.toLowerCase() === name.toLowerCase());
  if (found.length !== 1 || !NAME.test(found[0][1])) throw new ReportError("这一局里没有这个用户名挖过矿，核对一下拼写（要用户名，不是昵称）。");
  const [uid, realName] = found[0];
  const cooldown = (replay.rules.digInterval ?? 1) * 1000;
  const byPlayer = new Map();
  for (const dig of [...replay.digs].sort((a, b) => a.s - b.s)) {
    if (!byPlayer.has(dig.u)) byPlayer.set(dig.u, []);
    byPlayer.get(dig.u).push(dig);
  }
  const mine = byPlayer.get(Number(uid)) ?? [];
  const others = [...byPlayer]
    .filter(([u, digs]) => u !== Number(uid) && digs.length >= ENOUGH_DIGS)
    .map(([, digs]) => paceOf(digs, cooldown))
    .filter((pace) => pace.median !== null);
  return {
    uid: Number(uid),
    name: realName,
    cooldown,
    pace: paceOf(mine, cooldown),
    first: mine[0]?.s,
    last: mine.at(-1)?.s,
    others: others.length && {
      count: others.length,
      digs: median(others.map((p) => p.digs)),
      median: median(others.map((p) => p.median)),
      spread: median(others.map((p) => p.spread)),
      tight: median(others.map((p) => p.tight)),
      streakDigs: median(others.map((p) => p.streak.digs)),
      streakMs: median(others.map((p) => p.streak.ms)),
    },
  };
}

const seconds = (ms) => (ms === null ? "—" : `${(ms / 1000).toFixed(2)} 秒`);
const percent = (x) => (x === null ? "—" : `${Math.round(x * 100)}%`);
const minutes = (ms) => `${(ms / 60_000).toFixed(1)} 分钟`;

const MARK = "<!-- cave-in";
/** 评论里藏一份核对过的数据：打标签时按这一份写名单，和维护者看到的是同一份 */
export const markOf = (data) => `${MARK} ${JSON.stringify(data)} -->`;
export const isOurs = (body) => body.startsWith(MARK);
export function readMark(body) {
  const json = body.match(/^<!-- cave-in (\{.*?\}) -->/)?.[1];
  return json ? JSON.parse(json) : null;
}

export function reportComment(hb, result) {
  const { pace, others, cooldown } = result;
  const row = (label, own, rest) => `| ${label} | ${own} | ${others ? rest(others) : "—"} |`;
  const buckets = [[cooldown + TIGHT_MS, "贴着冷却"], [cooldown + 1000, "慢不到 1 秒"], [cooldown + 5000, "慢 1～5 秒"], [REST_MS, "更久"], [Infinity, "歇了一分钟以上"]];
  let from = -Infinity;
  const spread = buckets.map(([to, label]) => {
    const count = pace.gaps.filter((gap) => gap > from && gap <= to).length;
    from = to;
    return `| ${label} | ${count} |`;
  });
  return [
    markOf({ hb, uid: result.uid, name: result.name, digs: pace.digs, median: pace.median, spread: pace.spread, tight: pace.tight, streak: pace.streak }),
    `**导播台核对过了**：\`${result.name}\`（编号 ${result.uid}）在[这一局](${directorUrl(hb)})挖了 ${pace.digs} 下，从第 ${result.first} 挖到第 ${result.last} 挖。这一局的冷却是 ${cooldown / 1000} 秒。`,
    "",
    `| | 他 | 其他人的中位数${others ? `（${others.count} 人）` : ""} |`,
    "|---|---|---|",
    row("挖了几下", pace.digs, (o) => o.digs),
    row("间隔中位数", seconds(pace.median), (o) => seconds(o.median)),
    row("间隔波动（四分位距）", seconds(pace.spread), (o) => seconds(o.spread)),
    row("贴着冷却挖的", percent(pace.tight), (o) => percent(o.tight)),
    row("最长一口气", `${pace.streak.digs} 下，${minutes(pace.streak.ms)}`, (o) => `${o.streakDigs} 下，${minutes(o.streakMs)}`),
    "",
    "<details><summary>间隔分布</summary>",
    "",
    "| 间隔 | 次数 |",
    "|---|---|",
    ...spread,
    "",
    "</details>",
    "",
    ...(pace.digs < ENOUGH_DIGS ? [`只挖了 ${pace.digs} 下，这些数字看不出什么。`, ""] : []),
    "是不是自动操作由维护者看过回放再定：打 `confirmed` 进名单，不是就直接关掉。",
  ].join("\n");
}

export const problemComment = (message) => `${MARK} -->\n**没核对成**：${message}`;
