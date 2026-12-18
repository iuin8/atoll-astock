# Atoll A股 Tab · atoll-astock

An A-share market dashboard for [Atoll](https://github.com/Ebullioscopic/Atoll)'s expanded notch. It registers an **A股** tab with live SSE Composite, STAR 50 and ChiNext quotes, intraday sparklines, 15-minute candlesticks and a hover/crosshair detail view. Node.js serves a local-only dashboard that Atoll embeds; no Electron and no build step.

> **Known limitation (v1.13.0):** on stock Atoll the 168pt content fits the 228pt notch window so the footer and rounded bottom are complete, but that leaves no room for the bottom shadow, so the notch shadow is clipped. Host PR [#1009](https://github.com/Ebullioscopic/Atoll/pull/1009) adds the proper AppKit web mask and window sizing. See [ROADMAP.md](ROADMAP.md).

把 **上证 / 科创50 / 创业板** 做成 Atoll 展开态里的 **A股 tab**：收起刘海完全不显示，展开后点 A股，看到三张实时行情卡，可在 **分时曲线 / 15 分钟 K 线** 间切换，点卡片还能打开详情。

按同花顺的规则做：**卡片和详情都默认固定全天时间轴（09:30–15:00）**，卡片保留 `全天 / 自适应` 切换；详情白色价格线 + 黄色均价 + 量柱 + 悬停十字线，K 线作为第二视图。A股 tab 请求 200pt，但窗口 228pt 分配为 tab bar ~48pt + 内容 168pt + 底部 notch padding 12pt；web 精确使用 **168pt**，宿主用 AppKit 容器 mask 做 22pt 圆角裁剪，页面 stage 用同样的 22pt。

![实时分时面板](preview.png)

点卡片打开的详情层：

![指数详情](preview-detail.png)

## 设计说明

- 三张等宽卡片，横向排列，和 Atoll Stats 一致。
- 顶部：日期（12/18）+ 状态胶囊（交易中 / 午间休市 / 已收盘）+ 更新时间。
- 卡片：名称 / 代码、现价、涨跌点数与百分比、全天分时迷你图或 K 线；底部 09:30 / 11:30·13:00 / 15:00 三个刻度。
- 分时：白色价格线 + 黄色均价 + 蓝色渐变面积 + 昨收虚线 + 量柱；末点跟随现价 3 秒更新。
- K 线：15 分钟实体 + 影线 + 量柱，红涨绿跌；最后一根 K 线也会跟随现价更新。
- 详情：固定全天时间轴，带 10:30 / 14:00 刻度和午休分隔线；悬停显示时间 / 价格 / 涨跌幅，K 线显示开高低收。
- 详情数据：4×2 数据卡包含今开 / 昨收 / 最高 / 最低 / 成交量 / 成交额 / 振幅 / 时间。
- 整体透明背景，玻璃卡片贴合刘海黑色底；hover 有轻微上浮和描边提亮。
- 数据：行情 3 秒、分时/K 线数据 30 秒（非交易时段自动降频）。

## 交互

- 右上角 **分时 / K线** 切换，快捷键 `1` / `2`；旁边 **全天 / 自适应** 只切卡片尺度，默认全天。
- 详情内移动鼠标看十字线；`Esc`、点背景或右上角 × 关闭。
- 点任意卡片打开详情；`Esc`、点背景或右上角 × 关闭。
- 详情分时始终固定全天时间轴；卡片默认也固定，`自适应` 只作为小尺寸下的可读性备选。

## 架构

不是把整页塞进 Atoll 的 20 KB WebView：

- `index.js` 启动一个只监听 `127.0.0.1` 的本地 HTTP 面板（随机端口）。
- A股 tab 200pt、web 内容 **168pt**：228pt 窗口 = 顶部 tab bar ~48pt + 内容 168pt + notch 底部 padding 12pt。web 180pt 时 footer 已经完整，但多出的 12pt 把 NotchShape 的圆角底边推到窗口下方，窗口只能在底部按矩形裁切；缩到 168pt 后 notch 底部 12pt padding 和 24pt 圆角回到窗口内。
- 168pt 下卡片通过 `@media (max-height: 200px)` 压缩 padding/价格/图表，sparkline 与 footer 完整；详情通过 `@media (max-height: 240px)` 使用 74pt 图表 + 紧凑 8 项数据。
- A股 tab 的 `webContent` 只放一个 meta refresh，导航到本地面板；面板需要 `allowLocalhostRequests`。
- 面板页面每 3 秒 `fetch('/data')`；数据里同时带行情、15 分钟 OHLC 和分钟分时，页面只重画 SVG，不重载 WebView。
- Atoll RPC 只负责注册 / 移除 tab；不参与每次行情刷新。

这样 tab 页面不闪、不重载，分时和 K 线都能画得比内联 HTML 更精细。

## 已知问题（v1.13.0）

- **底部阴影被窗口裁剪**：168pt 页面让 228pt 窗口里的 tab bar、内容和 notch 圆角完整显示；代价是窗口没有多余的 28pt 阴影 padding，Notch 阴影在底部被裁剪。圆角、footer、卡片和详情本身完整。
- 宿主 PR [#1009](https://github.com/Ebullioscopic/Atoll/pull/1009) 用 AppKit 容器 mask 裁 WKWebView，并在 extension payload 到达后同步窗口高度；合并后可以用更大的内容和完整阴影。
- 当前扩展不依赖该 PR，在 stock Atoll 上即可完整显示圆角。

## 运行

```bash
git clone https://github.com/iuin8/atoll-astock.git
cd atoll-astock
npm start
```

启动日志会打印本地面板地址，例如：

```text
[15:15:37] 启动 A股 tab（展开刘海查看 K 线） · 设计预览 http://127.0.0.1:<port>/?preview=1
[15:15:37] A股 K线面板已注册
```

把日志里的预览地址直接在浏览器打开（已带 `?preview=1`）就是黑底效果；tab 自己是透明底，贴合刘海。改 `dashboard.html` 后重启进程即可。

Atoll 设置 → Extensions 需要开：

1. **Enable third-party extensions**
2. **Allow extension notch experiences**
3. **Show extension tabs**
4. **Allow interactive web content**（分时/K线面板需要）

展开刘海后，A股 tab 是最右侧那个趋势线图标（Atoll tab 只显示图标，不显示文字）：

![A股 tab 位置](tab-location.png)

点一次后想让它成为悬停展开的默认页，在 Atoll 设置里搜 **Open to**，选 **Remember last tab**。

## 开机常驻（可选）

launchd 不读 shell 的 PATH，所以要写 Node 的绝对路径。先确认：

```bash
which node   # 记下绝对路径，例如 /opt/homebrew/bin/node
```

创建 `~/Library/LaunchAgents/com.fa.atoll-astock.plist`（把 `REPLACE_WITH_NODE_BIN` 和 `REPLACE_WITH_REPO_PATH` 换成你的实际路径）：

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

- `index.js`：行情抓取、RPC、本地面板服务
- `dashboard.html`：A股面板 UI（HTML/CSS/SVG，无外部依赖）
- `preview.png`：分时视图
- `preview-detail.png`：点卡片后的详情层
- `preview-kline.png`：K 线视图
- `tab-location.png`：A股 tab 在 Atoll tab bar 里的位置

## 数据

- 行情：腾讯 `qt.gtimg.cn`，GBK，3 秒
- 分时 / K 线：腾讯分时 `web.ifzq.gtimg.cn`，1 分钟价格 + 累计成交量聚合 15 分钟 OHLC/量，30 秒；页面用现价补最后一分钟和最后一根 K 线
- 仅作展示，不构成投资建议
