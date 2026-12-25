# REVIEW-v4 · 独立评审：自适应容器（Adaptive Container）

> 评审者：reviewer-v4（独立评审，非实现者）。日期：2026-12-25（Asia/Shanghai）。
> 评审对象：工作区 `<workspace>` 的 `extensions/atoll-astock`（v4 未提交变更）与 `host/Atoll`（v4 未提交 diff）；task-22。
> 最终快照（17:50）：`index.js` md5 `301ec1bc6e7270b7a611e6efd3e65891`；`dashboard.html` md5 `5e065fbfe75f0edc7e40d471e840fb2f`；`test/runtime-v4.test.mjs` md5 `5256a5f2a9d7ff215be05dde749a86eb`；`test/runtime.test.mjs` md5 `483776b61f92090e83d1343431a057a1`；`README.md` md5 `8896e2b0f5f7824a9eccd8b81b19f4ce`；`CHANGELOG.md` md5 `76a779d564a92e5a2674a40b978ad91b`；`docs/DESIGN-v4.md` md5 `a8e8bf5b7b77a04c198988704fe6ed70`；`docs/LIVE-VALIDATION-v4.md` md5 `e86a87159b99e5c16c0ac26906acfea0`；`package.json` md5 `b520d95e0210f38815ccbdad712629df`。
> 本评审只写本文件；未改生产代码/测试/宿主，未 commit/push，未重启真实服务或操作桌面。

## 0. 结论（复审后）

**release-ready = YES（无未关闭的 P0/P1/P2 阻塞项；剩余均为已披露/非阻塞 P3）**

- 初评发现 **1 项 P1 blocker**（窄/矮视口主图归零、裁切重叠，详见 §5.2），已上报 lead；ui-engineer/QA 修复后，评审者用**独立 headless 脚本**在最终文件（`dashboard.html` md5 `5e065fbf…`）上复测：520/540/560/600×300 主图 14px 且带 viewBox、520/560/600/638/1000×280 主图 25px、`#focusChart` 无裁切、plot/量/时间轴/数据带互不重叠、大数值不省略、无页面滚动；详情 520/560/600/638×280、520/638×300、520×400、900×760 价格轴 3 标签全部在容器内且 `scrollHeight==clientHeight`、5 个时间刻度在容器内、时间/价格刻度零相交、footer 在视口内。**P1-1 关闭。**
- 自己运行最终测试：`npm test` **147 tests / 147 pass / 0 fail / 0 skip，39.682s**；`node --test test/runtime-v4.test.mjs` **9 / 9 pass / 0 skip，19.421s**（含原 7 项 + 2 项 P1 回归，含刻度/价格轴断言）；另单独运行 `server-api` 18/18、`server-contract` 9/9、`static-contract` 12/12。
- 宿主侧 >420 归一化校验经逐字段源码核对（含 kit 源码）**只放宽高度、不放宽其它字段**；NaN/±Inf/负数/过小均被拒；没有可利用绕过。宿主高度 clamp 已无 420 上限；`contentOnly` 只影响该分支，standard/minimalistic 无回归；`webContent.preferredHeight` 在 contentOnly 下不约束视口（真机 622→562 佐证）。
- `/api/layout` 信任边界、立即 200 不等待 RPC、单飞/120ms 节流/pending 只发最新/3s 重试/重连重置/关闭清定时器均经代码与测试核实；不存在旧尺寸覆盖新尺寸或无限循环的竞态；无法借该接口拖垮行情/自选。
- 剩余非阻塞项（§5.4）：后端 `layoutPending`/`layoutFailedShape` 死状态与永久失败时每 3s 无界重试；`ROW_H=46` 双写；`visibleFrame` 对顶部锚定窗口偏保守；kit/standard/minimalistic 仍固定高度（范围外、已披露）；Swift 单测只编译未执行且 >420 路径个别字段缺用例；`host/Atoll` 改动仍为未提交工作树、PR #1009 是否已包含无法由评审者验证；窄/矮修复只做了 headless 验证（修改后未重跑真机，638×562 真机路径不受影响）。均为 P3，不阻塞发布。

## 1. 评审范围与验证方式

- 阅读：`docs/DESIGN-v4.md`、`docs/LIVE-VALIDATION-v4.md`、`README.md`、`CHANGELOG.md`、`index.js`、`dashboard.html`、tests（`runtime-v4`、`runtime`、`server-api`、`server-contract`、`static-contract`、既有 runtime 测试与 support）、`host/Atoll` 5 个文件的未提交 diff，以及 `AtollExtensionKit` pin `23d843e` 的校验/描述符源码（DerivedData SourcePackages checkout）。
- 自己运行：`cd extensions/atoll-astock && npm test` → **147 / 147 pass / 0 fail / 0 skip，39.682s**；`node --test test/runtime-v4.test.mjs` → **9 / 9 pass / 0 skip，19.421s**；`server-api` 18/18、`server-contract` 9/9、`static-contract` 12/12。全部为最终代码快照（17:50 哈希见上）。
- 独立 headless 补充测量（未改任何测试/生产文件；使用 `test/support/chrome.mjs` 的 `launchBrowser` + `test/support-v3/server.mjs` fixture，经 stdin 执行；使用含大数值 `volume: 6558700, amount: 15187500` 的 fixture）：主界面 520/540/560/600×300、520/560/600/638/1000×280、638/1000×300、900×760；详情 520/560/600/638×280、520/638×300、520×400、900×760；搜索 520×280。
- 独立验证 P3-1：`layoutMode=error` 下首报失败后 0.36s 改变行数并恢复接口 → 总 POST 恰为 2（460、460），等待 3.6s 无陈旧第 3 次 POST。
- 构建证据：`/tmp/atoll-v4-host-build.log` → `** BUILD SUCCEEDED **`（EXIT:0）；`/tmp/atoll-v4-host-test-build.log` → `** TEST BUILD SUCCEEDED **`（EXIT:0，含 `DynamicIslandTests` 144 处、`NotchSizingTests` 4 处）。Swift 单测**只编译未执行**（README L168 / LIVE L41 / CHANGELOG L24 已披露）；评审者遵守不启动第二个 GUI 宿主、不操作桌面的约束，未运行 `xcodebuild test`。
- 真机证据：查看 `docs/live-v4-{main,detail,deleted,search}.png` 与 README 预览；真机 CGWindow 数值与截图时序来自 lead 记录，评审者未重跑真机。真机记录时刻早于本次窄/矮 CSS 修复（17:42），但真机路径为 638×562（非 compact、高 >290），不触发新增的 compact/≤290 规则；窄/矮修复为 headless 验证（见 §5.4）。

## 2. 宿主 >420 校验归一化（ExtensionDescriptorValidator）

**结论：只放宽高度，不放宽其它字段；未发现 NaN/Inf/负数绕过。** 文件：`host/Atoll/DynamicIsland/managers/Extensions/ExtensionDescriptorValidator.swift:52-101`。

- 先检查 `descriptor.tab?.preferredHeight?.isFinite`（L53-57）：NaN、+∞、-∞ 一律抛错。`preferredHeight > 420` 才走归一化副本（L64-88），否则原样校验（L89-91）；负数/0/100 走原样路径，被 kit `preferredHeight < 160` 拒绝（kit `AtollNotchExperienceDescriptor.swift:187-190`）。
- 归一化只把 `TabConfiguration.preferredHeight` 换成 420（L67-78）；顶层 `id/bundleIdentifier/priority/accentColor/metadata/tab/minimalistic/durationHint` 原样传入（L79-88）；tab 内 `title/iconSymbolName/badgeIcon/appearance/sections/webContent/allowWebInteraction/contentLayout/footnote` 全部原样传入（L67-78）。结果仍由 `validated.isValid` 校验（L93-95）：kit 的 `isValid` 检查 id/bundle、tab|minimalistic、title 非空、sections≤6 且每节有效、footnote≤140、webContent.isValid（html 非空、≤20000 字节）、badgeIcon 数据≤5MB、appearance 合法、metadata≤32 键且非空键、minimalistic 全部规则；`durationHint` 仍在 L96-100 单独校验 `(0, 21600]`。
- 复核「构造副本会不会清洗非法字段」：`badgeIcon` 是 enum 按值传递（不重新 init）；`appearance` 在 `TabConfiguration.init` 中直接赋值，不重新调用会 clamp 的 `AtollWidgetAppearanceOptions.init`；`sections/webContent/title/footnote` 也按值赋值。因此副本不会把非法 appearance/badge 等“洗白”。（kit 的 `AtollWidgetWebContentDescriptor.init` 会把 preferredHeight clamp 到 40..420，但合成 Codable 解码不经过该 init；即使经过，contentOnly 下宿主也不使用它，见 §3。）
- 真实宿主路径：`ExtensionNotchExperienceManager.present/update`（L53-130）与 `ExtensionRPCService`/`ExtensionXPCService` 都调用同一 validator；`update` 校验后广播快照，coordinator/视图跟随重算。真机 622 生效与 §3 相符。
- **测试缺口（P3）**：`NotchSizingTests.swift:118-145` 覆盖 420/460/600/900 通过、600 的 title 空/footnote 141 拒绝、100/∞/NaN 拒绝；>420 路径未单独覆盖 sections 超限、webContent 非法、badge 超限、appearance 非法、metadata 超限、minimalistic 非法、durationHint 越界（源码逐字段保留，逻辑上不构成漏洞）。Swift 单测只编译未执行（已披露）。
- **策略评价**：显式、可审查的宿主兼容层，不是把 420 当窗口上限；上游 kit 未改、pin `23d843e`。DESIGN/README/CHANGELOG 三处均披露「归一化副本通过 kit 校验后保留原始高度」。残余风险是依赖 kit 当前字段表；未来升级若新增必填字段会编译报错（可接受）。

## 3. 宿主高度解析与 contentOnly 填充

**结论：420 上限已移除；唯一的 420 用途是校验兼容层。不存在残留的旧 420 高度上限限制后续 >420。**

### 3.1 NotchTabSize.swift
- `git -C host/Atoll diff` 显示删除 `let extensionTabMaxPreferredHeight: CGFloat = 420` 与旧 `min(extensionTabMaxPreferredHeight, screenHeightLimit)`；`extensionTabClampedPreferredHeight`（`NotchTabSize.swift:221-231`）为 `available = screenHeight - 18 - topInset; maxHeight = max(baseHeight, available); return min(max(preferred, baseHeight), maxHeight)`。无 420。
- `extensionTabPreferredHeight`（L198-215）用 `NSScreen.screens.map(\.visibleFrame.height).min()`，`NSScreen.screens` 为空才回退 `main?.frame.height` 再 `800`；`topInset = max(notchTopScreenBleedAmount, dynamicIslandTopOffset)`。所有屏幕取最短安全高度，保守但符合 DESIGN §2.2。
- 极矮屏：`maxHeight = max(baseHeight, available)`，available < base 时返回 base（`NotchSizingTests.swift:103`）；随后 `resizeWindow`（`DynamicIslandApp.swift:716-733`）仍以 `screenFrame.height + topBleed` 做窗口二次保护。
- 屏幕/Dock 变化：`DynamicIslandApp.swift:1699-1707` 在既有 `didChangeScreenParametersNotification` 防抖处理 `applyScreenConfigurationChange` 中，对 `coordinator.currentView == .extensionExperience` 或（home 且 minimalistic）调用 `updateWindowSizeForTabSwitch()` → `resizeWindows(force:true)` → `resizeWindow`；`screensChanged` 仍只比较 count/localizedName/frame（L1686-1690），所以仅 visibleFrame 变化的 Dock/menu bar 变化不会重建窗口，但会走到新增尺寸重算分支；该分支写在 `if (screensChanged) { cleanupWindows(); adjustWindowPosition() }` 之后，对已重建窗口也生效。
- 残留 420 检索：`grep -rn '420' host/Atoll --include='*.swift'` 在 extension 相关生产路径只剩 validator 归一化（`ExtensionDescriptorValidator.swift:59,66,71`）；其余 420 是 minimalisticOpenNotchSize.width、设置面板宽度、锁屏 widget 默认宽、动画时长等无关项。扩展生产代码只有 `index.js:35` 的 `INITIAL_SHAPE_HEIGHT = 420`（仅 `??` bootstrap，非上限）与 `buildFallbackTab` 的固定 220（纯文字降级，不是 tab 高度上限）；dashboard 无 420/638/360 布局常量。
- 观察（P3，非阻塞）：窗口锚定屏幕顶部，实际可用高度更接近 `frame.height`，而 clamp 用 `visibleFrame.height`（已扣菜单栏）再减 shadow/topInset，在带刘海屏上比旧逻辑保守约一个菜单栏高度（本机 visibleFrame 1130 vs frame 1169）。当前内容策略最大 760，远低于上限约 1106，无实际影响；若以后有很高内容可重新讨论。设计文档明确选了 visibleFrame，因此不是缺陷。
- 观察（P3）：Dynamic Island（externalDisplayStyle）/多屏最短屏/极矮外屏未真机验证，已在 README/LIVE 披露；`NotchSizingTests` 纯函数覆盖这些边界（若执行通过）。

### 3.2 contentOnly 填满（ExtensionLiveActivityViews.swift）
- `ExtensionNotchExperienceTabView.body`（L211-271）：仅 `tabConfiguration.contentLayout == .contentOnly` 走 `contentStack(..., fillsAvailableHeight: true).frame(maxHeight: .infinity)`；`.standard`/nil 仍走原 ScrollView + `fillsAvailableHeight: false`。
- `contentStack`（L291-348）：`fillsAvailableHeight` 时 web 视图 `.frame(maxWidth: maxContentWidth ?? .infinity, maxHeight: .infinity, alignment: .topLeading)`，VStack 也 `maxHeight: .infinity`；否则保持 `.frame(height: webDescriptor.preferredHeight)` + `.frame(maxWidth: ...)`。`webContentView` 辅助函数（L350-370）把旧 `Group { if clips ... }` 原样抽出，标准布局行为等价（clipShape 16、22 圆角等未变）。
- `ExtensionWebContentView` 是 `NSViewRepresentable`（`ExtensionLockScreenWidgetView.swift:289-317`）的 `RoundedWebViewContainer`，`autoresizingMask [.width,.height]`，`layout()` 里 `webView.frame = bounds`（L439-443），所以 SwiftUI 给多大高度 WKWebView 就多大。真机：shape 622 → 网页 innerHeight 562（622-60：48 tab bar + 12 底），截图 638×562；`webContent.preferredHeight` 在该分支完全未被引用（`grep` 只命中标准 L332、minimalistic L519、minimalistic 估算器 L261-263）。**contentOnly 下 preferredHeight 不约束视口。**
- 回归评估：standard 分支结构/尺度不变；minimalistic 视图（L479-532）未改，web 仍按 `preferredHeight` 固定；section 内 `.webView` 元素（`ExtensionLockScreenWidgetView.swift:281-285`）仍固定高度。这些都在 DESIGN §2.3 范围外，A股仅用 tab.contentOnly，无回归；但属应知边界（P3）。

## 4. 扩展后端 `/api/layout` 与状态机

**结论：信任边界正确；RPC 调度无旧尺寸覆盖新尺寸或无限发散的竞态；未发现可拖垮行情/自选的路径。非阻塞问题见下。**

### 4.1 路由与校验（index.js:462-547）
- Host guard 在路由分发前（L465-470）：仅 `127.0.0.1:<port>` / `localhost:<port>`（大小写归一）；不合法 Host 先 `req.resume()` 再 403，避免请求体悬挂；测试覆盖 `POST /api/layout` bad Host + 无 Origin，且拒绝的请求不产生 RPC。`POST /api/layout` 不需要 Origin（页面同源；浏览器跨站 application/json 会触发 CORS preflight，服务端不返回 ACAO、无 OPTIONS 分支；Host guard 也阻止 DNS rebinding）。
- `POST /api/layout` 在其它路由之前处理；非 POST 的 `/api/layout` 返回 405（GET 亦 405）。
- `handleLayout`（L518-547）：Content-Type 必须 `application/json`（允许 `;charset=...`），否则先 `req.resume()` 再 415；`readBody(req, 1024)` 超限返回 413（`readBody` L362-385 达上限即 reject 但保持监听排水、不再缓存）；JSON 解析失败 400；只接受非数组对象上的 `desiredShapeHeight`，`typeof number && Number.isFinite && 160 ≤ v ≤ 4000`，否则 400（`null`/字符串/布尔/数组/对象/`NaN` 字面量/`1e999` 溢出为 ±Infinity/负值/159/4000.001 全拒）；`Math.round` 后写入 `desiredShapeHeight`，`scheduleLayoutUpdate()`，**立即** 200 `{ok:true, desiredShapeHeight: rounded}`。HTTP 路径不 await RPC（`scheduleLayoutUpdate` 只发起 promise，错误在 `.catch` 消化）。
- 额外字段（viewport/rows）仅忽略；不参与尺寸。`server-api` 黑盒覆盖 415/413/400/200、1024 精确字节通过/1025 拒绝、160..4000 四舍五入、重复值不重发。

### 4.2 状态机（index.js:172-179, 661-736, 738-793, 842-858）
- 状态：`desiredShapeHeight`、`appliedShapeHeight`（最近成功 present/update 的值）、`layoutInFlight`、`layoutPending`（仅 bookkeeping）、`layoutTimer`（120ms 节流）、`layoutRetryTimer`（3s 重试）、`lastLayoutSentAt`、`layoutFailedShape`（只写不读）。
- `canUpdateLayout()` = `webMode && tabPresented && client.isOpen && !stopped`；present 前上报只改 `desiredShapeHeight`，随后 `ensureTab` present 成功时把 `appliedShapeHeight = webTab.tab.preferredHeight`（present descriptor 已用最新 desired 构建），再 `scheduleLayoutUpdate()` 补发——测试 `layout report before the first present...` 覆盖。
- 节流：发送前 `wait = 120 - (now - lastLayoutSentAt)`，>0 用 `layoutTimer` 延后（回调重入 `scheduleLayoutUpdate`）。单飞：`layoutInFlight` 时只置 `layoutPending=true` 并返回；成功后若 `desiredShapeHeight !== appliedShapeHeight` 再调度，发送时构建**当前**完整 descriptor（accentColor/title/webContent 等来自最新 state）。pending 只保留最新 desired，中间值被丢弃；测试 530→600→720 证明只发 530、720。
- 去重：`desiredShapeHeight === appliedShapeHeight` 直接返回；present 后的 applied 与 desired 相同也不重发。
- 失败：`.catch` 置 `layoutFailedShape`（未使用）、`logError`（60s 同文案限频），若 desired !== applied 则 `armLayoutRetry()`（若已有 retry timer 不重复设）；3s 后 `scheduleLayoutUpdate` 重新按最新 desired 构建发送。成功清 `layoutFailedShape`、置 applied。测试 `layout RPC failure is isolated...` 验证 HTTP 200 <500ms、失败期间 `/data` 与 PUT 正常、~3s 重试最新值、恢复后正常。
- 重连/关闭：`ensureTab` 发现 `!client.isOpen` 时清 `appliedShapeHeight/layoutPending` 和两个定时器（L742-749）；`shutdown` 清两个定时器（L842-847）；`.then/.catch` 开头检查 `stopped`，不再调度；WebSocket close 会 reject 所有 pending RPC（`RpcClient.connect` close handler），所以旧 RPC 不会在重连后落成 applied。重新 present 的 descriptor 用当前 desired 构建，不依赖旧 applied。
- **竞态审查**：同一时刻最多一个 `updateNotchExperience` 在飞（applied 只在成功后推进，下一个值在 `.then` 之后才构造/发送），旧尺寸不可能晚于新尺寸到达宿主；present 与 layout update 之间由 `tabPresented` 门控。未发现无限循环：`.then` 只在 desired != applied 时再调度一次，而 applied 被置为新值；`.catch` 最多每 3s 重试一次（见 P3-2）。
- **P3-2 死状态与永久重试**：`layoutPending` 在 L175/696/700/719/726/732/746/770/780 只写不读；`layoutFailedShape` 在 L179/725/731/771 只写不读，可删。若宿主永久拒绝（旧版无该方法或其它字段校验失败），只要 desired != applied，`armLayoutRetry` 会每 3s 重试直到成功/关闭；日志受 60s 限频，无 CPU 风险，但属无界后台重试，可考虑退避上限/仅下次上报时重试。
- **P3-1（已修）页面陈旧重试定时器 / AbortController 兜底**：`dashboard.html:2150` `postLayoutReport` 开头清除旧 `retryTimer`（L2152-2155），新的数量变化上报成功后旧 3s timer 不再补发；无 `AbortController` 时 8s 超时调用 `finish(false)`（L2186）解开 inFlight。评审者独立脚本验证：失败后 0.36s 改变行数并恢复接口 → 总 POST 恰 2 次（460、460），等待 3.6s 无陈旧第 3 次。仓库 `runtime-v4.test.mjs:689-739` 只断言失败重试与数量变化后的恢复，**没有**专门断言 3s 后无第 3 次 POST；README L95 已如实改为“源码修复，由评审独立脚本验证，无专门仓库断言”。

### 4.3 流量/资源影响
- 每个合法 POST 只做 ≤1024 字节解析 + O(1) 状态设置 + 触发最多 120ms 一次的后台 RPC；不触碰上游行情 fetch、不写 watchlist 文件、不等待 RPC；`buildWebTab` 里 `dataSnapshot(state)` 对 ≤30 项是线性小型序列化。无效请求在读体/解析前被 415/413/400 拒绝（415 立即 resume 排水）。对行情轮询/自选保存无阻塞；测试在 layoutFail+delay 期间 `/data` 与 PUT 均 200。本地面板无速率限制，任何本机进程可高频 POST，但仅会触发去重/节流后的 RPC 与少量解析，不构成新的显著 DoS 面（与既有 /data、PUT 同一本地信任模型）。

## 5. 页面（dashboard.html）、测试、真机与诚实性

### 5.1 布局硬编码审查
- `:root` 新增设计令牌 `--tab-chrome:60px; --page-min:400px; --workspace-min:316px; --row-h:46px; --list-head-h:26px; --add-row-h:38px; --visible-rows-max:12`（dashboard.html:35）。`#workspace` 为 `clamp(200px,37%,280px) minmax(0,1fr)` + `min-height:0`（L69）；`.panel`/`#watchPane`/`#focusPane` 改为 `height:100%;min-height:0`；`#watchlist` 内部滚动；旧 278/236/252/344/74/552/136/606 等布局/图表尺寸已从 CSS/JS/SVG 属性移除（仅剩 skeleton 占位、控件/标题 max-width、tooltip 240、拖拽 ghost/dropIndicator 的初始设计尺寸；后两者由 JS 在拖动时按流体列表宽高覆盖并清理；`ROW_H = 46` 在 L2952 与 `--row-h` 双写，P3-3）。
- 图表：`buildChartKit` 不再接收固定 W/H；`layoutChartKit(kit,W,H)` 按 `getBoundingClientRect()` 重设 `viewBox`/网格；`renderFocusChart`/`renderDetailChart` 每次 render 测量，0 尺寸/隐藏时返回；`ResizeObserver` 观察 shell/focusPane/focusPlot/detailChart + `window.resize`，rAF 去抖 `redrawChartsForLayout`；成交量柱数按 W 缩放；价格轴/时间轴随 measured size 布局；十字线用归一化比例 × 实测宽高并 clamp 到 layer；`#detailTimeAxis` 已修为 `position: relative`；测试含时间/价格刻度容器内/互不相交断言且实际通过。
- 布局上报：`readLayoutTokens()` 从 computed style 读令牌；`computeDesiredShapeHeight(n)` 只依赖 n + 令牌，不读 innerHeight；`reportLayoutIfNeeded` 只在 `state.loaded` 且 `lastCount !== n` 时调用；renderAll 末尾调用；resize/ResizeObserver 不会触发上报。独立测量与 runtime-v4 测试均证明 638×300 初始上报 460、之后 resize 到 760/400 不产生新上报；n=3..4→460、5→484、6→530、7→576、8→622、9→668、10→714、≥11→760。
- 搜索/拖拽：搜索 overlay 铺满、结果区 overflow-y auto、footer 固定；拖拽热区/ghost/drop indicator 用实测 `watchlist.getBoundingClientRect()` 宽高，不再有 LIST_VIEW_H；键盘/鼠标在 638×300、900×760 测试通过。

### 5.2 P1-1（初评 blocker → 已修复关闭）
**初评证据（修复前，dashboard md5 `d2211aee…`）**：

| 视口 | compact | 右栏宽 | #focusChart 高（scrollHeight） | #focusPlotSvg 高 | #focusStats 高 | 结果 |
|---|---|---|---|---|---|---|
| 520–600×300 | 是 | 286–352.9 | 20（28） | **0** | 70 | 主图不见，图内 28px 被 overflow 裁切 |
| 638×300 | 否 | 376.8 | 42（42） | 14 | 48 | 正常（主图仅 14px） |
| 520–600×280 | 是 | 286–352.9 | **0（28）** | **0** | 70 | 成交量 157–169、时间轴 171–183、数据带 163–233 重叠 |
| 638×280 | 否 | 376.8 | 22（28） | **0** | 48 | chart 裁掉 6px、主图 0 |
| 520×280 详情 | — | — | plot 26 | — | — | 价格轴 clientHeight 26 / scrollHeight 42，3 标签向下溢出撞成交量标签 |

- 根因：compact 断点（`focusPane.clientWidth < 364`）把 8 个 stat 排成 2 列×4 行（70px），吃光 280/300 高的图预算；`#focusChart` 仍 `min-height:0; overflow:hidden`、`#focusPlot` `min-height:0`。与 DESIGN-v4 §4（图表区需保证不重叠）及 README 声明的 520–1000×300–760 支持范围冲突，按 blocker 上报。

**修复内容（最终文件）**
- compact 数据带改 **4 列×2 行纵向格**：`.compact-focus .focus-stats` 高 48px、每格 22px、dt 9px/10px、dd 10px/12px（9px 为唯一 <10px 显式例外，README L27/CHANGELOG L12/24 已披露）；`.fsk-stats` 同步。
- 新增 `@media (max-height: 290px)`（dashboard.html:396-406）：隐藏 focus/skeleton/detail legend、收紧 shell/detail 留白与 footer/统计间距；≥300 不触发；638×360 与 v3 几何逐像素一致（runtime-v4 parity 断言）。
- 详情矮屏价格轴 line-height 13px 等规则消除 520×280 溢出；详情时间轴 `position: relative`。

**评审者独立复测（最终文件，dashboard md5 `5e065fbf…`；非仓库测试脚本）**

主界面：

| 视口 | compact | legend | chart h（scrollH） | plot h / viewBox | stats h | 重叠 | 大数值裁切 | 页面滚动 |
|---|---|---|---|---|---|---|---|---|
| 520×300 | 是 | flex | 42（42） | 14 / `0 0 262 14` | 48 | 无 | 无 | 无（doc 520×300） |
| 540×300 | 是 | flex | 42（42） | 14 / `0 0 282 14` | 48 | 无 | 无 | 无 |
| 560×300 | 是 | flex | 42（42） | 14 / `0 0 302 14` | 48 | 无 | 无 | 无 |
| 600×300 | 是 | flex | 42（42） | 14 / `0 0 329 14` | 48 | 无 | 无 | 无 |
| 520×280 | 是 | none | 53（53） | 25 / `0 0 262 25` | 48 | 无（量 159–171、轴 173–185、数据带 193–241） | 无 | 无 |
| 560×280 | 是 | none | 53（53） | 25 | 48 | 无 | 无 | 无 |
| 600×280 | 是 | none | 53（53） | 25 | 48 | 无 | 无 | 无 |
| 638×280 | 否 | none | 53（53） | 25 / `0 0 353 25` | 48 | 无 | 无 | 无 |
| 1000×280 | 否 | none | 53（53） | 25 / `0 0 662 25` | 48 | 无 | 无 | 无 |
| 638×300 / 1000×300 | 否 | flex | 42（42） | 14 | 48 | 无 | 无 | 无 |
| 900×760 | 否 | flex | 502（502） | 474 | 48 | 无 | 无 | 无 |

- 大数值（`volume: 6558700, amount: 15187500`）在所有经测视口显示为 `655.87 万手` / `1518.75 亿`，`dd.scrollWidth<=dd.clientWidth+1`、`dd.scrollHeight<=dd.clientHeight+1`、cell 无溢出（含 520 宽 286px 右栏的 4 列纵向格）。
- 最终所有主图均有 `viewBox`；`#focusChart scrollHeight == clientHeight`；`plot.bottom<=vol.top`、`vol.bottom<=axis.top`、`axis.bottom<=stats.top`；footer 底均在视口内（280 高时 274；300 高时 292）；无页面滚动/横向溢出。

详情：

| 视口 | legend | plot h | priceAxis h（scrollH） | ticks（内/相交） | 时间轴/成交量顺序 | footer | 页面滚动 |
|---|---|---|---|---|---|---|---|
| 520×280 | none | 56 | 56（56） | 3 内 / 0 | 图 100–156 < 量 158–176 < 轴 178–192 < 数据带 198 | 底 274 | 无 |
| 560×280 | none | 56 | 56（56） | 3 内 / 0 | 是 | 底 274 | 无 |
| 600×280 | none | 56 | 56（56） | 3 内 / 0 | 是 | 底 274 | 无 |
| 638×280 | none | 86 | 86（86） | 3 内 / 0 | 是 | 底 274 | 无 |
| 520×300 | flex | 46 | 46（46） | 3 内 / 0 | 是 | 底 292 | 无 |
| 638×300 | flex | 76 | 76（76） | 3 内 / 0 | 是 | 底 292 | 无 |
| 520×400 | flex | 146 | 146（146） | 3 内 / 0 | 是 | 底 392 | 无 |
| 900×760 | flex | 536 | 536（536） | 3 内 / 0 | 是 | 底 752 | 无 |

- 搜索 520×280：overlay 520×280、field 488×38、results 488×160、foot 14px 底 274 < 280、文档高 280。
- **P1-1 关闭**：主界面与详情在压力边界均 >0、无裁切/重叠、大数值不省略、无页面滚动；常规 638×360/638×562 与 v3 parity 保持（runtime-v4 新用例）。

### 5.3 测试套件质量与真实执行
- 最终 `npm test`：**147 tests / 147 pass / 0 fail / 0 skip / 39.682s**（原 145 + 2 项 P1 回归）；`runtime-v4.test.mjs`：**9 / 9 pass / 0 skip / 19.421s**。单独运行：`server-api` 18/18、`server-contract` 9/9、`static-contract` 12/12。README 的 147 与各 suite 数字与我实测一致。
- runtime-v4 的 9 项全部实际执行：原 7 项（多视口矩阵、638×300+16 行内部滚动、按行数上报 460..760+删除/撤销、详情多视口+刻度 containment/不相交、搜索、跨视口键盘+鼠标拖拽、失败 3s 单次重试+恢复）+ 新增 2 项：P1 compact 窄+矮矩阵（520/540/560/600×300、520/638×280，大数值 `655.87万手`/`1518.75亿` 逐字符断言、dd/cell 不裁切、plot>0 且有 viewBox、chart 不裁切、四段不重叠、无页面滚动）+ P1 详情窄+矮（520/638×280、520×300，价格轴 scrollHeight/clientHeight 断言、3 个价格标签每个在 axis 内、时间刻度 containment、时间/价格相交为 0、成交量/时间轴/数据带/footer 顺序与可见、638×360 parity 精确几何）。**是新独立回归，不是空壳。**
- API 测试（server-api 18）：真实 spawn `index.js` + stub fetch/WebSocket；覆盖 Host guard（含 layout 403 且不发 RPC）、415/413/400/200、160/160.6/460.6/900/3999.4/4000 边界与四舍五入、page fallback=shape-60、1024/1025 字节、慢 RPC 下 HTTP 200<500ms、单飞/pending 只发最新（530→600→720 只发 720）、present 前上报延后补发一次、RPC 失败隔离 + ~3s 重试 + 恢复后正常、重复值不重发。不是源码 grep 自证。
- static-contract 12 项含 2 项 v4 源码/文本不变量（读 host 源码文本）；无 `host/Atoll` checkout 时宿主那项 `t.skip(...)`（`static-contract.test.mjs:387-390`），README L91/CHANGELOG L14 已如实披露。公开 clone 仍会跑其余 146 项；本机有 checkout，故 0 skip。
- 既有测试迁移：精确几何改为流体不变量属合理契约迁移，语义/颜色/焦点/键盘/删除/超时/持久化等断言保留；`runtime.test.mjs:129` 已恢复 `assertNoPageOverflow(page, 638, 360, 2)` 显式视口锁定；runtime-v4 另有 638×360 主/详情 parity 精确断言。
- 仍无行为测试的项目（已如实写入 README L93 / CHANGELOG L14，不再是过度声明）：RPC 最小 120ms 仅源码契约断言；socket 断线重连重置仅代码审查；陈旧重试定时器清理仅源码修复 + 评审者独立脚本验证，仓库无专门断言。若以后要提升信心，可加分步时钟/主动断 socket 测试，但不阻塞 v4。

### 5.4 非阻塞残余项（P3）与已解决项
- **P3-2 后端死状态/无界重试**：`layoutPending`/`layoutFailedShape` 只写不读；永久拒绝时每 3s 无界重试。纯清理建议，不影响正确性。
- **P3-3 JS 双写设计令牌**：`ROW_H = 46`（dashboard L2952）与 `--row-h:46px` 双来源；改令牌时拖拽逻辑不会跟随。建议读 computed style 或加注释。
- **P3-4 宿主边界认知**：`visibleFrame` 再减 shadow/topInset 对顶部锚定窗口偏保守约一个菜单栏高度（无现实影响，最大内容 760）；`NotchSizingTests` 若执行可覆盖；Dynamic Island/多屏热插拔/极矮外屏未真机验证（已披露）；窄/矮修复（17:42）只做 headless 验证、未重新走真机；638×562 真机路径不触发 compact/≤290，故不受影响，但 520×280/300 的“真机”证据为零，只有自动化。
- **P3-5 上游/范围边界**：kit pin 仍把 `AtollWidgetWebContentDescriptor.init` preferredHeight clamp 至 40..420，standard/minimalistic/section `.webView` 仍固定高度（contentOnly tab 之外）；A股只用 contentOnly tab，已披露。宽度仍由宿主 notch 宽度设置决定；页面声明范围约 520–1000 宽，低于约 514 宽会因左栏 min 200 + 右栏 min 280 + gap/padding 溢出（宿主既有宽度设置通常 ≥638；不在本次验收范围，建议 README “任意给定宽度”措辞可更精确，非阻塞）。
- **P3-6 Swift 单测**：只编译未执行（build-for-testing 日志 `TEST BUILD SUCCEEDED` 早于最终 dashboard 变更但晚于全部 Swift 变更；宿主文件 16:50–16:51，test build 16:53）；>420 路径 sections/webContent/badge/appearance/durationHint/metadata/minimalistic 的非法值用例缺失。逻辑核对通过，建议 CI 运行并补用例。
- **P3-7 发布门禁**：`host/Atoll` 的 v4 改动当前仍为未提交工作树；PR #1009 是否已包含这些提交，评审者无法验证（无 commit/push 权限/职责）。README/DESIGN 将其列为依赖，发布前需 host-engineer/lead 确认推送并更新 PR。这属于流程门禁，不是代码缺陷。
- **已关闭**：P1-1（窄/矮视口）、P2-1（窄屏测试缺口）、P2-2（重连/120ms 过度声明）、P2-3（压力边界文档）、P3-1（页面陈旧重试定时器/AbortController）、P3-4（旧 assertNoPageOverflow 默认锁定，实际 638×360 已恢复）、P3-8（文档 nit：LIVE 末尾旧 520×280 0 高说法、CHANGELOG “2 columns”、DESIGN 默认 4 项/图表 min-height 措辞均已在 17:49–17:50 修正）。

### 5.5 真机证据与声明一致性
- 查看 `docs/live-v4-main.png`：690×644 窗口内 638×562 网页，8 行自选（含嘉美包装、东方海洋）+ 添加行、右侧贵州茅台分时图/量/时间轴/4×2 数据带、footer 全可见，底部圆角阴影完整；与 LIVE §1 的 CGWindow `X=555,Y=-4,W=690,H=644` 及公式 8→622→644 一致。
- `live-v4-detail.png`（文件 mtime 17:24，晚于 dashboard 17:22 当时最终版）：详情铺满，价格轴/时间轴在右侧/底部，时间刻度在底部轴容器内、未与价格轴顶部重叠；头部/legend/大图/成交量/4×2 数据带/footer 可见。与 LIVE §4 修复记录一致。
- `live-v4-deleted.png`：7/30、7 行（东方海洋已删）、底部 toast“已删除 东方海洋 · 撤销”；`live-v4-search.png`：598 高下搜索层铺满、输入“002086”、1 条结果、foot 可见。截图时序（17:13 删除/搜索/添加编辑，17:19 主图重启后，17:24 详情最终代码）与 LIVE 叙述一致。
- README 预览图已更新为 v4（preview*.png 17:23–17:26）；`package.json` 已为 4.0.0 且描述去掉“638×360 固定”；CHANGELOG 有 [4.0.0]；README 首段/功能/高度宽度契约/API/测试/已知边界均已是 v4。
- 披露充分性（最终）：上游 kit 420 便捷校验 + 宿主归一化策略（README L43/L160、DESIGN §2/§6、CHANGELOG）、宽度仍由宿主 notch 宽度设置（README L46/L162）、可见行 12 是内容策略（README L45/L162、DESIGN §6）、Swift 单测未执行（README L168、LIVE L41、CHANGELOG L24）、Dynamic Island/多屏未真机验证（README L168、LIVE L41）、**实际宿主最小页高 400 与 300/320/280 仅为压力边界、300 高主图约 14px、280 约 25px、推荐 ≥520×400**（README L45/L162、DESIGN §7、CHANGELOG Known boundaries、LIVE L41）、9px 例外（README L27、CHANGELOG L12/24）、120ms/reconnect 测试边界（README L93、CHANGELOG L14）、陈旧重试测试边界（README L95）均已明确；默认自选措辞已改“默认三指数（或任意 n≤4）”。**无发现新的过度声明。**

## 6. 逐项回应 task 的攻击清单（最终状态）

1. **>420 归一化**：只换 height；title/sections/webContent/footnote/badge/appearance/durationHint 全部仍由 kit 校验；NaN/±Inf 由 isFinite+durationHint 拒绝，负数/过小由 kit 拒绝；badge/appearance 按值传递不会被重新 init 洗白。Swift 单测只编译未执行，且 >420 路径缺部分字段用例（P3-6）。**PASS**。
2. **NotchTabSize**：420 上限已删；visibleFrame 最短屏；base 下限；屏幕/Dock 通知重算；无 420 残留（除 validator 兼容层）。`INITIAL_SHAPE_HEIGHT=420` 仅 buildWebTab 的 `??` bootstrap，present 后 >420 走 update，真机 622 生效。**PASS**。
3. **contentOnly**：standard 分支等价、minimalistic 未动；webContent.preferredHeight 在 contentOnly 完全未被读取；真机 622→网页 562。**PASS**。
4. **/api/layout**：Host guard/415/1024-413/JSON/类型/finite/160..4000/四舍五入/立即 200/不等待 RPC 均实现且有黑盒测试；120ms 单飞/pending 只发最新/3s 重试/重连 reset/关闭清定时器代码成立，旧尺寸不能覆盖新尺寸；重连与 120ms 计时无行为测试（已如实声明）；无拖垮行情/自选路径。**PASS（文档已校正）**。
5. **页面**：无协议/宿主上限魔数；图表测量/RO works/十字线/轴刻度已修且有回归；搜索/拖拽热区按实测；上报随行数不随视口；初评 P1 窄/矮视口已修并独立复测（plot>0、无裁切/重叠、大数值不溢出、无页面滚动）；陈旧重试定时器已修并独立验证。**PASS（残余 P3 见 §5.4）**。
6. **测试**：最终 147/147、0 skip、39.682s；runtime-v4 9/9、19.421s，含刻度/价格轴/窄矮矩阵真实断言；独立黑盒/真实 Chrome，不是 grep 自证（静态契约是辅助）；旧测试迁移合理且恢复 638×360 显式锁定；测试数与 README 一致。**PASS**。
7. **诚实性**：README/CHANGELOG/package/DESIGN/LIVE 已 v4 且彼此一致；kit 420/宽度/12 行/Swift 未执行/Dynamic Island/压力边界/9px 例外/测试边界均披露；初评发现的默认 4 行、520×280 0 高、2 columns、重连/节流/陈旧重试过度声明均已更正。**PASS**。

## 7. 复审记录

**时间线**：初评 17:25–17:33（发现 P1-1 并 send_message 上报 lead）；ui-engineer 修复 dashboard（17:33–17:42，最终 md5 `5e065fbf…`），QA 新增 2 个 runtime-v4 用例（17:42:43，9 项）；lead/document 更新 README/CHANGELOG/DESIGN/LIVE（17:44:30，后 17:49–17:50 修剩余文档 nit）。reviewer-v4 复审测量与测试 17:44–17:52。

| 初评问题 | 严重度 | 复审状态 | 证据 |
|---|---|---|---|
| P1-1 窄/矮视口主图 0 / 裁切重叠 / 详情价格轴溢出 | P1 blocker | **已修复关闭** | 独立 headless 最终文件：520/540/560/600×300 plot 14px、viewBox 存在、chart 42/42、stats 48；520/560/600/638/1000×280 plot 25px、legend none、chart 53/53；plot<vol<axis<stats、footer 在视口、无页面滚动；大数值不裁切；详情 8 个视口 priceAxis 3 标签 inside/无滚动、tickOverlap 0、footer 在视口。QA 新增 2 项回归实测 9/9 通过。 |
| P2-1 窄/矮视口测试缺口 | P2 非阻塞 | **已关闭** | runtime-v4 9 项（新增 520/540/560/600×300、520/638×280 主界面；520/638×280、520×300 详情 + 638×360 parity），真实执行 9/9。 |
| P2-2 README/CHANGELOG 过度声明重连/120ms 测试 | P2 非阻塞 | **已关闭** | README L93 / CHANGELOG L14：明确 120ms 仅源码契约、reconnect 仅代码审查；陈旧重试清理仅源码修复+评审独立脚本（README L95）。 |
| P2-3 300 高主图可读性 | P2 非阻塞 | **已按披露接受** | README L45/L162、DESIGN §7、CHANGELOG Known boundaries、LIVE L41 明确实际最小页高 400、300/320/280 仅压力边界、300 高约 14px、推荐 ≥520×400；不再当卖点。 |
| P3-1 页面陈旧重试定时器 / AbortController 兜底 | P3 非阻塞 | **已修复关闭** | dashboard L2150-2155 清旧 retryTimer；L2186 无 AbortController 时 8s finish(false)；独立脚本：失败→0.36s 改行数恢复→总 POST 2 次，3.6s 无陈旧第 3 次。 |
| 旧 assertNoPageOverflow 默认失去显式视口锁定 | P3 非阻塞 | **已关闭** | runtime.test.mjs:129 恢复 `assertNoPageOverflow(page, 638, 360, 2)`；runtime-v4 parity 另有 638×360 主/详情精确几何断言。 |
| 静态宿主契约依赖本机 host checkout | P3 非阻塞 | **已关闭（显式 skip）** | static-contract.test.mjs:387-390 无 HOST_ROOT 时 t.skip；README L91/CHANGELOG L14 注明公开 clone skip 1 项，其余 146 项执行；本机 12/12、全量 147/147（0 skip）。 |
| 文档 nit（LIVE 旧 520×280 0 高、CHANGELOG 2 columns、DESIGN 默认 4 项/图表 min-height、陈旧重试测试声明） | P3 非阻塞 | **已修复关闭** | 复核最终文件：LIVE L41 已改 25px/56-of-56/推荐 ≥520×400；CHANGELOG L12 已改 4列×2行；DESIGN L91 默认三指数、§4.1 与 §7 同步；README L95 注明陈旧重试无仓库断言。 |
| 后端死状态/无界重试、ROW_H 双写、visibleFrame 保守、Swift 未执行/用例缺口、host PR 未提交、窄矮修复仅 headless | P3 非阻塞 | **保留（不影响发布）** | 见 §5.4；均不改变正确性/安全性结论；建议后续清理/CI 补强。 |

**复审结论：release-ready = YES。** 无未关闭的 P0/P1/P2；P1-1 已通过独立复测与新增回归测试关闭；剩余为 P3 清理/流程项（见 §5.4）。
