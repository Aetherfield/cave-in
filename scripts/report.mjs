// 举报的解析、导播台数据的统计、评论的样子。都是纯函数，读导播台的 loadReplay 除外。

const KDDB = process.env.KDDB_ORIGIN ?? "https://hbweb-kddb.lafi.sh";
const DIRECTOR_HOST = "hbweb-kddb.lafi.sh";
const HONGBAO_ID = /^[A-Za-z0-9_-]{1,64}$/; // 和游戏站的 HONGBAO_ID 一样
const NAME = /^[\p{L}\p{N}_.-]{1,60}$/u;

/** 隔得比这久就算歇过了 */
const REST_MS = 60_000;
/**
 * 原版 hb-cli MCP 挖不了这么快、这么多：两下至少隔 2 秒，每批最多 10 下，每小时最多授权 3 次
 * （hb-cli 的 internal/mcpserver/kddb.go）。都留了余量给网络和跨整点的那一批。
 */
const MCP_GAP_MS = 1500;
const MCP_HOUR_DIGS = 40;
/** 挖得比这少，不拿来和别人比 */
const ENOUGH_DIGS = 20;

/** 遥测里的客户端最多写几种：名字是自己报的，能报很多个 */
const USAGE_SHOWN = 10;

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
function paceOf(digs) {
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
    fastest: working.length ? working[0] : null,
    streak,
    times,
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
  const pace = paceOf(mine);
  // 同局挖够了的人，他自己也算
  const field = [...byPlayer.values()].filter((digs) => digs.length >= ENOUGH_DIGS).map(paceOf).filter((each) => each.median !== null);
  const compare = (pick, order) => {
    const values = field.map(pick);
    const own = pick(pace);
    return {
      median: values.length ? median(values) : null,
      rank: mine.length < ENOUGH_DIGS || own === null ? null : 1 + values.filter((value) => (value - own) * order < 0).length,
    };
  };
  return {
    uid: Number(uid),
    name: realName,
    cooldown,
    pace,
    first: mine[0]?.s,
    last: mine.at(-1)?.s,
    count: field.length,
    ranks: {
      digs: compare((each) => each.digs, -1),
      fastest: compare((each) => each.fastest, 1),
      median: compare((each) => each.median, 1),
      spread: compare((each) => each.spread, 1),
      streak: compare((each) => each.streak.digs, -1),
    },
    notMcp: notMcp(pace),
  };
}

/** 为什么不会是原版 hb-cli MCP 挖的；排除不了是 null。只管 hb-cli，不管 lab */
function notMcp({ gaps, times }) {
  const quick = gaps.filter((gap) => gap < MCP_GAP_MS).length;
  if (quick > 0) return `有 ${quick} 次间隔不到 ${MCP_GAP_MS / 1000} 秒`;
  let most = 0;
  for (let from = 0, to = 0; to < times.length; to++) {
    while (times[to] - times[from] > 3_600_000) from++;
    most = Math.max(most, to - from + 1);
  }
  return most > MCP_HOUR_DIGS ? `一小时里挖了 ${most} 下` : null;
}

const seconds = (ms) => (ms === null ? "—" : `${(ms / 1000).toFixed(2)} 秒`);
const minutes = (ms) => `${(ms / 60_000).toFixed(1)} 分钟`;

const MARK = "<!-- cave-in";
/** 评论里藏一份核对过的数据：打标签时按这一份写名单，和维护者看到的是同一份 */
export const markOf = (data) => `${MARK} ${JSON.stringify(data)} -->`;
export const isOurs = (body) => body.startsWith(MARK);
export function readMark(body) {
  const json = body.match(/^<!-- cave-in (\{.*?\}) -->/)?.[1];
  return json ? JSON.parse(json) : null;
}

/** usage 是 hb 遥测（clients.mjs 的 hbUsage） */
export function reportComment(hb, result, usage) {
  const { pace, cooldown, ranks, count } = result;
  const row = (label, own, rank, show, end) => `| ${label} | ${own} | ${rank.median === null ? "—" : show(rank.median)} | ${rank.rank === null ? "—" : `第 ${rank.rank} ${end}`} |`;
  const plain = (value) => value;
  const buckets = [[cooldown + 500, "冷却 + 0.5 秒以内"], [cooldown + 1000, "冷却 + 0.5～1 秒"], [cooldown + 5000, "冷却 + 1～5 秒"], [REST_MS, "更久"], [Infinity, "歇了一分钟以上"]];
  let from = -Infinity;
  const distribution = buckets.map(([to, label]) => {
    const n = pace.gaps.filter((gap) => gap > from && gap <= to).length;
    from = to;
    return `| ${label} | ${n} |`;
  });
  return [
    markOf({ hb, uid: result.uid, name: result.name, digs: pace.digs, fastest: pace.fastest, median: pace.median, spread: pace.spread, streak: pace.streak, ...(usage?.length ? { usage: Object.fromEntries(usage.slice(0, USAGE_SHOWN)) } : {}) }),
    `**导播台核对过了**：\`${result.name}\`（编号 ${result.uid}）在[这一局](${directorUrl(hb)})挖了 ${pace.digs} 下，从第 ${result.first} 挖到第 ${result.last} 挖。这一局的冷却是 ${cooldown / 1000} 秒。`,
    "",
    `| | 他 | 同局中位数 | 排名（${count} 人） |`,
    "|---|---|---|---|",
    row("挖了几下", pace.digs, ranks.digs, plain, "多"),
    row("最短间隔", seconds(pace.fastest), ranks.fastest, seconds, "短"),
    row("间隔中位数", seconds(pace.median), ranks.median, seconds, "短"),
    row("间隔波动（四分位距）", seconds(pace.spread), ranks.spread, seconds, "整齐"),
    row("最长一口气", `${pace.streak.digs} 下，${minutes(pace.streak.ms)}`, ranks.streak, (n) => `${n} 下`, "多"),
    "",
    "<details><summary>间隔分布</summary>",
    "",
    "| 间隔 | 次数 |",
    "|---|---|",
    ...distribution,
    "",
    "</details>",
    "",
    ...(pace.digs < ENOUGH_DIGS ? [`只挖了 ${pace.digs} 下，这些数字看不出什么。`, ""] : []),
    `**hb 遥测**：${usageText(usage, pace.digs)}`,
    "",
    `**只看间隔**：${result.notMcp ? `${result.notMcp}，不会全是原版 hb-cli MCP 挖的（lab 另说）。` : "只看间隔，排除不了 hb-cli MCP。"}官方网页会在冷却好的那一刻自动补发，手快的人间隔也很整齐；hb-cli 终端不补发，会慢一个网络来回。`,
    "",
    "维护者看过回放，核对客户端标签（遥测里有的已经打上了，别的不确定就不打），再打 `confirmed` 进名单。不是自动操作就直接关掉。",
  ].join("\n");
}

function usageText(usage, digs) {
  if (!usage) return "这次没读到。";
  if (!usage.length) return "没有他在这一局的记录。没有记录不代表没用 hb。";
  const total = usage.reduce((sum, [, n]) => sum + n, 0);
  const rest = usage.length - USAGE_SHOWN;
  return `${usage.slice(0, USAGE_SHOWN).map(([name, n]) => `\`${name}\` ${n} 下`).join("，")}${rest > 0 ? `，还有 ${rest} 种` : ""}，一共 ${total} 下；导播台里是 ${digs} 下。`;
}

export const problemComment = (message) => `${MARK} -->\n**没核对成**：${message}`;
