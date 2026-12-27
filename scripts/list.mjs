// 名单：list.json 是完整记录，list.txt 从它生成，一行一个用户名。

/** 记一笔。同一个人按编号合在一起，名字用最新的 */
export function confirm(list, mark, issue, date) {
  const { uid, name, ...evidence } = mark;
  const next = structuredClone(list);
  let entry = next.find((each) => each.uid === uid);
  if (!entry) next.push((entry = { uid, name, cases: [] }));
  entry.name = name;
  entry.cases = [...entry.cases.filter((each) => each.issue !== issue), { issue, date, ...evidence }].sort((a, b) => a.issue - b.issue);
  return next.sort((a, b) => a.uid - b.uid);
}

/** 撤掉一个 Issue 的记录；一笔都不剩的人移出名单 */
export function revoke(list, issue) {
  return list
    .map((entry) => ({ ...entry, cases: entry.cases.filter((each) => each.issue !== issue) }))
    .filter((entry) => entry.cases.length > 0);
}

export const renderJson = (list) => `${JSON.stringify(list, null, 2)}\n`;
export const renderText = (list) => list.map((entry) => `${entry.name}\n`).sort().join("");
