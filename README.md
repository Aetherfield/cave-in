# cave-in

[矿洞夺宝](https://github.com/LeUKi/kddb)自动操作黑名单，给发红包的人填。

## 用名单

- [`list.txt`](list.txt)：一行一个 LINUX DO 用户名，复制就能用
- [`list.json`](list.json)：完整记录，带用户编号、对应的 Issue 和那一局的数据

直接读：

```
https://raw.githubusercontent.com/Aetherfield/cave-in/main/list.txt
```

## 举报

等那一局结束，从游戏里打开「导播台」复制地址，[提一个 Issue](https://github.com/Aetherfield/cave-in/issues/new?template=report.yml)。

CI 会去读这一局的导播台，确认这个人挖过，再把他的节奏和同局排名贴出来：最短间隔、中位数、波动、最长一口气挖了多久。

## 什么算自动操作

- **MCP 算**（`hbclimcp`、`hbclilabmcp`）：挖哪一格是 AI 选的，本人授权过也算
- **lab 的自动模式算**（`hbclilabauto`）
- 别的由维护者看过回放再定

## 维护

| 标签 | 效果 |
|---|---|
| `confirmed` | 进名单，关掉 Issue |
| `revoked` | 撤掉这个 Issue 的记录，没有别的记录就移出名单 |
| 客户端标签 | 打 `confirmed` 时一起记进 `list.json` |

客户端标签：

| 标签 | 用什么挖的 |
|---|---|
| `官方网页` | 红包站上的网页 |
| `hbcli` | [hb-cli](https://github.com/Aetherfield/hb-cli) |
| `hbclimcp` | hb-cli 的 MCP |
| `hbclilab` | hb-cli-lab |
| `hbclilabmcp` | hb-cli-lab 的 MCP |
| `hbclilabauto` | hb-cli-lab 自动挖 |

hb 遥测里有这个人这一局的记录时，CI 会自动打上 hb 的标签；三方客户端报的名字只写在评论里。别的自己打，不确定就不打，打完再打 `confirmed`。

不是自动操作的，直接关掉 Issue。被误判的人在原来的 Issue 里回复就行。

跑测试：`node --test`，不用装依赖。
