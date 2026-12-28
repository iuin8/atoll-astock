# Atoll A股 Tab · atoll-astock

An A-share / index / ETF watchlist terminal for [Atoll](https://github.com/Ebullioscopic/Atoll)'s expanded notch. v4 keeps the Tonghuashun-inspired two-pane ledger from v3 and turns it into a **genuinely adaptive container**: the host only clamps to the real screen-safe area, the contentOnly web page fills whatever viewport it is given, and the page asks for a taller window when the watchlist needs more room. No fixed 638×360 page and no 420pt extension ceiling. Node.js serves a local-only dashboard embedded by Atoll; no build step, no external assets.

> **v4.0 · Adaptive container.** The page reports its desired NotchShape height through `POST /api/layout`:
> `desiredShapeHeight = 460 + max(0, 26 + clamp(n+1, 5, 12)×46 + 38 − 316)` for n watchlist rows.
> With the default three indices (or any n≤4) that is shape 460 → **482pt** open window on a physical notch (18pt shadow + 4pt bleed); with the eight-row list in the preview it is shape 622 → **644pt** (CGWindow measured on this Mac). The host clamps only against the shortest screen's safe visible height minus shadow/top inset. Requires our Atoll fork ([iuin8/Atoll](https://github.com/iuin8/Atoll), PR #1009 branch, latest `c95cf9b`) and our kit fork ([iuin8/AtollExtensionKit](https://github.com/iuin8/AtollExtensionKit), `c5958c2`). The official version has been archived; `/Applications/Atoll.app` on this Mac is the signed fork.

![A股 v4 自适应自选终端主界面（638×562 网页 / 690×644 窗口，8 只自选）](preview.png)

![A股 v4 全屏详情（自适应图高）](preview-detail.png)

![A股 v3/v4 添加自选搜索（搜索层填充实际视口）](preview-search.png)

![A股 v4 全屏 K 线详情](preview-kline.png)

## 功能

- **双栏主从自选终端（流体）**：左栏 `clamp(200px, 37%, 280px)` 自选表（名称/代码、现价、涨跌幅、分时 spark，行高 46）；右栏聚焦行情（分时/K线切换、随剩余高度伸缩的主图、成交量、固定全天轴、4×2 数据带）；主界面、详情、搜索都随宿主视口重排，无页面级滚动/裁切。
- **内容驱动的窗口高度**：页面按自选数量计算期望 shape 高度并通过 `POST /api/layout` 上报；后端节流调用 `atoll.updateNotchExperience`，真实窗口随之增高/回落（8 只 644pt，删到 7 只 598pt，加回 644pt——真机实测）。期望高度不依赖当前视口高度，resize 不会触发上报循环。
- **自选管理**：默认上证指数 / 科创50 / 创业板指；搜索添加 A 股、指数、ETF（中文、代码、拼音首字母）；上限 30；可删除、可拖动排序；顺序与名称保存在 `~/.atoll-astock/watchlist.json`（原子写、目录 0700 / 文件 0600、损坏文件备份恢复默认）。
- **添加自选**：顶栏「＋ 添加自选」/ 列表末尾添加行 / `/` 打开铺满视口的搜索层（`role=combobox`）。250ms 防抖、请求中止与序号、IME 组合保护、空/加载/错误重试/已添加 ✓、键盘 ↑↓ Enter Esc；添加采用乐观更新，失败回滚并提示。
- **编辑排序**：`编辑` 或 `E` 进入编辑态。仅从 6 点手柄拖动（Pointer Events + pointer capture，4px 阈值，ghost 随流体列宽、占位、插入指示线、上下 28px 热区自动滚动）；Esc / pointercancel / blur 取消不落盘；`Space/Enter` 拿起 → `↑↓` 移动 → `Space/Enter` 放下；live region 播报位置。
- **删除与撤销**：编辑态删除按钮或行焦点 `Delete/Backspace`；即时删除 + 5 秒单层撤销 toast（可 `⌘Z` / 点击撤销）。保存失败回滚到已确认列表并提示。删除/撤销会立即重新计算期望高度。
- **全屏详情**：点右栏展开或详情按钮进入铺满视口的 `role=dialog`；主图/成交量/价格轴/时间轴按实际容器测量绘制（不再固定 552×136），十字线 tooltip 按实测比例定位并夹在图表内、白价黄均 / 16 槽 15 分钟 K 线、4×2 八项数据；`←/→` 切换自选、`1/2` 切图、`Esc` 返回、背景 inert 与 focus trap。
- **状态完整**：加载骨架、空自选、行情缺失 `--`、图表缺键「加载中…」、空数组「暂无数据」、离线保留旧数据、恢复原位更新、reduced-motion；轮询只更新文本/属性，不重建行与焦点。
- **同花顺式视觉**：Obsidian Ledger 连续墨色账本、1px hairline 分区、暖金仅用于选中轨与操作强调、红涨绿跌 + ▲▼/正负号冗余、system fonts、tabular-nums、常态最小 10px（仅窄栏 compact 统计标签为 9px 的显式例外）、对比度经实算 ≥4.5:1。窄屏（<600px）自动切换紧凑价格、详情两行头与 4 列×2 行纵向统计格（仍高 48px，给图表留出空间）；视口高度 ≤290px 时隐藏非必要图例并收紧间距，保证主图仍可见、不重叠。

规范与验证：[docs/DESIGN-v4.md](docs/DESIGN-v4.md)（自适应容器契约）· [docs/LIVE-VALIDATION-v4.md](docs/LIVE-VALIDATION-v4.md)（真机记录）· [docs/REVIEW-v4.md](docs/REVIEW-v4.md)（独立评审）· [docs/RESEARCH-v3.md](docs/RESEARCH-v3.md)（第一性原理扫研）· v3 历史规范保留在 [docs/DESIGN-v3.md](docs/DESIGN-v3.md)、[docs/REVIEW-v3.md](docs/REVIEW-v3.md)。

## 高度与宽度契约

```text
Host:   screenAvailable = shortest visibleFrame.height − 18 shadow − topInset
        userMax       = extensionTabHeightLimitEnabled ? extensionTabHeightLimit : ∞   // Settings, default off
        effectiveMax  = max(baseHeight, min(screenAvailable, userMax))
        shapeHeight   = clamp(preferredHeight, baseHeight, effectiveMax)
        window        = shapeHeight + 18 shadow + 4 bleed (physical notch) / + 6 top offset (Dynamic Island)
Page:   visibleRows = clamp(n + 1, 5, 12)
        leftNeed    = 26 + visibleRows×46 + 38
        shape       = 460 + max(0, leftNeed − 316)        // n≤4→460, n=5→484, n=6→530, n=8→622, n≥11→760
        page        = shape − 60 (48 tab bar + 12 bottom inset)
```

- 宿主侧只按**真实屏幕安全区**限制；当前机器 visibleFrame 1130pt，可用 shape 远高于任意内容策略值；极矮屏回退 base，屏幕/Dock 变化会重新计算。宿主不再有 `extensionTabMaxPreferredHeight = 420`。
- **Kit 本身没有 420 上限**：我们 fork 了 [`iuin8/AtollExtensionKit`](https://github.com/iuin8/AtollExtensionKit)（main `c5958c2`）。`TabConfiguration.isValid` 对 `preferredHeight` 只要求正有限数（无 160–420 区间）；`AtollWidgetWebContentDescriptor.init` 也不再 clamp 到 420/640。宿主 `ExtensionDescriptorValidator` 直接调用 `descriptor.isValid`，**没有任何归一化副本或兼容绕过**。
- **用户可配置最大高度**：设置 → 扩展 → `Limit extension tab height`（默认关闭）。关闭时仅由屏幕安全区限制；开启后显示 `Maximum tab height` 滑块（360–1200pt，步长 20，默认 760pt），最终高度为 `min(屏幕安全区, 用户上限)` 且不低于基准高度。开关/滑块对当前打开的扩展 tab 实时生效（真机：6 项默认 690×552；上限 460→690×482；实时 600→552、400→422、760→552；关闭→552）。见 [docs/live-v5-settings-off.png](docs/live-v5-settings-off.png)、[docs/live-v5-settings-on.png](docs/live-v5-settings-on.png)、[docs/live-v5-limited-460.png](docs/live-v5-limited-460.png)。
- 后端 `INITIAL_SHAPE_HEIGHT = 420` 只是页面首次上报前的首帧 bootstrap 回退，不是上限；页面首次上报后即按内容高度更新（本机实测 622/644 生效）。
- 460/760 等数字是**内容设计策略**（舒适最小页高、最多同时展示 12 行），不是宿主/协议封顶：页面在约 520–1000 宽、280–760+ 高的宿主视口下均流体布局且不裁切/不重叠；超过 12 行时左侧列表内部滚动。**实际宿主最小页高为 400**（基线 shape 460 − 60 chrome），因此日常不会落到 280–300；300/320 与 280 是压力边界：300 高时主图约 14px（可操作但不以可读性为卖点），≤290 时隐藏非必要图例、280 高主图约 25px；推荐正常使用视口 ≥520×400。
- 宽度由宿主既有 notch 宽度设置决定（本机 690pt 窗口 / 638pt 网页面板）；扩展不请求宽度，但页面在所有宽度下使用 clamp/grid/flex 流体适配。
- 真机验证（2026-12-25，v4）：8 只自选 → **690×644**（shape 622，超过旧 420 上限）；删除 → **690×598**；搜索加回 → **690×644**；重启保持 644。详见 [docs/LIVE-VALIDATION-v4.md](docs/LIVE-VALIDATION-v4.md)。
- 真机验证（2026-12-28，v5 fork）：6 项默认 off → **690×552**；设置页开启上限默认 760 → 仍 552；滑块 460 → **690×482**（页面重排、footer 可见）；滑块实时 600→552、400→422、760→552；关闭开关 → 552。详见 [docs/LIVE-VALIDATION-v5.md](docs/LIVE-VALIDATION-v5.md)。

## 运行

需要 Node.js ≥ 22 与我们的 Atoll fork（`iuin8/Atoll`，分支 `fix/extension-web-content-rounded-corners`，v5 提交 `c95cf9b`）与 kit fork（`iuin8/AtollExtensionKit` `c5958c2`）。官方 Atoll 3.1.0 与旧 v3/v4 宿主不兼容（官方版/旧测试版已归档到 `~/.Trash/atoll-official-backup-20261228-130837/`）；本机 `/Applications/Atoll.app` 是 Apple Development 签名的 fork（证书 183461750@qq.com TFXJ66P5N7）。

```bash
git clone https://github.com/iuin8/atoll-astock.git
cd atoll-astock
npm start
```

启动日志打印仅监听 `127.0.0.1` 的预览地址：

```text
[17:08:21] 启动 A股 tab（展开刘海查看 K 线） · 设计预览 http://127.0.0.1:<port>/?preview=1
[17:08:21] A股 K线面板已注册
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
- `POST /api/layout` `{ desiredShapeHeight: number, rows?, viewportWidth?, viewportHeight? }` → `{ ok:true, desiredShapeHeight }`（立即返回，不等待 RPC）。仅 loopback Host、`application/json`（否则 415）、body ≤1024 字节（否则 413）、有限数且 160 ≤ h ≤ 4000（否则 400），四舍五入取整；其余字段仅作元数据忽略。后端将整份 descriptor 通过 `atoll.updateNotchExperience` 发送：最短间隔 120ms、单飞+pending 合并（只发最新）、失败 3s 后重试最新值；首帧前上报只更新期望值，present 后再补发；相同高度不重复发；失败不影响 HTTP/行情/自选。
- `GET /api/search?q=`（1–32 字符）→ `{ results:[{code,name,pinyin,type,market}] }`；服务端代理腾讯 smartbox，仅保留 `sh`/`sz` 的 `GP-A`/`ZS`/`ETF`，最多 12 条；上游超时 3.5s → 502 `{error}`。
- 行情路径：腾讯 `qt.gtimg.cn` 报价（动态自选代码批量请求，3s/30s 轮询）；分时 `web.ifzq.gtimg.cn` 按 code 懒加载，后台并发 ≤3、去重、失败保留旧图并退避，不阻塞报价；服务端 15 分钟 K 线聚合为 16 个固定槽（11:30→7，15:00→15）。
- 所有行情仅为展示，不构成投资建议。

## 测试

```bash
npm test
```

**147 tests / 147 pass / 0 fail / 0 skip**（2026-12-28，Chrome headless 真实执行；含 v5 宿主/kit 源码契约；本机存在 `host/Atoll` 与 `kit/AtollExtensionKit` checkout。公开 clone 不含宿主/kit 源码时，该项源码契约显式 skip，其余 146 项照常执行）：

- 纯函数/数据契约（market 25、state 11、watchlist-store-search 23）与 API 集成（server-contract 9、server-api 18）：临时复制 `index.js`、stub 外部 fetch/WebSocket、临时 `ATOLL_ASTOCK_HOME`，真实 HTTP 请求覆盖 `/data`、`/api/watchlist`、`/api/search`、`POST /api/layout` 的正常与全部错误分支（Host guard、415/413/400、160..4000 边界、四舍五入、不等待 RPC），以及动态 `atoll.updateNotchExperience` 的单飞/pending 只发最新/失败 3s 重试/pre-present 门控/同值去重（120ms 最小发送间隔由源码契约断言，不是计时测试；socket 断线重连重置为代码审查项，无行为测试）；不触碰真实 `~/.atoll-astock` 或网络。
- 静态契约（12）：流体 CSS/令牌、无固定 638×360/278/552×136/344×74 布局或 SVG 尺寸、无 JS 420 上限、POST /api/layout + ResizeObserver + rAF；宿主/kit 源码不变量（无 extensionTabMaxPreferredHeight、直接 isValid 无归一化、依赖 fork pin、visibleFrame clamp、用户上限+屏幕优先、contentOnly fillsAvailableHeight、屏幕变化重算）仅在本地存在 `host/Atoll` / `kit/AtollExtensionKit` checkout 时执行，公开 clone 中该用例显式 skip。
- 运行时 Chrome CDP（raw CDP，无 npm 依赖；缺 Chrome 时显式 skip，本机 0 skip）：原有主界面/详情/状态/自选/重排/实时套件 + 新增 **runtime-v4（9 项）**：多视口矩阵 638×760/530/400/320/300、560×400、760×650、900×760，以及窄屏 compact 520/540/560/600×300 与 520/638×280（主图 >0、无裁切/重叠、大数值不省略）、638×300+16 行列表内部滚动、按行数上报 460/484/530/576/622/668/714/760 + 删除/撤销、详情多视口（含 520×280/638×280 价格轴不溢出、时间/价格刻度 containment/不相交回归）、搜索、跨视口键盘+鼠标拖拽、上报失败 3s 重试与数量变化后的恢复（陈旧重试定时器清理是源码修复，由评审独立脚本验证，无专门仓库断言）。
- 独立评审：[docs/REVIEW-v5.md](docs/REVIEW-v5.md)（v5 fork Kit + 设置，release-ready YES）；[docs/REVIEW-v4.md](docs/REVIEW-v4.md)（v4 自适应容器）；v3 历史评审 [docs/REVIEW-v3.md](docs/REVIEW-v3.md)。

## 架构

- `index.js`：本地面板（随机 127.0.0.1 端口）+ Atoll localhost:9020 JSON-RPC WebSocket；自选加载/保存、动态报价/图表刷新、REST API、gzip 响应、v4 `/api/layout` → 节流 `updateNotchExperience`。
- `lib/market.js`：市场时间阶段、报价解析（缺失保持 NaN/null）、分钟点解析、16 槽 K 线聚合。
- `lib/state.js`：键值状态与快照、图表合并（失败保留旧图）、清理。
- `lib/watchlist.js` / `lib/watchlist-store.js`：自选校验规则与原子 JSON 持久化。
- `lib/search.js`：smartbox URL 与响应解析。
- `dashboard.html`：单文件原生 UI（HTML/CSS/JS/SVG），无外部资源、无 innerHTML 行情写入；流体 grid/flex、设计令牌、动态图表测量、ResizeObserver、`/api/layout` 上报。
- `test/`：node:test + raw CDP 验收；`docs/`：研究、设计、评审与真机记录。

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
- v5：`docs/REVIEW-v5.md`、`docs/LIVE-VALIDATION-v5.md`、`docs/live-v5-*.png`（Kit fork：`https://github.com/iuin8/AtollExtensionKit`；宿主 fork：`https://github.com/iuin8/Atoll`）
- v4：`docs/DESIGN-v4.md`、`docs/REVIEW-v4.md`、`docs/LIVE-VALIDATION-v4.md`、`docs/live-v4-*.png`
- v3 历史：`docs/RESEARCH-v3.md`、`docs/DESIGN-v3.md`、`docs/REVIEW-v3.md`、`docs/LIVE-VALIDATION-v3.md`、`docs/live-v3-*.png`
- `test/`、`preview*.png`、`ROADMAP.md`、`CHANGELOG.md`、`LICENSE`（MIT）

## 已知边界

- 需要我们的 Atoll fork（`iuin8/Atoll` PR #1009 分支，v5 `c95cf9b`）与 kit fork（`iuin8/AtollExtensionKit` `c5958c2`）；官方 Atoll 3.1.0 / v3 / v4 宿主不兼容。官方版与旧的 Atoll-Fix 已移到 `~/.Trash/atoll-official-backup-20261228-130837/`（可恢复）。
- 本机 `/Applications/Atoll.app` 现为 Apple Development 签名（Team WF6KJR6KXT），不是官方 Developer ID 签名；macOS 会把它视为新应用，首次启动会重新询问 Downloads/Bluetooth/Apple Music 等可选权限（本机已全部拒绝），Accessibility 需在系统设置中重新授予才能使用依赖它的 HUD/计时器等功能；A股扩展与核心 notch 不需要这些权限即可工作。
- 宽度不由扩展请求，仍由宿主既有 notch 宽度设置决定；页面在任意给定宽度流体适配，但不提供“内容驱动的窗口宽度”。
- 高度以自选数量驱动、最多同时展示 12 行；超过后列表内部滚动。没有用户手动拖拽调整 notch 大小的交互（宿主没有该能力）。高度 300/320 与 280 是压力边界而非舒适可读尺寸（300 高主图约 14px，≤290 会隐藏非必要图例）；实际宿主最小页高 400，推荐正常使用视口 ≥520×400。
- 自选是单机单用户文件；不做云同步/分组/多选/批量导入；列头点击按涨跌幅排序留待 v4.1。
- 30 只自选时 `/data` 含全部图表（gzip 后高熵合成实测约 65 KiB/响应，每 3s）；已先应用报价、后台并发 ≤3 补图，仍属本机带宽/解析余量优化项。
- 搜索来自未公开的腾讯 smartbox 接口；上游格式或可用性变化时面板显示错误并允许重试。
- 交易中 now 点与末分钟同槽时替换末点而非追加；交易中成交量为最后一分钟聚合值，不做逐笔重构。
- 详情退出为同步隐藏（优先焦点恢复）；进入纯 opacity 180ms，reduced-motion 下即时。
- Swift 单测 `NotchSizingTests` 已更新并由 build-for-testing 编译通过，但本轮未执行测试宿主（会启动第二个 GUI 应用）；建议 CI 运行。Dynamic Island 444/较高分支未在物理刘海机器上实测。
