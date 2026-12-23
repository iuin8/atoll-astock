# Atoll A股 Tab · atoll-astock

An A-share / index / ETF watchlist terminal for [Atoll](https://github.com/Ebullioscopic/Atoll)'s expanded notch. v3 replaces the fixed three-card dashboard with a Tonghuashun-inspired two-pane ledger: a drag-sortable watchlist on the left and a focused quote workspace on the right, plus a full-screen crosshair detail view. Node.js serves a local-only dashboard embedded by Atoll; no build step, no external assets.

> **v3.0 · 638×360 自选终端.** Tab requests `preferredHeight=420` (NotchShape) / `webContent.preferredHeight=360`; the default physical-notch window opens at **442pt** (420 + 18pt shadow + 4pt bleed), Dynamic Island 444pt. Requires the Atoll host changes in [PR #1009](https://github.com/Ebullioscopic/Atoll/pull/1009) (adaptive window, AppKit mask, taller extension ceiling). No 260pt fallback.

![A股 v3 自选终端主界面](preview.png)

![A股 v3 全屏详情](preview-detail.png)

![A股 v3 添加自选搜索](preview-search.png)

## 功能

- **双栏主从自选终端**：左 236pt 自选表（名称/代码、现价、涨跌幅、44×18 分时 spark），右 368pt 聚焦行情（34px 现价、分时/K线切换、344×74 主图、成交量、固定全天轴、4×2 数据带）。
- **自选管理**：默认上证指数 / 科创50 / 创业板指；搜索添加 A 股、指数、ETF（中文、代码、拼音首字母）；上限 30；可删除、可拖动排序；顺序与名称保存在 `~/.atoll-astock/watchlist.json`（原子写、目录 0700 / 文件 0600、损坏文件备份恢复默认）。
- **添加自选**：顶栏「＋ 添加自选」/ 列表末尾添加行 / `/` 打开全舞台搜索层（`role=combobox`）。250ms 防抖、请求中止与序号、IME 组合保护、空/加载/错误重试/已添加 ✓、键盘 ↑↓ Enter Esc；添加采用乐观更新，失败回滚并提示。
- **编辑排序**：`编辑` 或 `E` 进入编辑态。仅从 6 点手柄拖动（Pointer Events + pointer capture，4px 阈值，ghost、占位、插入指示线、上下热区自动滚动）；Esc / pointercancel / blur 取消不落盘；`Space/Enter` 拿起 → `↑↓` 交换 → `Space/Enter` 放下；live region 播报位置。
- **删除与撤销**：编辑态删除按钮或行焦点 `Delete/Backspace`；即时删除 + 5 秒单层撤销 toast（可 `⌘Z` / 点击撤销）。保存失败回滚到已确认列表并提示。
- **全屏详情**：点右栏展开或详情按钮进入 638×360 `role=dialog`；552×136 主图、十字线吸附 tooltip、白价黄均 / 16 槽 15 分钟 K 线、价格轴、4×2 八项数据；`←/→` 在自选间切换、`1/2` 切图、`Esc` 返回，背景 inert 与 focus trap。
- **状态完整**：加载骨架、空自选、行情缺失 `--`、图表缺键「加载中…」、空数组「暂无数据」、离线保留旧数据、恢复原位更新、reduced-motion；轮询只更新文本/属性，不重建行与焦点。
- **同花顺式视觉**：Obsidian Ledger 连续墨色账本、1px hairline 分区、行 46pt、暖金仅用于选中轨与操作强调、红涨绿跌 + ▲▼/正负号冗余、system fonts、tabular-nums、最小 10px、对比度经实算 ≥4.5:1。

完整扫盲、设计规范与验收清单见 [docs/RESEARCH-v3.md](docs/RESEARCH-v3.md) 与 [docs/DESIGN-v3.md](docs/DESIGN-v3.md)；v2 规范保留在 [docs/DESIGN.md](docs/DESIGN.md) 作为历史记录。

## 高度契约

```text
NotchShape 420 = tab bar ~48 + page 360 + notch bottom padding 12
Window     442 = shape 420 + standard shadow 18 + 4pt screen bleed   (physical notch)
Window     444 = shape 420 + standard shadow 18 + 6pt top offset      (Dynamic Island)
```

- `preferredHeight` 是 **NotchShape 高度**，不是页面高度；页面视口实际为 **638 × 360**。
- 宿主 PR #1009 为扩展 tab 放宽独立上限 `extensionTabMaxPreferredHeight = 420`，同时受 `AtollExtensionKit` 的 tab 校验（`preferredHeight ≤ 420`）约束，并按最短屏幕可用高度钳制（屏幕高 − 18pt 阴影 − 顶部 inset）。
- 窗口大小跟随扩展请求，自适应触发于 `currentView`、`activeExperiences` 与 `selectedExtensionExperienceID` 变化；不再使用统计页的 132pt 行高预算。
- 本机真机验证（2026-12-18，v2 320 shape）记录见 [docs/LIVE-VALIDATION.md](docs/LIVE-VALIDATION.md)；v3 的 420 shape 真机记录见 [docs/LIVE-VALIDATION-v3.md](docs/LIVE-VALIDATION-v3.md)。

## 运行

需要 Node.js ≥ 22 与包含 PR #1009 最新提交（高度上限 420）的 Atoll 测试构建。

```bash
git clone https://github.com/iuin8/atoll-astock.git
cd atoll-astock
npm start
```

启动日志打印仅监听 `127.0.0.1` 的预览地址：

```text
[12:38:28] 启动 A股 tab（展开刘海查看 K 线） · 设计预览 http://127.0.0.1:<port>/?preview=1
[12:38:28] A股 K线面板已注册
```

Atoll 设置 → Extensions 需开启：

1. **Enable third-party extensions**
2. **Allow extension notch experiences**
3. **Show extension tabs**
4. **Allow interactive web content**

A股 tab 是 tab bar 最右侧的趋势线图标。

## 自选与 API

- 自选文件：`~/.atoll-astock/watchlist.json`（可用 `ATOLL_ASTOCK_HOME` 覆盖目录）。首次运行默认三指数；可删空，再通过「添加自选」恢复。
- `GET /data` → `{ phase, updatedAt, lastSuccessAt, online, lastError, watchlist:[{code,name,type}], quotes:[...对齐顺序], charts:{[code]:{candles,minute,updatedAt}} }`。JSON 在客户端支持 gzip 时压缩（`Vary: Accept-Encoding`），无 CORS 头。
- `PUT /api/watchlist` `{ items:[{code,name,type}] }` → `{ ok:true, snapshot }`；仅接受 `application/json`、同源 `Origin`（127.0.0.1/localhost 本端口）、≤32 KiB、严格校验 code/name/type 与 ≤30 上限；原子落盘后刷新动态行情与新增图表。错误返回 400/403/413/415/500 的 JSON `{error}`。
- `GET /api/search?q=`（1–32 字符）→ `{ results:[{code,name,pinyin,type,market}] }`；服务端代理腾讯 smartbox，仅保留 `sh`/`sz` 的 `GP-A`/`ZS`/`ETF`，最多 12 条；上游超时 3.5s → 502 `{error}`。
- 行情路径：腾讯 `qt.gtimg.cn` 报价（动态自选代码批量请求，3s/30s 轮询）；分时 `web.ifzq.gtimg.cn` 按 code 懒加载，后台并发 ≤3、去重、失败保留旧图并退避，不阻塞报价；服务端 15 分钟 K 线聚合为 16 个固定槽（11:30→7，15:00→15）。
- 所有行情仅为展示，不构成投资建议。

## 测试

```bash
npm test
```

- 纯函数/数据契约：`lib/market.js`、`lib/state.js`、`lib/watchlist.js`、`lib/watchlist-store.js`、`lib/search.js`（node:test，零第三方依赖）。
- API 集成：临时复制 `index.js`、stub 外部 fetch/WebSocket、临时 `ATOLL_ASTOCK_HOME`，真实 HTTP 请求覆盖 `/data`、`/api/watchlist`、`/api/search` 正常与全部错误分支；不触碰真实 `~/.atoll-astock` 或网络。
- 静态契约 + Chrome headless/CDP（raw CDP，无 npm 依赖；缺 Chrome 时显式 skip）：638×360@2x 主界面/详情/搜索/编辑几何、搜索添加、IME/竞态、失败回滚、拖拽排序、键盘排序、自动滚动、删除撤销、持久化顺序、离线保留、reduced-motion、a11y。
- 独立评审：[docs/REVIEW-v3.md](docs/REVIEW-v3.md)。

## 架构

- `index.js`：本地面板（随机 127.0.0.1 端口）+ Atoll localhost:9020 JSON-RPC WebSocket；自选加载/保存、动态报价/图表刷新、REST API、gzip 响应。
- `lib/market.js`：市场时间阶段、报价解析（缺失保持 NaN/null）、分钟点解析、16 槽 K 线聚合。
- `lib/state.js`：v3 键值状态与快照、图表合并（失败保留旧图）、清理。
- `lib/watchlist.js` / `lib/watchlist-store.js`：自选校验规则与原子 JSON 持久化。
- `lib/search.js`：smartbox URL 与响应解析。
- `dashboard.html`：单文件原生 UI（HTML/CSS/JS/SVG），无外部资源、无 innerHTML 行情写入。
- `test/`：node:test + raw CDP 验收；`docs/`：扫盲、设计、评审与真机记录。

## 开机常驻（可选）

launchd 不读 shell 的 PATH，需 Node 绝对路径：

```bash
which node   # 例如 /opt/homebrew/bin/node
```

创建 `~/Library/LaunchAgents/com.fa.atoll-astock.plist`（替换 `REPLACE_WITH_NODE_BIN` 与 `REPLACE_WITH_REPO_PATH`）：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.fa.atoll-astock</string>
  <key>ProgramArguments</key>
  <array>
    <string>REPLACE_WITH_NODE_BIN</string>
    <string>REPLACE_WITH_REPO_PATH/index.js</string>
  </array>
  <key>WorkingDirectory</key><string>REPLACE_WITH_REPO_PATH</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/tmp/atoll-astock.log</string>
  <key>StandardErrorPath</key><string>/tmp/atoll-astock.err.log</string>
</dict>
</plist>
```

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.fa.atoll-astock.plist
launchctl kickstart -k gui/$(id -u)/com.fa.atoll-astock
```

停止并移除：

```bash
launchctl bootout gui/$(id -u)/com.fa.atoll-astock
rm ~/Library/LaunchAgents/com.fa.atoll-astock.plist
```

## 文件

- `index.js`、`lib/*.js`、`dashboard.html`
- `docs/RESEARCH-v3.md`、`docs/DESIGN-v3.md`、`docs/REVIEW-v3.md`、`docs/LIVE-VALIDATION-v3.md`
- `test/`、`preview*.png`、`ROADMAP.md`、`CHANGELOG.md`、`LICENSE`（MIT）

## 已知边界

- 依赖 Atoll PR #1009（自适应窗口 + AppKit mask + 扩展高度上限）；没有该提交的 stock Atoll 会裁切 360pt 页面，v3 不提供旧高度降级。
- `preferredHeight` 上限 420 由 AtollExtensionKit tab 校验决定；如需更高需先升级 kit/host 契约。
- 自选是单机单用户文件；不做云同步/分组/多选/批量导入；列头点击按涨跌幅排序留待 v3.1。
- 30 只自选时 `/data` 含全部图表（gzip 后高熵合成实测约 65 KiB/响应，每 3s）；已先应用报价、后台并发 ≤3 补图，仍属本机带宽/解析余量优化项。
- 搜索来自未公开的腾讯 smartbox 接口；上游格式或可用性变化时面板显示错误并允许重试。
- 交易中 now 点与末分钟同槽时替换末点而非追加；交易中成交量为最后一分钟聚合值，不做逐笔重构。
- 详情退出为同步隐藏（优先焦点恢复）；进入纯 opacity 180ms，reduced-motion 下即时。
