import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { usageOf } from "../scripts/clients.mjs";
import { confirm, renderJson, renderText, revoke } from "../scripts/list.mjs";
import { analyze, parseReport, readMark, ReportError, reportComment } from "../scripts/report.mjs";

const HB = "b2a1e539-0000-4000-8000-000000000000";
const body = (link, name) => `### 导播台链接\n\n${link}\n\n### 用户名\n\n${name}\n\n### 哪里像自动操作\n\n一直没停\n### 用户名\n\nsomeone`;
const link = `https://hbweb-kddb.lafi.sh/v3/director?hb=${HB}`;

/** 照 kddb 的 game/worker/replay.mjs 拼一局：steady 每 1.05 秒一下，human 快慢不一 */
function replay() {
  const digs = [];
  for (let i = 0; i < 200; i++) digs.push({ u: 1, t: 1_000_000 + i * 1050 });
  let t = 1_000_000;
  for (let i = 0; i < 40; i++) digs.push({ u: 2, t: (t += i % 10 === 9 ? 90_000 : 1500 + (i % 7) * 900) });
  digs.push({ u: 1, t: digs[199].t, v: "pickaxe" });
  digs.sort((a, b) => a.t - b.t);
  return { v: 1, over: true, rules: { digInterval: 1 }, names: { 1: "Steady", 2: "human" }, digs: digs.map((dig, i) => ({ s: i + 1, c: 1, i: 0, k: "emerald", ...dig })) };
}

test("解析模板：两种导播台地址都认，后面重复的栏目不认", () => {
  assert.deepEqual(parseReport(body(link, "@Steady")), { hb: HB, name: "Steady" });
  assert.deepEqual(parseReport(body(link.replace("director?", "director.html?"), "Steady").replace(/\n/g, "\r\n")), { hb: HB, name: "Steady" });
});

test("没按模板、不是导播台、名字不对的都报给举报的人", () => {
  for (const bad of [null, "随便写写", body("https://evil.example/v3/director?hb=1", "a"), body("https://hbweb-kddb.lafi.sh/v3/?hb=1", "a"), body(`${link}/../x`, "a"), body(link, "a b"), body(link, "x --> y"), body(link, "_No response_ ")])
    assert.throws(() => parseReport(bad), ReportError, String(bad));
});

test("节奏：间隔、排名、一口气；道具炸开的不算间隔", () => {
  const { uid, name, pace, count, ranks } = analyze(replay(), "steady");
  assert.deepEqual([uid, name, pace.digs, pace.fastest, pace.median, pace.spread], [1, "Steady", 201, 1050, 1050, 0]);
  assert.deepEqual(pace.streak, { digs: 200, ms: 199 * 1050 });
  assert.equal(count, 2);
  assert.deepEqual(Object.values(ranks).map((each) => each.rank), [1, 1, 1, 1, 1]);
  assert.deepEqual(Object.values(analyze(replay(), "human").ranks).map((each) => each.rank), [2, 2, 2, 2, 2]);
  assert.equal(analyze(replay(), "human").pace.streak.digs, 10);
  assert.throws(() => analyze(replay(), "nobody"), ReportError);
});

test("hb-cli MCP：太快、一小时太多的排除，慢的少的排除不了", () => {
  const paced = (n, gap) => {
    const one = replay();
    one.digs = Array.from({ length: n }, (_, i) => ({ s: i + 1, u: 1, c: 1, i: 0, k: "coal", t: 1_000_000 + i * gap }));
    return analyze(one, "Steady").notMcp;
  };
  assert.match(paced(30, 1200), /29 次间隔/);
  assert.match(paced(60, 2500), /一小时里挖了 60 下/);
  assert.equal(paced(30, 2500), null);
  assert.equal(paced(60, 180_000), null);
});

test("只挖了一下也写得出评论", () => {
  const one = replay();
  one.digs = [one.digs[0]];
  assert.match(reportComment(HB, analyze(one, one.digs[0].u === 1 ? "Steady" : "human")), /只挖了 1 下/);
});

test("评论里藏的数据读得回来，进名单、合并、撤销", () => {
  const mark = readMark(reportComment(HB, analyze(replay(), "Steady")));
  assert.equal(mark.name, "Steady");
  let list = confirm([], mark, 3, "2026-12-27");
  list = confirm(list, mark, 3, "2026-12-27");
  list = confirm(list, { ...mark, name: "Renamed" }, 5, "2026-12-28");
  assert.deepEqual(list.map((e) => [e.uid, e.name, e.cases.map((c) => c.issue)]), [[1, "Renamed", [3, 5]]]);
  assert.equal(renderText(list), "Renamed\n");
  assert.equal(revoke(list, 5)[0].cases.length, 1);
  assert.deepEqual(revoke(revoke(list, 5), 3), []);
});

test("hb 遥测：写进评论和记录，没有、读不到分得开，乱七八糟的不收", () => {
  const result = analyze(replay(), "Steady");
  const usage = usageOf({ clients: { hbcli: 191, hbclimcp: 10, hbclilab: 0, "x --> @y": 3, "名字": 3, HBCLI: 1, half: 1.5 } });
  assert.deepEqual(usage, [["hbcli", 191], ["hbclimcp", 10], ["HBCLI", 1]]);
  const comment = reportComment(HB, result, usage);
  assert.match(comment, /`hbcli` 191 下，`hbclimcp` 10 下，`HBCLI` 1 下，一共 202 下；导播台里是 201 下/);
  assert.deepEqual(readMark(comment).usage, { hbcli: 191, hbclimcp: 10, HBCLI: 1 });
  const many = reportComment(HB, result, usageOf({ clients: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`c${i}`, 1])) }));
  assert.match(many, /还有 490 种，一共 500 下/);
  assert.equal(Object.keys(readMark(many).usage).length, 10);
  assert.match(reportComment(HB, result, []), /没有他在这一局的记录/);
  assert.match(reportComment(HB, result, null), /这次没读到/);
  for (const bad of [null, {}, { clients: [] }, { clients: "hbcli" }]) assert.throws(() => usageOf(bad));
});

test("仓库里的 list.txt 和 list.json 对得上", () => {
  const json = readFileSync(new URL("../list.json", import.meta.url), "utf8");
  const list = JSON.parse(json);
  assert.equal(renderJson(list), json);
  assert.equal(readFileSync(new URL("../list.txt", import.meta.url), "utf8"), renderText(list));
});
