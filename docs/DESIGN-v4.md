# DESIGN-v4 · 自适应容器（Adaptive Container）

状态：定稿契约 · 2026-12-25 · 目标版本 v4.0.0
背景：v3 只有“窗口跟随扩展声明的固定高度”，页面仍写死 638×360；宿主、Kit 校验与扩展三处都出现 420 字面量。v4 要改成：**宿主拥有物理窗口；扩展内容拥有流式布局与期望尺寸；两者通过现有 RPC 协商，不再共享魔法上限。**

## 1. 职责边界

| 层 | 职责 | 禁止 |
|---|---|---|
| AtollExtensionKit（第三方 pin 23d843e） | 描述符结构/字段校验 | 不改依赖源码；其 tab.preferredHeight ≤ 420 的便捷校验不代表宿主窗口上限 |
| Atoll 宿主 | 验证描述符（宿主策略放行更高的 tab 高度）；按真实屏幕安全区计算最终 shape 高度；contentOnly 网页面填满实际可用空间；屏幕参数变化时重算；圆角/阴影/动画 | 不再有 extensionTabMaxPreferredHeight 这类内容魔数；不假定页面是 360 或 638 宽 |
| atoll-astock 后端 | 接收页面上报的期望 shape 高度，节流调用 atoll.updateNotchExperience；构造描述符；保留全部行情/自选逻辑 | 不把 420 当上限；不因布局更新阻塞行情或自选写入；不采信非有限/越界数值 |
| atoll-astock 页面 | 任意给定 viewport（宽约 520–1000、高约 280–1000+）无页面级滚动/裁切；按实际容器测量并重绘 SVG；内容驱动计算期望 shape 高度并上报 | 不写死 638/360/278/74/136/552 等布局或图表尺寸；不把当前 viewport 高度当作期望高度（防反馈回路） |

## 2. 宿主尺寸策略

### 2.1 校验：结构校验不放宽，只把“高度上限”交还宿主策略
- ExtensionDescriptorValidator.validate(AtollNotchExperienceDescriptor)：
  - 若 tab.preferredHeight 缺失或 ≤ 420：照旧调用 descriptor.isValid。
  - 若 > 420：先要求有限数（isFinite）；构造一份仅把 tab.preferredHeight 替换为 420 的归一化副本，用 kit 的 copy.isValid 校验 title/sections/webContent/icon/appearance/footnote 等全部其余规则；副本有效则接受原始描述符（保留原 preferredHeight）。其余规则仍全部由 kit 校验，不放宽任何字段。
- durationHint 等既有校验保持不变。

### 2.2 高度解析（NotchTabSize.swift）
- 删除 let extensionTabMaxPreferredHeight: CGFloat = 420。
- extensionTabClampedPreferredHeight(preferred, baseHeight, screenHeight, topInset)：
  - screenHeight 使用当前所有屏幕中最短的 **安全可用高度**（NSScreen.visibleFrame.height，已排除菜单栏/Dock；无屏幕时退回 frame.height）。
  - available = screenHeight - notchShadowPaddingStandard(18) - topInset（topInset = max(physical bleed, island offset)）。
  - maxHeight = max(baseHeight, available)；返回 min(max(preferred, baseHeight), maxHeight)。
  - preferred 缺失时由调用方回退既有默认；不引入新的上限常量。
- 最终窗口仍在 resizeWindow / adjustedSizeForScreen 做屏幕级二次保护（既有逻辑）。
- 新增对 NSApplication.didChangeScreenParametersNotification 的响应（仅当前为扩展 tab 或 minimalistic 覆盖时重算窗口尺寸），屏幕/Dock 变化后重新 clamp。

### 2.3 contentOnly 网页面填满容器
- ExtensionLiveActivityViews.contentStack：仅当 tabConfiguration.contentLayout == .contentOnly 时，webContent 不再使用固定 .frame(height: webDescriptor.preferredHeight)，而是弹性填满父容器剩余的 tab 高度（VStack 与 web 视图都 maxHeight: .infinity, alignment: .topLeading）；圆角/AppKit mask 保持。
- 标准布局（.standard/nil）保持既有固定高度行为，避免回归。
- 结果：宿主把 shape 分配为 48pt tab bar + 实际网页高度 + 12pt 底部；无论网页高度被屏幕 clamp 到多少，WKWebView viewport = 宿主实际给的高度。webContent.preferredHeight 在 contentOnly 下只是描述符必需的回退值，不再决定实际 viewport。

## 3. 扩展协议（不新增 kit 字段）

### 3.1 页面 → 后端：POST /api/layout
- 请求：Content-Type application/json；body ≤ 1024 字节；JSON { "desiredShapeHeight": number }（其余字段如 viewportWidth/viewportHeight/rows 可带但服务端只使用 desiredShapeHeight 做尺寸决策）。
- 校验：有限数，160 ≤ h ≤ 4000，四舍五入到整数；否则 400 JSON {error}。沿用 dashboard 入口 Host 校验/Origin 不需要（这是页面本机同源上报，POST 加 Content-Type 要求即可；仍只监听 127.0.0.1）。
- 响应：200 { ok: true, desiredShapeHeight: number }。
- 语义：期望的是 **NotchShape 高度**（含宿主 tab bar 48 + 底部 12 = 60 的 tab chrome），不是网页 innerHeight。后端不再叠加/猜 chrome。

### 3.2 期望高度算法（页面唯一真相）
CSS 设计令牌（:root）：
- --tab-chrome: 60px
- --page-min: 400px（舒适最小页面高度；设计最小值，不是上限）
- --workspace-min: 316px（对应 --page-min 减去页面 chrome）
- --row-h: 46px；--list-head-h: 26px；--add-row-h: 38px
- --visible-rows-max: 12（超过后左侧列表内部滚动）

计算（与当前 viewport 高度无关，防止 resize 反馈环）：
- n = 自选数量；visibleRows = clamp(n + 1, 5, 12)（多露一行；至少 5 行等价空间；最多 12 行）。
- leftNeed = listHeadH + visibleRows * rowH + addRowH（空列表同样按 5 行空间）。
- desiredWorkspace = max(workspaceMin, leftNeed)。
- desiredPageHeight = pageMin + (desiredWorkspace - workspaceMin)。
- desiredShapeHeight = desiredPageHeight + tabChrome。
- 典型值：n=4 → 460；n=6 → 530；n≥11 → 760。宿主屏幕 clamp 后可能更小；页面必须在更小/更大视口都正常布局。
- 触发：初始渲染完成 + 自选数量变化后（增/删/撤销/外部同步）；resolve 后 POST（失败静默重试最多 1 次或下次数量变化）。不要在 resize 事件里因 innerHeight 重算。

### 3.3 后端 descriptor 与动态更新（index.js）
- 内存 let desiredShapeHeight = null；初始回退常量 INITIAL_SHAPE_HEIGHT = 420（仅首帧 bootstrap，直到页面首次上报；不是上限），desiredPageHeight = max(120, shape − 60)。
- buildWebTab(): tab.preferredHeight = desiredShapeHeight ?? INITIAL_SHAPE_HEIGHT；contentLayout:"contentOnly"；webContent.preferredHeight = 对应页面高度（contentOnly 下宿主弹性填充，此值仅回退）。
- POST /api/layout 更新 desiredShapeHeight 后调用 scheduleLayoutUpdate()：仅当 webMode && tabPresented && client.isOpen && 值变化时才调用 atoll.updateNotchExperience({ descriptor: buildWebTab() })。
- 节流/并发：最短间隔约 120ms；同一时间仅 1 个 update in-flight；期间新值合并为 pending，完成后只发最新；整份 descriptor 始终来自当前 state（保留 accentColor 等）。失败：logError 限频；记录失败值以便 3s 后重试最新值或下次上报重试；不得抛出到 HTTP 响应或影响轮询/自选保存。
- POST /api/layout 立即返回 200（不等待 RPC）；RPC 成功/失败只影响窗口尺寸。
- ensureTab 注册方式不变（atoll.presentNotchExperience）；fallback 纯文字 tab 路径不变。

## 4. 页面流体布局与图表

### 4.1 结构
- app shell：height: 100vh（100dvh 回退），display:flex/grid 纵向；topbar auto、workspace 1fr min-height:0、footer auto；内边距/间距用 token；任何高度下 footer 可见。
- workspace：display:grid；grid-template-columns: clamp(200px, 37%, 280px) minmax(0, 1fr)（638 宽时左栏约 236px）；gap 10px；min-height:0。
- watchPane / focusPane：height:100%（不写死 278）；内部 flex column min-height:0。左栏 list-head 固定、列表区 flex:1 1 auto min-height:0 overflow-y:auto；行高 46；addRow 跟随内容在列表中可滚动到达；无自选空态居中适配。右栏：身份/价格/图表/数据带；图表区 flex:1 min-height:0；数据带 auto（常态 48px；窄栏 compact 4列×2行纵向格仍 48px；≤290 高隐藏非必要图例并收紧间距，保证主图 >0 且不重叠，见 §7）。
- 详情 dialog：铺满 stage；纵向 grid/flex：头部 auto、图表区 1fr min-height:0、数据带 auto、footer auto；SVG 尺寸由实际容器测量，不再是 552×136 常量。十字线/价格轴/成交量/时间轴随测量更新。
- 搜索 overlay：铺满 stage；结果区 flex:1 overflow-y:auto；footer 贴底；任意高度可操作。
- 宽度适配：520–1000+ 无横向溢出；窄宽度下左栏仍 ≥200、右栏 ≥约 280；标题/价格用 clamp 或自适应字号在极端宽度不溢出（可在 560 以下微调）。
- 动效/减少动态/ARIA 契约延续 v3。

### 4.2 图表测量
- buildChartKit 不再接受固定 W/H 常量作为渲染尺寸；每次 render 测量容器 clientWidth/Height（整数），设置 SVG viewBox/pixel size 并按实际 width 决定采样列数；ResizeObserver（rAF 去抖）触发重绘，数据到达/模式切换/详情打开同样按当前尺寸重绘。
- 十字线：基于当前 SVG/overlay 的 getBoundingClientRect 宽度换算比例；tooltip 位置 clamp 在容器内。价格轴位置随实际图表宽度/高度。
- 隐藏态（detail 未打开）不测量 0；打开后按实际尺寸首绘；窗口 resize 在详情/搜索打开时也即时重排。

## 5. 验收清单
1. 宿主编译成功；NotchSizingTests 断言：420 不再被当上限；preferred 600/900 在安全屏幕内保持；>可用高度的请求按 screen − shadow − topInset clamp；极矮屏回退 base；>420 的描述符通过结构校验但非法字段仍被拒绝；contentOnly 实测网页 innerHeight = shape − 60（由扩展布局日志/真机验证）。
2. npm test 全绿（0 skip）：含 /api/layout 校验、动态 updateNotchExperience stub、流体静态契约、多视口运行时。
3. 多视口（至少 638×400、638×530、638×760、560×400、760×650、900×760；以及高度 300/320 压力）：无页面级横/纵滚动；topbar/footer 在视口内；workspace 底 ≤ footer 顶；主图/详情图尺寸随容器变化且不重叠；列表内部可滚动；详情/搜索可用；拖拽/键盘排序正常。
4. 真机：Atoll-Fix 新构建；A股 tab 默认三指数（或任意 n≤4，4 项同得 shape 460 → 482pt 物理刘海）时窗口高于旧 442pt，自选增到 ≥6 时窗口动态增长，删除后回落；实际页面填满；详情正常；重启保持。
5. 公开仓库 v4.0.0、宿主 PR #1009 更新、文档（DESIGN-v4、LIVE-VALIDATION-v4、README/CHANGELOG/预览）。

## 6. 已知边界（诚实声明）
- AtollExtensionKit 上游仍带 420 便捷校验；宿主显式按自身策略放行并将结果校验其他字段，未修改第三方依赖；若上游后续提供语义化 sizePolicy，可移除该兼容层。
- 宽度由宿主既有 notch 宽度设置决定（本机 690pt 窗口 / 638pt 网页），扩展不请求宽度；页面在宿主给出的任意宽度流体适配。
- 动态高度以自选数量为主要驱动，上限可见 12 行由内容策略决定；超过后列表内部滚动，不是宿主/协议上限。
- 多标签同改仍 last-write-wins；行情数据源、搜索接口边界同 v3。

## 7. 评审后修订（2026-12-25，P1-1 复审前）

初评发现窄屏 compact 回归：为避让窄右栏数值溢出，v4 初版把数据带改为 2 列×4 行（70px 高），在 520–600×300 时把右栏图高挤到 0（520×280 更会裁切/重叠）；520×280 详情价格轴 3 标签也超过绘图区高度。修订如下，并把边界如实写回 README/本文件：

1. **compact 数据带改 4 列×2 行、纵向格**：`.compact-focus .focus-stats` 与 `.fsk-stats` 均 4 列（`minmax(0,1fr)`）、row-gap 4、高仍 48px；每格 22px、标签在上（9px/10px，唯一 <10px 的显式例外）数值在下（10px/12px）；窄 286px 右栏下 655.87 万手 / 1518.75 亿等完整显示不省略。300 高主图恢复至约 14px。
2. **≤290px 极矮视口降级**：`@media (max-height: 290px)` 隐藏非必要图例（focus legend / skeleton legend / detail legend）、收紧 shell/detail 上下留白与 footer/统计间距；520×280 主图约 25px、详情价格轴 3 标签完整位于容器内。该 query 是优雅降级而非固定布局，≥300 高度不触发，638×360 与 v3 几何逐像素一致。
3. **实际支持区间说明**：宿主内容策略最小 shape 460 → 页面 400；因此 520–638×300/320 与 520/638×280 属于压力边界（300 高主图约 14px，可操作但可读性弱），推荐正常页面高度 ≥400。契约不再声称 280/300 具有与 400 同等的阅读体验。
4. **详情时间轴**：`#detailTimeAxis` 恢复 `position: relative`，绝对定位 `.axis-tick` 相对自己的容器定位（修复 v4 初版刻度跑顶/撞价格轴），QA 增加刻度 containment 与不相交断言。
5. **页面重试定时器**：`postLayoutReport` 发送新上报前清除旧 `retryTimer`；无 AbortController 的 8s 超时也会 `finish(false)` 解开 inFlight。
6. **测试诚实性**：120ms 最小间隔仅有源码契约断言（无计时行为测试）；socket 断线重连重置仅代码审查，无行为测试；宿主源码契约在无 `host/Atoll` 的公开 clone 中显式 skip。runtime-v4 增补窄/矮矩阵与详情价格轴断言。


## 8. v5（2026-12-28）：移除兼容层，Kit fork + 用户最大高度设置

- **去掉宿主归一化绕过。** fork `iuin8/AtollExtensionKit` main `c5958c2`：`TabConfiguration.isValid` 对 `preferredHeight` 仅要求正有限数；`AtollWidgetWebContentDescriptor.init` 去掉 420/640 clamp。宿主 `ExtensionDescriptorValidator` 直接调用 kit `descriptor.isValid`，不再构造归一化副本。
- **Kit 依赖改为 fork：** 宿主 SPM 指向 `https://github.com/iuin8/AtollExtensionKit`，pin `c5958c258fab8285654d94f51e1e59e11f826d28`。
- **用户最大高度：** 设置 → 扩展 → `Limit extension tab height`（默认关）；开启后 `Maximum tab height` 滑块 360–1200pt、步长 20、默认 760pt。
  - 有效上限 = `max(baseHeight, min(screenAvailable, userMaxHeight ?? screenAvailable))`；请求再 clamp 到 `[baseHeight, 有效上限]`。
  - `extensionTabHeightLimitEnabled` / `extensionTabHeightLimit` 默认 false / 760；Defaults publisher 在 `currentView == .extensionExperience` 时实时 `updateWindowSizeForTabSwitch()`，滑块调整立刻改变当前打开的扩展 tab 窗口。
  - 默认关闭时行为与 v4 的屏幕安全区一致；这是用户主动限制，不是协议/库硬上限。
- **本机安装：** 官方版与旧 Atoll-Fix 移到 `~/.Trash/atoll-official-backup-20261228-130837/`；`/Applications/Atoll.app` 为 Apple Development 签名的 fork。新签名使 TCC 权限重置（可选 Downloads/Bluetooth/Apple Music 均拒绝；Accessibility 需按需重新授予）。
- **真机：** 6 项默认 690×552；开启上限默认 760 仍 552；滑块 460 → 690×482；实时 600→552、400→422、760→552；关闭→552。见 `docs/LIVE-VALIDATION-v5.md` 与 `docs/live-v5-*.png`。
- **残余：** Swift NotchSizingTests 仅编译未运行；Dynamic Island/外接屏未实测；host/kit fork 依赖与官方上游 PR 的取舍已披露。
