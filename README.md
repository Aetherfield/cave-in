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

CI 会去读这一局的导播台，确认这个人挖过，再把他的节奏和同局其他人放在一起贴出来：间隔、波动、贴着冷却挖的比例、最长一口气挖了多久。

算不算自动操作由维护者看过回放再定。

## 维护

| 标签 | 效果 |
|---|---|
| `confirmed` | 进名单，关掉 Issue |
| `revoked` | 撤掉这个 Issue 的记录，没有别的记录就移出名单 |

不是自动操作的，直接关掉 Issue。被误判的人在原来的 Issue 里回复就行。

跑测试：`node --test`，不用装依赖。
