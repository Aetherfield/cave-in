// 客户端标签，和 hb 遥测。

/** 打 confirmed 时一起记进名单 */
export const CLIENTS = [
  ["官方网页", "1d76db", "用官方网页挖的"],
  ["hbcli", "5319e7", "用 hb-cli 挖的"],
  ["hbclimcp", "d93f0b", "用 hb-cli 的 MCP 挖的，算自动操作"],
  ["hbclilab", "8a63d2", "用 hb-cli-lab 挖的"],
  ["hbclilabmcp", "d93f0b", "用 hb-cli-lab 的 MCP 挖的，算自动操作"],
  ["hbclilabauto", "d93f0b", "用 hb-cli-lab 自动挖的，算自动操作"],
];
export const clientNames = CLIENTS.map(([name]) => name);

const TELEMETRY = process.env.TELEMETRY_URL ?? "https://hb-telemetry.abnt.it";

/** 他在这一局用 hb 的什么挖了几下，比如 [["hbcli", 116]]；没有记录是 []，读不到是 null */
export async function hbUsage(hb, uid) {
  try {
    const response = await fetch(`${TELEMETRY}/usage?hb=${hb}&uid=${uid}`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`回了 ${response.status}`);
    return usageOf(await response.json());
  } catch (error) {
    console.warn(`::warning::hb 遥测读不到：${error.message}`);
    return null;
  }
}

/** 客户端自己报的名字，区分大小写，和遥测服务的规矩一样 */
const NAME = /^[A-Za-z0-9]{1,32}$/;

/** 三方客户端的名字也收；挖得多的在前 */
export function usageOf(body) {
  if (!body?.clients || typeof body.clients !== "object" || Array.isArray(body.clients)) throw new Error("格式不对");
  return Object.entries(body.clients)
    .filter(([name, n]) => NAME.test(name) && Number.isSafeInteger(n) && n > 0)
    .sort((a, b) => b[1] - a[1]);
}
