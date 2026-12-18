# Atoll A股 Tab · atoll-astock

An A-share market dashboard for [Atoll](https://github.com/Ebullioscopic/Atoll)'s expanded notch: live SSE Composite, STAR 50 and ChiNext cards, professional intraday / 15-minute K-line charts, and a full-height crosshair detail view. Node.js serves a local-only dashboard that Atoll embeds; no Electron, no build step, no external assets.

> **v2.0 · 260pt high-screen redesign.** The 168pt compromise is gone. The tab requests a **320pt NotchShape** (`tab.preferredHeight=320`) with a **260pt page** (`webContent.preferredHeight=260`), rendered at the real **638 × 260** viewport. This version requires the Atoll host changes in [PR #1009](https://github.com/Ebullioscopic/Atoll/pull/1009) (adaptive extension window + AppKit web mask); there is no compatibility fallback to the old 168pt layout.

![A股 260pt 分时主界面](preview.png)

![A股 260pt 全屏分时详情](preview-detail.png)

![A股 260pt 全屏 K 线详情](preview-kline.png)

## 高度契约

```text
NotchShape 320 = tab bar ~48 + page 260 + notch bottom padding 12
Window     342 = shape 320 + standard shadow 18 + 4pt screen bleed   (physical notch)
Window     344 = shape 320 + standard shadow 18 + 6pt top offset      (Dynamic Island)
```

- `tab.preferredHeight` is the **NotchShape height**, not the page height. Atoll clamps it to `[baseSize.height, baseSize.height + statsAdditionalRowHeight]` = `[200, 332]` on standard layouts.
- Standard bottom shadow padding is **18pt**; minimalistic is 12pt. There is no 28pt shadow and no 348pt window target.
- The page itself is exactly `638 × 260` at the current tab width; the tab bar, bottom padding and host shadow are outside the web view. The CSS does not re-subtract them.
- The window follows the requested shape adaptively: `currentView`, extension payload arrival and `selectedExtensionExperienceID` all trigger a resize in the host PR.

## 设计方向 · Obsidian Tape

借鉴专业行情终端的层级与读图效率，不复制品牌：

- **价格是主角**：卡片 30px 现价，详情 36px 现价；涨跌用红涨绿跌，同时带 `▲/▼/—`、正负号和文字 aria-label，不靠颜色单一编码。
- **固定全天时间轴**：分时固定 09:30–15:00（午休压缩到 50% 分隔线）；卡片可切 `全天 / 自适应`，详情永远固定全天。
- **三卡布局**：198×176 三张指数卡（间距 10px）：名称/代码、30px 现价、涨跌、白价黄均线 + 面积 + 量柱、迷你时间轴；K 线用 16 个 15 分钟槽。
- **全屏详情**：覆盖整个 638×260，而不是居中弹窗。大价格、主图（552×86）、成交量（552×18）、右侧价格轴、5 个时间刻度、4×2 八项数据（今开/昨收/最高/最低/成交量/成交额/振幅/时间）。
- **十字线**：详情内指针移动显示贯穿主图与量区的竖线、水平线、吸附点；分时 tooltip 含时间/价格/涨跌幅/均价/量，K 线含开高低收/量；自动翻转并夹在绘图区内。
- **键盘与焦点**：`1` / `2` 切分时/K线；详情内 `←` / `→` 循环切换上证 → 科创50 → 创业板；`Esc` / × 关闭并恢复来源卡片焦点；Tab/Shift+Tab 在详情内循环；背景 `inert`。
- **状态完整**：加载 skeleton、交易中、午间休市、已收盘、未开盘/休市、空数据、单指数缺图、断线保留旧数据并冻结时间、恢复原位更新；轮询不重建 DOM、不闪烁。
- **可访问性**：系统字体、最小 10px、tabular-nums、正文/次要/三级文本在合成底色上的对比度目标 ≥4.5:1；`role=dialog`、`aria-modal`、`aria-live`、`role=img` 动态图表标签、focus-visible、`prefers-reduced-motion`。

完整规范、预算表、tokens 与验收清单见 [docs/DESIGN.md](docs/DESIGN.md)。

## 运行

需要 Node.js ≥ 22 与带 PR #1009 的 Atoll 测试构建（本机测试安装为 `/Applications/Atoll-Fix.app`）。

```bash
git clone https://github.com/iuin8/atoll-astock.git
cd atoll-astock
npm start
```

启动日志会打印只监听 `127.0.0.1` 的预览地址：

```text
[16:23:14] 启动 A股 tab（展开刘海查看 K 线） · 设计预览 http://127.0.0.1:<port>/?preview=1
[16:23:16] A股 K线面板已注册
```

Atoll 设置 → Extensions 需要开启：

1. **Enable third-party extensions**
2. **Allow extension notch experiences**
3. **Show extension tabs**
4. **Allow interactive web content**

A股 tab 是 tab bar 最右侧的趋势线图标：

![A股 tab 位置](tab-location.png)

## 测试

```bash
npm test
```

- 纯函数与数据契约：`lib/market.js`（行情时间阶段、分钟解析、16 槽 K 线聚合、格式化）；服务端分桶为 0–15，11:30 归 7、15:00 归 15，不再产生 18 个边界桶。
- 静态契约：无高度断点/旧 168/200 hack、无外链资源、无 `innerHTML` 行情注入、最小字号、ARIA/IDs/landmarks、脚本可解析、无新增 npm 依赖。
- 运行时（本机 Chrome headless，缺 Chrome 时优雅 skip）：638×260@2x 卡片/详情几何、分时/K线、十字线、键盘与 focus trap、状态与离线恢复、560/760 响应式、0 应用 console error。
- 独立评审报告：[docs/REVIEW.md](docs/REVIEW.md)。
- 真机自适应验证（Atoll-Fix，实测窗口 342pt / 视口 638×260）：[docs/LIVE-VALIDATION.md](docs/LIVE-VALIDATION.md)。

## 架构

- `index.js`：本地 HTTP 面板（随机端口）+ Atoll localhost:9020 JSON-RPC WebSocket；行情/分时/K 线抓取、缓存与 `/data` 快照。
- `lib/market.js`：纯市场逻辑（含腾讯字段解析/16 槽聚合），供服务端与 `node:test` 共用。
- `lib/state.js`：纯状态迁移与 `/data` 快照（online/lastSuccessAt/lastError、失败保留旧图）。
- `dashboard.html`：单文件原生 UI（HTML/CSS/JS/SVG），无外部资源。
- 数据：腾讯行情 `qt.gtimg.cn`（GBK，3 秒、非交易时段降频）；分时 `web.ifzq.gtimg.cn`（30 秒；服务端聚合 15 分钟 OHLC/量）。仅作展示，不构成投资建议。
- `/data` 契约：`{ phase, updatedAt, lastSuccessAt, online, lastError, quotes[], candles[], minute[] }`；`minute[i] = [HHmm, price, cumulativeVolume]`；`candles[i] = { slot, open, high, low, close, volume }`，`slot` 为 0–15。

## 开机常驻（可选）

launchd 不读 shell 的 PATH，需要 Node 的绝对路径：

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

- `index.js`：行情、RPC、本地面板与 RPC 注册
- `lib/market.js`：纯函数与 16 槽 K 线聚合
- `lib/state.js`：在线/离线状态与快照纯函数
- `dashboard.html`：260pt 高屏 UI
- `docs/DESIGN.md`：设计规范与验收清单
- `docs/REVIEW.md`：独立评审报告
- `test/`：node:test 与 Chrome headless 验收测试
- `preview.png` / `preview-detail.png` / `preview-kline.png`
- `ROADMAP.md` / `CHANGELOG.md` / `LICENSE`（MIT）

## 已知边界

- 没有 PR #1009 的 stock Atoll 不会按 320pt shape 自适应窗口，260pt 页面会被旧窗口裁剪；v2.0 不提供 168pt 兼容模式。
- 扩展高度上限由宿主 clamp 到 332pt shape；页面内容如需更高，应先扩展宿主的高度策略。
- 详情均价为分钟价简单累计均值（源数据无逐分钟成交额）；交易中 now 点与最后分钟同槽时替换末点，不重复计入均值。
- 单个指数分时接口失败时保留上一次成功图表；当前不单独标记该图为 stale（价格仍在刷新时整体保持在线）。
- 退出详情采用同步隐藏以优先保证焦点恢复与无残影；进入为 180ms opacity。