# atoll-astock v2.0.0 独立评审报告（task-4）

- 评审对象：`extensions/atoll-astock` 当前工作树（`docs/DESIGN.md`、`dashboard.html`、`index.js`、`lib/market.js`、`test/`、`preview*.png`、`README/ROADMAP/CHANGELOG`）。
- 评审方式：只读源码 + 本机 headless Chrome 独立探针（/tmp 临时脚本，未改扩展源码）+ 运行当前测试套件。
- 当前测试结果：`npm test` **38 pass / 0 fail**（35→38：新增 detail 与 interactions 共 5 个 Chrome runtime 用例；另 33 个 static/market/server-contract 用例）。
- 总体结论：**核心重设计达到目标**——638×260 三卡与全屏详情在 638/560/760 宽度均无溢出，视觉密度、颜色语义、focus trap、Esc/焦点恢复、1/2 快捷键、crosshair/tooltip、16 槽 K 线、XSS 卫生均通过源码检查和实际探针验证，无 P0。**但存在 3 个 P1（需修复/补测后发布）与 6 个 P2（可跟进）**；主要风险在真实 `index.js` 与 dashboard 的断线/缺失数据集成路径，而现有 38 个测试未覆盖这一层。

## P0

无。未发现崩溃、数据丢失、XSS、布局破损或键盘陷阱失效。

## P1

### P1-1 真实集成中“离线”几乎不会出现：上游 Tencent 失败时 `/data` 仍返回 HTTP 200 旧数据，dashboard 会继续显示为在线/交易中；分时接口失败还会清空旧图

- 位置：
  - `index.js:305-313`（`dataSnapshot()` 只有 `phase/updatedAt/quotes/candles/minute`，没有 online/error/stale 字段）
  - `index.js:370-385`（`refreshData()`；`state.updatedAt` 只在成功时更新，但失败时保留旧 `state.quotes`）
  - `index.js:441-466`（`loop()` 的 `catch` 只记录 `lastError`，不把错误放进 snapshot）
  - `index.js:339-341`（本地 `/data` 永远 `send(200, ...)`）
  - `index.js:201-218` + `374-379`（`fetchMinuteData` 每个指数单独 `catch` 后返回 `{candles:[],minute:[]}`，`refreshData` 把 `state.candles/minute` 覆盖成空数组，旧图直接丢失）
  - `dashboard.html:1889-1906`（dashboard 只在本地 `fetch('/data')` 非 2xx/JSON 解析失败时走 `handleOffline`）
  - `dashboard.html:1567-1581`（在线状态完全由本地请求成功 + `data.phase` 决定）
- 问题：生产环境里 `index.js` 的本地 HTTP server 始终可用；上游 `qt.gtimg.cn` 失败/超时的真实表现是：`loop()` 捕获异常但 `/data` 仍返回 200 + 旧的 quotes/updatedAt + **当前时刻的 `marketPhase()`**。dashboard 会 `applyData` 成功、`state.online=true`，交易时段 pill 仍显示“交易中”并保持 live 脉冲，footer 显示“更新于 <旧时间>”，不会出现 DESIGN §4 要求的 `离线` / `连接中断 · 显示 HH:mm:ss 数据` / `连接中断 · 正在重试`。如果失败发生在首次启动，`quotes` 仍为 `[]`，页面显示“暂无数据/等待数据”，而不是“离线/暂时无法获取行情/正在重试”。另外分时接口单次失败会被当作空数据覆盖三张旧图（页面显示“暂无分时数据/暂无K线数据”），与 DESIGN §4“任一次 fetch/JSON 失败不清空旧数据、保留最后一次图/统计”直接冲突。
- 为什么测试没抓到：`test/support/server.mjs:45-47` 通过让本地 fixture `/data` 直接返回 503 来模拟失败，`test/runtime.test.mjs:193-988` 的 5 个用例从未经过 `index.js` 的 `/data` 真实生成逻辑；这测的是 dashboard 的“收到非 2xx”分支，而生产的 `/data` 永远 2xx。
- 最小修复建议：
  1. `dataSnapshot()` 增加 `online`（如 `!lastError` 或 `lastFetchSuccess` 状态）、`lastError`、`lastSuccessAt`，`phase` 用最后一次成功时的 phase（或同时给出 `serverPhase`）；失败后 `/data` 仍返回 200 但带 `online:false`。也可以让 `/data` 在上游失败时返回 503 并保留缓存，但 dashboard 需保留旧数据。
  2. `dashboard.html` 的 `applyData` 用 `data.online !== false` 设 `state.online`（而不是恒 `true`）；`online:false` 时保留旧数据并调用离线 UI 路径；首次无数据时显示重试文案。
  3. `fetchMinuteData` 失败时返回 `null` 或保留上一次 `state.candles/minute`，不要用空数组覆盖成功缓存；至少要区分“确实无数据”与“本次请求失败”。
  4. 增加一张真正经过 `dataSnapshot()`/`/data` 的失败/恢复集成测试（而非只让 fixture server 503）。

### P1-2 上游字段缺失/非有限值被伪造成“有效价格/平盘”，违反缺失统一 `--` 的契约

- 位置：`index.js:164-190`：
  - `:179` `price: Number.isFinite(price) && price > 0 ? price : previousClose`（现价缺失时用昨收冒充现价）
  - `:188` `pct: Number.isFinite(pct) ? pct : 0`（涨跌幅缺失时伪造为 0）
  - `:180-187` 其他字段用 NaN 是正确的，但 `change`/`pct` 与 `price` 的口径不一致
- 问题：`dashboard.html:779-781` 的 `validQuote` 只要求 `price` 有限且 >0。若上游某指数现价字段为空/0（停牌、字段缺失、异常响应），但 `previousClose` 有限，则 `price` 被填成昨收、`pct` 被填成 0：卡片/详情会显示成有效红色/绿色/平盘行情（昨收、“平盘 0.00%”），而不是 DESIGN §3.6/§4 要求的 `--`、`暂无数据` 与 disabled 卡片。若现价有效但 `pct` 非有限，则显示为“平盘”——虚假的平盘信号。前端其实已能正确处理 `pct/change` 为 null：我用 fixture 把 `pct/change=null` 时，界面正确显示灰色 `dir-none`、`pts --`、`chip --`、`aria 暂无涨跌`，说明问题在服务端归一化而非 UI。
- 最小修复建议：`fetchQuotes` 对 `price`、`previousClose`、`open/high/low/amount/amplitude/change/pct` 一律保留 NaN（或显式 `available` 标志），不要在服务端用昨收/0 代替；若产品确实要“停牌显示昨收”，应同时把 `pct/change` 标为缺失并给出明确状态，而不是伪装成平盘。补一条缺失字段的 `/data` 集成测试。

### P1-3 38 个测试是真实有效的子集，但覆盖不足且关键时刻静默跳过，无法捕获上述集成回归

- 位置：`test/runtime.test.mjs:193,430,537,735,826`（仅 5 个 runtime 用例）；`test/runtime.test.mjs:19-20`（无 Chrome 时 `skip`）；`test/server-contract.test.mjs:17-81`（只做源码正则/语法/fixture 检查，不执行 `index.js` 请求路径）；`test/support/server.mjs:45-47`（fixture 层 503）。
- 已真实覆盖（正面）：638×260 卡片几何/字体/方向色/ARIA、line/candle 图元与 16 槽归一（`runtime.test.mjs:193-535`）、全屏详情几何/八项数据/固定轴/crosshair tooltip 边界（`:537-733`）、平盘与 Arrow/prev-next/announcer/Esc + 焦点恢复（`:735-824`）、四角点击开详情、1/2+修饰键+localStorage、Tab/Shift+Tab trap、scale 保持几何、inner click 不关闭、关闭焦点恢复（`:826-988`）。这些断言粒度细、结合真实 Chrome DOM/getBoundingClientRect，不是空壳测试；我在开发中看到的唯一失败是鼠标停在第三卡时 `:hover translateY(-1px)` 导致坐标 46→45.41 的测试隔离问题，不是实现回归，测试工程师已按布局/hover 处理。
- 缺口（按 DESIGN §7 对照）：
  - 只有 638×260；**560/760 宽度**、无横向溢出、响应式几何未纳入测试（我的探针验证通过，但回归仍无人守）。
  - **加载 skeleton/aria-busy、首次离线、已有数据离线+恢复、空数据/部分缺失数据、单指数缺图** 均无 runtime 用例（仅 static 检查 ID 存在）。
  - **prefers-reduced-motion**（shimmer/脉冲/位移动画禁用）无测试；`test/support/chrome.mjs:213` 虽支持 reducedMotion 参数但未被使用。
  - **轮询 ≥3 次 DOM 身份稳定/焦点/十字线不跳/相同数据不写 DOM** 无测试；只有模式切换后的卡 DOM 身份断言。
  - **完整组合 URL** `?mode=candle&scale=fit&detail=sh000688&crosshair=0.5&preview=1` 无直接 runtime 用例（我的探针验证通过）。
  - **index.js 运行时行为**（fetchQuotes/fetchMinuteData 失败保留、RPC 注册/清理、本地 `/data` 字段）无测试；`marketPhase`/`buildCandles` 纯函数测试很强，但不能替代服务端集成。
  - 无 Chrome 时全部 runtime 用例 skip，`npm test` 仍显示绿色：CI 未安装 Chrome 时会悄悄失去全部渲染/键盘/状态验收。
- 最小修复建议：先补 P1-1/P1-2 涉及的 `/data` 离线与缺失字段集成测试（可以从 `index.js` 抽出纯函数 snapshot/reducer，测试不要起真实网络），再加 560/760、loading/empty/offline/reduced-motion 和一次多轮轮询稳定性测试；在 CI/验收脚本中把 `skip` 视为失败或显式失败提示（至少输出醒目警告）。

## P2

### P2-1 交易中 now 点会与最后一根分钟数据在同一分钟重复，均价被重复计入；phase 缓冲区也会放大该问题

- 位置：`dashboard.html:863-871`（`buildSeries` 追加 now 点，不检查 `nowT` 是否已存在于最后一点）
- 证据：fixture `phase=交易中, updatedAt=15:00:30` 下探针得到 243 个点（242 原始点 + now），路径末尾为连续两次 `L552.00 37.15`；tooltip 取到 now 点显示 `15:00 3619.74 ... 量 0 手`，`avg` 把同一价格再加一遍。实盘中在 `updatedAt` 所在分钟已被 minute 接口覆盖时会出现同样重复（分钟接口 09:30 后就有当前分钟数据，`index.js` 每 3s 刷新 updatedAt 而图表 30s 才刷新）。
- 最小修复建议：仅当 `nowT > last.t`（或 `nowMin > last.minutes`）时追加 now 点；若同一分钟则用 `quote.price` 替换最后一点并重算均值，不要追加重复 x；或明确 now 点只用于视觉点而不参与均价/量统计。
- 相关边界：`lib/market.js:21-25` 把 09:15–09:29、11:30–11:35、12:55–12:59、15:00–15:05 都判为 `交易中`（测试 `market.test.mjs:28-39` 固化了这些值），因此 15:00–15:05 会触发上述 now 点重复，12:55 就已显示“交易中”。若这些 5 分钟缓冲是行情源延迟的刻意设计，请在 DESIGN/注释中写明并只让 UI 的 live 脉冲在真正连续竞价时段开启；否则应收紧 `marketPhase` 并同步测试。

### P2-2 详情进出场动效与“不点背景关闭”的规范声明和实现不一致

- 位置：`dashboard.html:303-315`（`.detail` 只有 `animation: detail-in`）、`:451-453`（`@keyframes detail-in` 只有 `opacity`，无 `translateY(6→0)`；`--dur-panel` 只定义 180ms，无 140ms exit）、`:1782-1802`（`closeDetail` 立即设 `hidden=true`，无退出动画）；对照 `docs/DESIGN.md:255-262,296-297`。
- 另 `dashboard.html:1941` 绑定了 `if (event.target === detail) closeDetail()` 的 backdrop 关闭；DESIGN §3.3.6（`:297`）明确要求“不实现 backdrop 点击关闭”。在受支持的 560–760 宽度下 `.detail-shell` 覆盖 100%，此分支实际点不到；但它是与规范相反的死逻辑，且 >760 会暴露背景并误关闭。
- 最小修复建议：删除 1941 的 detail 背景关闭监听（保留内层不关闭测试即可）；要么实现 140ms exit + `translateY`（需要处理关闭动画期间重开/焦点/隐藏时序），要么把 DESIGN 的动效/退出表述改成“无退出动画、立即隐藏”并移除未使用的 `--dur-panel`/`--ease-in` 声明与 `detail-in` 的 180ms 不一致。

### P2-3 首次请求失败后 `#liveAnnouncer` 永久停留在“正在加载行情”

- 位置：`dashboard.html:587`（初始 live region 文案）、`:1872`（只在 `applyData` 成功时清空）、`:1883-1888`（`handleOffline` 不更新它）。
- 证据：探针让本地 `/data` 返回 503 后，`#market` 正确显示离线/连接中断 · 正在重试，但 `#liveAnnouncer.textContent` 仍为“正在加载行情”，直到未来某次成功才清空。读屏用户查询状态或 live region 内容时会得到过期的“正在加载”信息。
- 最小修复建议：在 `handleOffline` 首次失败且无数据时把 liveAnnouncer 设为“行情连接中断，正在重试”或清空；保持 `#market` 的 polite 播报不重复；成功后再清空。

### P2-4 格式/解析边界缺少防御：畸形 `quoteTime` 直接输出垃圾，分钟时间校验不足，极小负数显示 -0.00

- 位置：`dashboard.html:760-764`（`fmtQuoteTime` 只检查长度 ≥14 就直接切片拼冒号；如 `abcdefghijklmn` → `ij:kl:mn`）；`lib/market.js:45-63`（`parseMinutePoints` 只检查 price>0 和 hour/minute 为有限数，未验证 hhmm 为 4 位数字、hour≤23/minute≤59；“9999”会得到 minute=6039；“   3610 100”空白 hhmm 会被当成 00:00）；`lib/market.js:75-79`（buildCandles 对越界分钟直接 clamp 入库）；`dashboard.html:745-747`（`(-0.004).toFixed(2)` 输出 `-0.00`，配合方向 ▼/绿色会出现“-0.00%”）。
- 最小修复建议：`fmtQuoteTime` 用 `/^\d{14}$/` 校验且检查月日时分秒范围；`parseMinutePoints` 校验 hhmm 长度 4、全数字、hour≤23、minute≤59，并限制交易时段/合理范围；`fmtPct/fmtPts` 先 round 到 0.01，若结果为 0 则去掉负号并归入 flat 语义。

### P2-5 本地 HTTP 服务的安全/资源卫生：宽泛 CORS `*` 与无界 `seen` Set

- 位置：`index.js:320-337`（`send` 对所有响应加 `Access-Control-Allow-Origin: *`，包括 `/` 与 `/data`；`seen` Set 在路由判断前以 `url.pathname + UA` 为 key 加入，任意本地/网页请求可用不同随机 path/UA 无限增长内存）；`:342-345`（`/viewport` 把任意 `url.search` 写日志）。
- 风险：dashboard 与 `/data` 同源（都来自 `http://127.0.0.1:<dashboardPort>`），不需要 CORS `*`；随机端口且仅本机降低被利用面，但恶意本机进程/浏览器页面探测到端口后仍可读行情、刷内存/日志。
- 最小修复建议：去掉 `Access-Control-Allow-Origin: *`（或仅允许同源/无 Origin 的本机导航）；`seen` 只记录已知 pathname 或设置上限/清空；日志截断 query 长度。

### P2-6 公开发布材料仍是旧 168/228/256 版本；DESIGN 有一处尺寸笔误；测试目录残留私有探针脚本

- 位置与证据：
  - `README.md:5,30,41,48-49` 仍写 228pt shape / 168pt page / 28pt shadow / 256pt window、`@media (max-height:200px/240px)` 压缩布局、点背景关闭详情——全部与当前 `dashboard.html`（320/260、无高度媒体查询、无（目标宽度内）背景关闭）矛盾。
  - `ROADMAP.md:5-10` 仍把 v1.13.x 写为 current（228/168/256），没有 v2.0.0 计划；`CHANGELOG.md:1-15` 最新仍是 1.13.1，而 `package.json:3` 已是 2.0.0。
  - 根目录 `preview.png`、`preview-detail.png`、`preview-kline.png` 仍是旧设计 **1276×336**（168pt@2x 紧凑版），不是当前 260pt 布局的 1276×520；DESIGN `:444` 已要求合入时同步，但无人更新。
  - `docs/DESIGN.md:361` 写 “532 时图区由 552px 缩到 472px”，按 `532 − 46 − 12` 实际为 **474px**（探针实测 detailChart width=532，plot column=474）；建议改成 474。
  - `test/.smoke.mjs`、`test/.probe.mjs` 是开发探针临时文件（未纳入 `npm test` glob），含大量 console JSON，建议删除或移入 `scripts/`。
- 为什么是 P2：不影响运行时代码，但会导致用户按 README 得到错误契约/行为、发布页展示旧截图，属于 v2.0.0 发布前应清理的交付物卫生。
- 最小修复建议：同步更新 README/ROADMAP/CHANGELOG；用当前 `dashboard.html` 重新生成 3 张 1276×520 截图替换 preview 文件；修正 DESIGN 472→474；清理私有探针文件。

## 已核对通过的项目（含证据）

1. **几何/溢出**：独立探针在 638×260、560×260、760×260 下 `documentElement/body.scrollWidth == innerWidth`、无纵横向页面滚动；638 时卡片 x=12/220/428, w=198, h=176；header x12 y8 w614 h32；footer x12 y228 w614 h22；detail 覆盖 638×260，detail-head x14 y10 w610 h50，detail-chart x14 y66 w610 h136，stats x14 y208 w610 h44，8 个 `.stat` 148×20 且 scrollWidth==clientWidth（560 时 128.5、760 时 178.5，均无溢出）。当前 `/tmp/review-line.png`、`/tmp/review-detail.png` 目视：三卡信息密度、30px/36px 大价格、白黄线、量柱、8 项数据、22px stage 圆角均达到 DESIGN 的“Obsidian Tape”目标，不是旧 168/200 妥协布局。
2. **键盘/focus**：探针与 runtime 测试均验证初始焦点落在 `#detail`；Tab 顺序 `detailPrev → detailNext → 分时 → K线 → detailClose → detailPrev`；Shift+Tab 反向 wrap；ArrowLeft/Right 在三个指数间循环并更新 `#liveAnnouncer`；Esc 隐藏详情、移除 shell inert/aria-hidden、焦点回到触发卡（无 lastCard 时回同 code 卡或首个模式按钮）；`1/2` 在主页/详情内切换 mode 并写 localStorage，带 Meta/Ctrl/Alt 不触发；卡片用原生 button，无嵌套交互/无 `role=button` 替代。
3. **ARIA/可访问性**：dialog `role/aria-modal/aria-labelledby/aria-describedby/tabindex=-1`、背景 inert+aria-hidden、关闭 hidden+aria-hidden 正确；`#market` role=status polite atomic；“图表类型/卡片时间轴”为 role=group + aria-pressed；卡片 aria-label 含名称/现价/方向/百分比；图表 `role=img` + 动态 aria-label、内部 SVG `aria-hidden/focusable=false`；8 项数据为 `<dl>/<dt>/<dd>`；最小可见字号实测 10px、无 6.5–9px；`prefers-reduced-motion` 对 shimmer/脉冲/hover/press/详情动画有显式覆盖（JS `animateCharts` 也提前 return）。
4. **对比度**：用 WCAG 公式重算 DESIGN 表：`#f5f7fa/#b7c2d2/#8d9bb0/#ff656a/#3bd483/#a6b2c3/#ffd166/#ffc857/#f2f6ff` 在合成卡底 #162334 上分别约 14.78/8.81/5.62/5.53/8.26/7.38/11.0/10.31/14.65:1，与 DESIGN §2.1 完全一致；涨跌 chip 在方向淡底上 up/down/flat 约 4.61/6.35/5.88:1，均 ≥4.5。
5. **XSS/资源隔离**：`dashboard.html` 无 `innerHTML/outerHTML/insertAdjacentHTML/document.write`；所有数据文本经 `textContent`/`createElement`/`setAttribute`，SVG 属性仅内部常量/数值；URL 参数白名单（mode/scale/detail/crosshair 数值 clamp/preview 布尔）；无外链字体/脚本/图片/iframe/@import/url(http)；只 fetch 相对 `/data` 与 `/viewport`；探针收集 console/exception/log 均无错误（clean）。
6. **数据/图表纯逻辑**：`lib/market.js` 的 `buildCandles` 修正了 16 槽（11:30→slot7、13:00→slot8、15:00→slot15，跨午休累计量差分非负），market.test.mjs 有独立 oracle 校验 OHLC/volume；前端 `normalizeCandles` 兼容旧 18 槽合并（0-7→0-7, 8→7, 9-16→8-15, 17→15）并在 runtime 验证每卡 16 根、槽中心 x 对齐、红涨绿跌实体/影线/量柱；crosshair 坐标与 `yForPrice` 同一映射、tooltip 始终夹在 552×106 内（探针验证 10:18/0.2、K线 13:00/0.5 和右边界都通过），无旧 H=140/120 错位。
7. **DOM/定时器卫生**：卡片与详情 chart kit 在 boot 创建一次，轮询只更新文本/属性（setText/setAttr 先比较），无每次轮询重建卡片/监听器；只有一个链式 `setTimeout(poll)`，无并发 poll；`Element.animate` 仅模式切换且 reduced-motion 跳过；无 `setInterval`/ResizeObserver 泄漏。唯一注意的 Set 增长在服务端 `seen`（P2-5）。
8. **真实错误提示**：本地 `/data` 返回 503 时，has-old-data 与首次失败两条 UI 分支均按 DESIGN 工作（探针复现：首次失败显示离线/连接中断·正在重试/暂时无法获取行情/卡片 disabled；已有数据失败显示离线/连接中断·显示 15:15:37 数据/保留 3619.74 与旧图）；问题只在真实服务端如何产生这类失败信号（P1-1）。

## 建议的修复顺序（不大改代码）

1. 先修 **P1-1 + P1-2**（都在 `index.js` 数据路径 + `dashboard.html` 一个 online 分支，改动很小），并让失败/缺失用例走 `dataSnapshot()` 真实逻辑；这是发布前阻断项。
2. 补 **P1-3** 中 560/760、loading/empty/offline/recovery、reduced-motion、组合 URL 的 runtime 断言，并把无 Chrome 的 skip 在验收中显现。
3. P2 的 now 点重复（P2-1）、`fmtQuoteTime`/解析校验（P2-4）可随数据边界一起修；P2-2/P2-3 按规范二选一更新实现或 DESIGN；P2-5/P2-6 发布前清理。

评审结论：**核心 UI/交互重设计质量高，可以保留；在修复 P1-1/P1-2 并补上对应回归测试、同步发布文档/截图后，可发布 v2.0.0。**

---

## Post-fix 复审（task-7）

- 复审范围：修复后的 `index.js`、`lib/market.js`、`lib/state.js`、`dashboard.html`、`README/ROADMAP/CHANGELOG/DESIGN`、`preview*.png`、`test/*`（task-6 已完成）。
- 当前测试快照：`npm test` **61 pass / 0 fail / 0 skip**（market 22 + state 10 + static 10 + server-contract 7 + runtime Chrome CDP 12：runtime 5 + runtime-states 3 + runtime-live 2 + runtime-responsive 2），约 12s。
- **结论：P0=0，P1=0（原 P1-1/P1-2/P1-3 均已关闭），release-ready = YES。** 以下 P2 均为非阻断残余，建议发布前顺手处理第一条与文档两条。

### P1 关闭证据

1. **原 P1-1（真实断线数据路径）— CLOSED**
   - `lib/state.js:3-27` 新增 `createMarketState/dataSnapshot(state)`；`/data` 现在含 `online/lastSuccessAt/lastError`；`index.js:289-291` 路由已正确调用 `dataSnapshot(state)`（`server-contract.test.mjs:75-114` 同时守卫 no-arg TypeError 回归）。
   - `lib/state.js:40-52` 的 `applyQuotesSuccess/markOffline` 与 `lib/state.js:31-38` 的 `mergeMinuteData` 保留旧 quotes/candles/minute/phase/timestamps；`index.js:320-334` 在图表请求后合并，`index.js:398-403` 的 `refreshData()` 失败走 `markOffline(state,error)`；`index.js:161-180` 单指数分时失败返回 `ok:false`，`mergeMinuteData` 保留该指数旧图（不再用空数组覆盖）。
   - `dashboard.html:1885-1921` 使用 `data.online !== false`；已有数据离线保留旧卡/旧图/旧 footer 时间，首次离线（HTTP 200 + `online:false`、空 quotes）显示 `离线` + `连接中断 · 正在重试` + `暂时无法获取行情` + disabled 卡片；`runtime-live.test.mjs:34-181` 覆盖 HTTP 200 `online:false` 旧数据保留、焦点/十字线/节点身份与恢复，`runtime-states.test.mjs:280-346` 覆盖首次 HTTP 503 离线与下一轮恢复。
   - 我的独立探针（/tmp，基于真实 snapshot 形状）：HTTP 200 `online:false` 首包 → `market=离线, updated=连接中断 · 正在重试, prices=[--,--,--], empties=[暂时无法获取行情×3], disabled=true`，恢复后 `market=已收盘, updated=更新于 15:15:37, ann=''，卡片原位可用`；已有数据离线保留 `3619.74` 并冻结 15:15:37。
   - **残余 P2（见下）**：仅分时接口部分失败时保留旧图但 `online` 仍为 true；`README.md:86`/`DESIGN.md:9` 的 `/data` 字段说明尚未同步新字段。

2. **原 P1-2（缺失字段伪造行情）— CLOSED**
   - `lib/market.js:103-143` `parseQuoteText` 把空白/非法字段保持 `NaN`（JSON 序列化为 `null`）；`price` 不再回退 `previousClose`，`pct` 不再回退 0；缺失指数返回全 `NaN` 占位 quote；`index.js:151-159` `fetchQuotes` 委托该解析。
   - `market.test.mjs:205-295` 覆盖正常字段、空白/非法字段 NaN/null、缺失指数；`server-contract.test.mjs:116-129` 验证报价字段与空字段。我的探针把 `quotes[0]` 的 `price/previousClose/pct/change` 设为 `null`：卡片为 `disabled=true`、`price --`、`pts --`、`chip --`、`dir-none`、`暂无数据`、aria `查看上证详情，暂无行情`，不再伪造昨收/平盘。

3. **原 P1-3（测试覆盖）— CLOSED**
   - 现共 61 个测试，其中 12 个真实 Chrome CDP runtime：新增 560/760 响应式几何与无溢出（`runtime-responsive.test.mjs:35-145`）、组合 URL `candle+fit+detail+crosshair=0.5`（`:147+`）、loading skeleton→首包零位移（`runtime-states.test.mjs:43-138`）、空/部分缺失/单指数缺图/无效 quote（`:140-278`）、首次离线+恢复（`:280+`）、HTTP 200 `online:false` 旧数据保留+恢复+DOM 身份/焦点/十字线稳定（`runtime-live.test.mjs:34-181`）、prefers-reduced-motion（`:183+`）。`lib/state.js` 有 10 个纯函数测试覆盖 apply/snapshot/merge/offline。
   - `runtime.test.mjs` 原有 5 个 638×260 line/candle/详情/交互测试仍全过；`npm test` 0 skip（本机有 Chrome），无 console error/未捕获异常。
   - 说明：缺 Chrome 时 runtime 仍会按设计优雅 skip（CI 需确保安装 Chrome）；首次 offline 的 HTTP 200 `online:false` 空 snapshot 场景未直接纳入测试（测试用 503 测首次失败、用 `online:false` 测已有数据）；不影响真实 host 流程（tab 仅在首次成功后才注册，之后离线均已有旧 quotes）。

### P2 残余（非阻断）

1. **首次 HTTP 200 `online:false` + 空 quotes 时 `#liveAnnouncer` 仍停留在“正在加载行情”**
   - 位置：`dashboard.html:1895-1902`（`applyData` 仅在 `incomingOnline || hasQuotes` 分支清除 loading/retry 文案；`else if (!state.loaded)` 只设 `failedOnce=true`，没有写重试文案）；`:1913-1918` 的 `handleOffline` 只覆盖本地 fetch 非 2xx/JSON 失败路径。
   - 证据：探针返回真实形状的 HTTP 200 首包 `{online:false, quotes:[], updatedAt:0, lastError:'行情接口 HTTP 502'}` 时，`#market` 正确显示 `离线`、三卡显示 `暂时无法获取行情`、footer `连接中断 · 正在重试`，但 `#liveAnnouncer` 仍是 `正在加载行情`；恢复成功后会被清空，功能不受影响。
   - 最小修复：在 `applyData` 的 `else if (!state.loaded)` 分支设 `liveAnnouncer.textContent = '行情连接中断，正在重试'`（与 `handleOffline` 一致），并加一条 HTTP 200 首包离线断言。

2. **仅分时/图表请求部分失败时不进入 offline/不显示降级提示**
   - 位置：`index.js:161-180`（单指数 catch 返回 `ok:false`）、`:320-334`（`mergeMinuteData` 保留旧图后仍调用 `applyQuotesSuccess`，清空 `lastError` 并设 `online=true`）。
   - 影响：价格仍在正常刷新时，某一指数图表请求失败会保留旧图（已不会清空），但页面仍显示“交易中/已收盘”正常状态，用户无法知道该指数图表是旧数据；若 DESIGN §4 严格按“任一次 fetch/JSON 失败 → 离线”解释，这里仍是语义缺口。比修复前（空图覆盖旧图）明显改善，不阻断发布。
   - 最小修复（可选）：在 `state` 增加 `chartError/partial` 标记并在 snapshot/footer 轻量展示，或严格按 DESIGN 将图表错误计入 `lastError`。

3. **文档残余不一致**
   - `README.md:86` `/data` 契约仍只列 `{ phase, updatedAt, quotes[], candles[], minute[] }`，缺新增 `online/lastSuccessAt/lastError`；`README.md:83` 架构列表只提 `lib/market.js`，未提 `lib/state.js`；`docs/DESIGN.md:9` 同样仍写旧 5 字段。
   - `docs/DESIGN.md:296` 仍写“退出动画最多 140ms 后隐藏”，与同文档 `:255,262`“退出同步隐藏/纯 opacity 180ms”及实现（`dashboard.html:1772-1802` 立即 hidden）矛盾；`docs/DESIGN.md:352` 仍提“详情 translateY”，实际已不做 translateY。
   - 其余发布材料已核对：README/ROADMAP/CHANGELOG/package 均为 v2.0.0 / 320+260 / 342/344 正确口径；3 张 `preview*.png` 已更新为 **1276×520** 且目视为当前 260pt 设计（非旧 168pt）；DESIGN 472→**474** 已改；`.gitignore` 忽略 `test/.artifacts/`，`test/.smoke.mjs`/`.probe.mjs` 已移除。

4. **（可选小项）极小负涨跌的显示方向与四舍五入值可能观感不一致**：`dashboard.html:801-817` 的 `directionOf/dirSymbol/dirWord` 仍按原始 `pct` 判向，而 `fmtPct/fmtPts`（`:745-755`）把 `|pct|<0.005` 归零；例如原始 `pct=-0.004` 会显示绿色 `▼` + `0.00%`、aria“下跌 0.00%”。数值上方向判断没错，若产品希望“显示 0.00% 即视为平盘”，应把判向也基于 `roundedNumber(pct)`；否则可接受现状。

### 新修复项回归核对

- **now 同分钟**：`dashboard.html:874-894` 已按 `nowT > last.t` 追加、`nowT === last.t` 替换最后一点并 `sum += nowPrice - last.price` 重算均值。探针（`phase=交易中, updatedAt=15:00:30`）确认详情路径 242 点（不再是 243 重复点），末尾仅一个 `L552.00 37.15`，tooltip 显示 `15:00 3619.74 +0.10% / 均价 3622.52 / 量 13.32 万手`（不再 `量 0 手`）。
- **backdrop 移除**：`dashboard.html:1971-1973` 仅绑定 prev/next/close，无 detail 背景 click 关闭；`runtime.test.mjs:916-925` 验证点击标题/图/统计格不关闭。详情动画已按 DESIGN `:255,262` 同步为纯 opacity 180ms、退出立即隐藏。
- **fmt/parse 边界**：`dashboard.html:745-755` 负零归零、`fmtQuoteTime`（`:768-775`）校验 14 位数字与日期时分秒范围；`lib/market.js:32-36` 同步 `fmtPct`；`lib/market.js:46-66` `parseMinutePoints` 校验 4 位纯数字 hhmm 与 hour≤23/minute≤59（`market.test.mjs:75-82,162-203` 覆盖）；`state.test`/`server-contract` 覆盖 `dataSnapshot` 与合并逻辑。
- **安全清理**：`index.js:272-278` 已移除 `Access-Control-Allow-Origin: *`；`:284-287` `seen` 上限 32 且 pathname≤64；`:292-293` 日志 query 截断 160；`server-contract.test.mjs:104` 显式守卫无 CORS 头。dashboard 仍无 `innerHTML` 等注入 sink（static 测试通过）。
- **键盘/ARIA 回归**：原有 5 个 runtime 测试 + 新增 states/live/responsive 全部通过；focus trap、Esc/焦点恢复、1/2/Arrow、aria-live、reduced-motion 无回归。
- **预览与文档视觉**：3 张 preview PNG（1276×520）为当前 line/detail/K线真实数据截图，目视清晰、无裁切/溢出；`tab-location.png` 保持 1600×160 旧定位图（仅说明图标位置，不涉及旧布局）。

**最终复审结论：P0 无，P1 无；原 P1-1/P1-2/P1-3 均关闭，修复未引入新回归；v2.0.0 可发布（release-ready = YES）。** 上述 4 条 P2 为非阻断项，其中 liveAnnouncer 一行修复、README/DESIGN 字段与动画文案同步建议在发布前顺手完成。

