# REVIEW-v3 · atoll-astock v3 独立评审（自选终端 / 638×360 / 排序 / 搜索 / 详情）

- 评审：reviewer-v3（独立评审，task-15，Tree `fb924da7b3303782`）
- 时间：2026-12-23 12:45–13:00 CST（+08:00）
- 只读源码 + 独立探针；未修改仓库代码/测试，只写本报告。未触碰真实 `~/.atoll-astock`，未向运行中的 live 预览发写请求。
- **评审快照**：`extensions/atoll-astock/dashboard.html` mtime `12:50:47` sha256 `370f70639361b59689e03ad2…`；`index.js` mtime `12:37:16` sha256 `256477274cd232644f5901af…`；`lib/*.js` 12:07–12:10；`docs/DESIGN-v3.md` 12:44；`docs/RESEARCH-v3.md` 12:11；`README.md` 12:49。评审期间 UI/测试仍在更新，以下行号以该快照为准。
- 宿主：`host/Atoll` HEAD `9fa1a8b` + 未提交的 420 修订（仅 `NotchTabSize.swift`、`NotchSizingTests.swift`）。

## 0. 结论（先看这里）

**复审后最终结论（13:20，task-17）：Release-ready = YES（无 P0/P1 阻断；原 P1-1 与 8 条 P2 中 7 条已修复并由独立探针复验，见 §9）。** 本段以下为 **12:45–13:00 首次评审（No-Go）快照**，保留作历史证据；最终结论以本节与 §9 为准。

首次评审（修复前快照）：**No-Go，阻塞 1 条 P1**；无 P0。

| 级别 | 数量 | 摘要（修复前） |
|---|---|---|
| P0 | 0 | — |
| P1 | 1 | PUT 客户端 6s 超时早于服务端最坏 ~10s：用户看到「添加失败/保存失败，已回滚」，但服务端已落盘，约 3–9s 后又被轮询加回，提示与真实持久化相反（添加/删除/排序/撤销共用路径）。已用真实 dashboard + 延迟 fixture 复现。**→ 已修复，见 §9。** |
| P2 | 8 | 服务端并发刷新旧 quotes 覆盖新代码行情；Host 未校验；第二次损坏覆盖唯一备份；toast+liveAnnouncer 双播报；聚焦 4×2 数据带长数值裁切；搜索名 >24 码点无法添加；详情标题 100px≠110px；触控目标 <44×44。**→ 除触控尺寸按 DESIGN 保留（可接受）、live 双区仍同时播报（降为 P3 残留）外全部修复，见 §9。** |
| P3 | 3 | 搜索 combobox `aria-expanded` 恒 true；在途第二个 add 失败时丢了 addContext 文案变通用；RESEARCH-v3 仍写 380/440 旧结论（README/DESIGN-v3 已一致）。**→ 仍未改，非阻断。** |

**Release-ready 条件（已满足）**：P1-1 与服务端/客户端超时语义已修并新增回归测试；P2-1/2/3/5/6/7 已修；P2-4 部分处理（两个 live region 仍会各播一次，但不再逐字重复，降至 P3）；P2-8 按 DESIGN 保留；宿主 420 修订已提交为 `513b9b6`（见 §9）。

## 1. 方法与验证快照

### 1.1 做了什么
- 通读 `docs/DESIGN-v3.md`（500 行）、`docs/RESEARCH-v3.md`（657 行）、`dashboard.html`（3313+ 行，CSS/DOM/全部脚本）、`index.js`、`lib/{market,state,watchlist,watchlist-store,search}.js`、`test/` 全部用例与 `test/support*`（fixture/stub/chrome）。
- 运行 `cd extensions/atoll-astock && npm test` 两次（真实 Chrome headless，无 skip）。
- 独立探针（全部在 /tmp，不写仓库）：
  - `/tmp/reviewer-ui-probe.mjs`：真实 `dashboard.html` + `test/support-v3/server.mjs` fixture，638×360@2x Chrome，测详情标题几何、慢 PUT（putDelayMs=6500）、在途连加两只的 PUT 串行化。
  - `/tmp/reviewer-shot-probe.mjs`、`/tmp/reviewer-detail-probe.mjs`：主界面/30 只/编辑/搜索/详情截图与溢出量测（/tmp/reviewer-*.png）。
  - `/tmp/reviewer-server-probe.mjs` + `/tmp/reviewer-wrap-stub.mjs`：真实 `index.js` 拷贝 + 真实 `lib/`（symlink）+ 临时 `ATOLL_ASTOCK_HOME` + `test/support/api-stub.mjs`（仅从 fetch 入口加延迟），测 Host/Origin 与两个并发 PUT。
  - `/tmp/reviewer-store-probe.mjs`：直接 import `lib/watchlist-store.js` 测连续损坏与 symlink。
- 只读检查 live 预览 `http://127.0.0.1:63149`：`GET /` 200 177876 bytes；`GET /data` 带 `Accept-Encoding: gzip` 返回 200、`Content-Encoding: gzip`、`Vary: Accept-Encoding`、`Cache-Control: no-store`、Content-Length 4621；未发 PUT。
- 宿主：`git -C host/Atoll diff 75b8312..HEAD` 与当前 `git diff`（仅两文件）；读 `NotchTabSize.swift` 全文相关段、`matters.swift` 常量、`NotchSizingTests.swift`、DerivedData 下 `AtollExtensionKit` 源码校验器。**未运行 xcodebuild/Swift 单测**（只做静态评审 + 读取测试断言）。

### 1.2 测试快照
| 时刻 | 结果 | 备注 |
|---|---|---|
| 12:45 首跑 | `tests 110 / pass 107 / fail 3 / skipped 0` | 失败：missing quote/chart states、add failure rollback（expected 3 actual 4）、另一 runtime 断言；当时 QA 正在补 `runtime-reorder.test.mjs`、ui-engineer 正在改标题/搜索视口。 |
| 12:54:52 终跑（dashboard mtime 12:50:47） | **`tests 119 / pass 119 / fail 0 / cancelled 0 / skipped 0 / todo 0`**，25.16s | `npm test` 真实执行全部 Chrome runtime；无 `.skip/.only/todo`。 |

测试质量总体**好**：非空壳，真实浏览器、真实 DOM/键盘/IME/pointer 事件；先失败后修的过程也符合 TDD。缺口见 §7。

### 1.3 复核为「设计正确、有测试、无需报缺陷」的关键点（简述）
- **客户端写队列与对账**：`flushWatchlist` 单飞 + `pending` + `itemsEqual(items,sent)` 连续补发；`handlePutSuccess` 用服务端快照更新 `committedItems`，本地在途变更保留并继续 flush；`handlePutFailure` 回滚到 `committedItems` 并恢复焦点；`epoch/dataSeq` 丢弃跨越 PUT 成功的旧 `/data`（runtime-live「stale snapshot protection」实测通过）。我另测「在途加 A 再加 B」得到 2 个按序 PUT、最终 5 只、无丢失（探针 3）。撤销/删除/拖拽/键盘提起共用同一队列；`.is-new` 重排、`undoRecord` 失效、toast hover/focus 暂停计时、⌘Z 仅在有 undo 且非 input/detail 时生效均有实现与测试。
- **搜索**：250ms 防抖、Abort+seq、IME compositionstart 清计时器/忽略 input 与按键、compositionend 重新防抖、Enter 在 debouncing 时立即 flush、loading 忽略 Enter、结果去重/上限 12/代码白名单、`aria-activedescendant`、已添加行定位、30 上限、错误重试固定文案不泄漏上游、客户端 5500ms > 服务端 3500ms、`encodeURIComponent` 固定上游 smartbox、无 SSRF/注入；**整个 dashboard 无 innerHTML/outerHTML/document.write/eval/new Function**，搜索名/q 全部 `textContent`/`setAttribute`（`el.id` 用白名单后的 code），XSS 面无 sink。
- **拖拽/键盘**：仅 handle 起拖、`setPointerCapture`、4px 纵向阈值、ghost/placeholder/dropIndicator、`lostpointercapture`→cancel、pointercancel、Esc、window blur、visibilitychange 取消、`autoScroll` 仅 `scrollHeight>clientHeight` 时在上下 28px 热区 rAF 滚动且 clamp、`touch-action:none`、click 抑制；键盘 Space/Enter 拿起/放下、↑↓ 移项/选框、Esc 取消、Delete/Backspace 删除、roving tabindex、focusout 离开 rows 取消提起；reduced-motion 同时覆盖 CSS animation/transition、`animateCharts()`、ghost/lift 位移；全部有对应 runtime 测试（含 auto-scroll 30 只）。
- **a11y 大部分**：dialog `aria-modal` + `aria-labelledby/describedby`、shell `inert`+`aria-hidden`、搜索/详情 focus trap、关闭恢复触发元素、焦点在删除后落到邻居、搜索为 combobox+listbox+option+activedescendant、按钮均有名称、`:focus-visible` 2px、对比度实测：text-3 #93a3b8 on #0c1523 = **7.12:1**、text-2 11.06:1、up 6.42:1、down 9.53:1（disabled 3.48:1 豁免）、最小字号 10px。
- **后端**：PUT 仅 `application/json`、Origin 存在时仅允许 `http://127.0.0.1:<port>`/`http://localhost:<port>`（`Origin: null` 实测 403）、32KiB 上限（超限即停止缓冲并 413）、JSON/validate、保存失败不改内存态；目录 0700、文件 0600、open `wx` temp + fsync + rename + 失败清理 temp；损坏文件隔离为 `watchlist.corrupt.json`；symlink 目标保存时被 rename 原子替换、不会写到外部目标（探针）；默认启动不创建目录/文件；`/data` gzip 时 Content-Length 为压缩后字节、Vary/Cache-Control 正确、无 CORS 头；`/api/search` 长度 1–32 码点、固定上游、3.5s 超时、502 固定文案；`chartInFlight/chartAttemptAt/chartQueue` 每 code 至多 1 个在途/排队、队列上限受 30 只约束、移除代码在取槽时二次检查 watchlist、PUT 清理已移除 code 的 `chartAttemptAt`；空自选在线返回空 quotes/charts；上游失败保留旧 quotes/charts 并标 offline；missing quote 输出 null 占位、UI 显示 `--`，缺 chart 显示「图表加载中…」、空数组显示「暂无…数据」；`parseQuoteMap` 空字段/非法价保持 NaN 不伪造 0.00。
- **视觉几何（实测）**：638×360 文档/舞台无滚动溢出（doc scrollWidth/Height=638/360）；主界面/编辑/搜索/详情无越界元素；5 行 ×46 + 第 6 行 22px 露头；搜索 240px 视口 5 行完整；详情 552×136 主图、44px 价轴、172px 图表区、56px 统计带、footer y=336 h=16；详情 4 字「贵州茅台」+ 1688.88 + +88.88 +5.56% 实测标题 73px 完整显示、无挤占分段/关闭（截图 /tmp/reviewer-detail-settled.png）；编辑态三行 handle/删除/隐藏 spark、聚焦清晰；30 只行滚动/自动滚动测试通过。旧 v2 三卡/260 残留未在 dashboard 发现（`static-contract` 断言亦查）。

## 2. P0

**无。** 本次范围内未发现永久数据丢失、越权/远程代码执行、核心流程不可用级别问题。

## 3. P1

### P1-1 · 客户端 PUT 6s 超时 < 服务端最坏 ~10s → 假失败回滚后数据「复活」，提示与持久化相反
- **位置**：`dashboard.html:563`（`PUT_TIMEOUT_MS = 6000`）、`dashboard.html:1654-1690`（`flushWatchlist`：任意 !ok → `handlePutFailure(sent)`）、`dashboard.html:1717-1763`（回滚到 `committedItems` + 弹「添加失败，请重试」/「保存失败，已恢复原顺序」）；`index.js:28,170`（`HTTP_TIMEOUT_MS = 8000` 用于 quotes）、`index.js:416`（**先 `saveWatchlist` 落盘**）、`index.js:430-447`（`await refreshData` + 新代码等待首图 `CHART_PRIME_WAIT_MS = 2000` 才响应）。
- **问题**：服务端一次合法 PUT 的响应时间上界约 8s（quotes 超时）+ 2s（图表 prime）+ 事件循环/网络开销，可能 >10s；客户端 6s 就 abort 并按「确定失败」回滚 UI、弹错误 toast、丢弃 undo。可服务端在 await 之前已原子保存并更新了 `state.watchlist`，请求 abort 并不会撤销它。于是：① UI 宣称失败且恢复原状；② 下一次 `/data`（交易中 3s）带回服务端新列表，`reconcileWatchlist` 无 inFlight 后 `adoptServerItems`，刚被回滚的行/删除/顺序又回来；③ 若用户按提示重试，可能得到「已在自选」或重复一次相同 PUT；④ 删除/排序/撤销同样：用户以为删除回滚了，几秒后行自己消失。这不是丢服务端数据，但**保存结果的状态机是错的**，在慢行情（常见于 3s 轮询叠加、上游抖动、机器卡顿）下可稳定触发。
- **复现（已运行）**：fixture `phase=交易中`，`server.ctx.putDelayMs = 6500`，`ctx.putMode='ok'`，真实 dashboard 搜索 gzmt → Enter。输出：
  ```
  timeline: [{t:385, rows:4, toast:'已添加 贵州茅台 · 自选 4/30'},
             {t:5385, rows:4, toast:''},
             {t:6379, rows:3, toast:'添加失败，请重试'},
             {t:9050, rows:4, toast:'添加失败，请重试'},
             {t:11412, rows:4, toast:''}]
  final: {rows:4, toast:'', active:'addBtn'}  server items: 4  puts: 1
  ```
  即 6.38s 回滚为 3 并报错，9.05s 轮询把 4 行加回且错误 toast 仍在（到 11.4s 才消失）。`server.ctx.items` 自始至终是 4。
  服务端侧同样可证：`handlePutWatchlist` 在 `await refreshData` 前已 `saveWatchlist` 并替换 `state.watchlist`；客户端 abort 不影响这些同步步骤。
- **最小修复**（建议两处一起）：
  1. 客户端：`PUT_TIMEOUT_MS` 提升到严格大于服务端响应上界（如 **12000–15000ms**）；且把「超时/Abort/网络中断/200 无合法 JSON」与「HTTP 4xx/5xx 确定拒绝」区分：**结果未知时不要回滚、不要报失败**，改为进入 reconciling（禁用重复提交或仍沿用 `pending` 队列），立即/定时 `GET /data` 用服务端列表与 `committedItems` 对账；只有确定 4xx/5xx 才 `handlePutFailure`。
  2. 服务端（更根本，可把最坏响应从 ~10s 降到 ~0）：`saveWatchlist` + 更新 `state.watchlist` 后立刻返回 `{ok:true, snapshot}`；`refreshData`/图表 prime 改为后台异步（或给 PUT 的 refresh 单独设 ≤2–3s 响应预算，与客户端超时留足余量）。若保留同步刷新，客户端超时必须按上限设置并在测试中锁定（例如注入 8s 延迟断言不会假失败）。
- **回归测试**：fixture `putDelayMs = 6500`（或 9000），断言超时后不出现错误 toast、最终行数/顺序与 server 一致；再测 HTTP 500 仍正常回滚。

## 4. P2

### P2-1 · 服务端并发 PUT / 轮询与 PUT 交错时，较早的慢 `refreshData` 用旧 quotes 覆盖当前列表 → 新代码行情变 `null`（休市可维持至 5 分钟）
- **位置**：`index.js:524-549`（`refreshData`：`const quotesByCode = await fetchQuotes(codes)` 后无版本校验；`allowed` 用当前 `state.watchlist` 过滤，却仍用旧请求的 map **整体替换** `state.quotes` 并把 `lastFetch = now`）；`:655`（loop 仅在 `isTradingTime()` 或 `Date.now()-lastFetch >= 300000` 时刷新）；`handlePutWatchlist` 的 `await refreshData` 与 loop 的 `refreshData` 可并发。
- **问题**：请求 A 抓取 `[旧, M]` 较慢；期间请求 B 保存 `[旧, C]` 且抓取很快，写入含 C 的 quotes 并响应。A 的旧响应返回：A 的 `quotesByCode` 里没有 C，`allowed` 却是当前 `[旧, C]`，过滤后只剩旧代码，`applyQuotesSuccess` 整体替换 `state.quotes` → **C 的行情被抹成 null**，`updatedAt` 反而更新为 A 的时间。休市时服务端 loop 因 `lastFetch` 刚被 A 推新，最长 5 分钟不再刷新；客户端 30s 轮询 `/data` 只拿到 C=`--`（有 chart 则图仍画、价格/涨跌/统计缺失）。交易中 loop 每 3s 会再取修复，但仍有 3s 假空窗。单客户端下「loop 慢 quotes」与「PUT 新加 C 的快 quotes」也能触发同一根因。另：API 无 revision/ETag，多标签各自全量 PUT 是 last-write-wins，会静默吞掉另一个标签的增删（如预览页 + tab）。
- **复现（已运行，真实 index.js + 延迟 stub）**：A=`[sh000001,sh000688,sz399006,sh600519]`（含 sh600519 的行情 fetch 延迟 1400ms）；60ms 后 B=`[sh000001,sh000688,sz399006,sz000001]`（快）。输出：
  ```
  B 返回: wl=[旧, sz000001] quotes=[…, ['sz000001', 10.5]]
  A 返回: wl=[旧, sz000001] quotes=[…, ['sz000001', null]]
  FINAL /data: watchlist=[旧, sz000001] quotes=[…, ['sz000001', null]]
  ```
  B 的 10.5 被 A 覆盖成 null；最终磁盘 watchlist 是 B（文件本身未丢）。
- **最小修复**：给 `state` 增加 `watchlistVersion`（每次 PUT/成功保存自增），`refreshData` 开头记录 version，`await fetchQuotes` 后若 version 已变则**丢弃该结果**（至少不整体替换新代码的 quotes；只允许更新当前版本请求中覆盖到的 code，且不得清除其他 code 的已有行情）；`lastFetch` 只在应用成功且为最新版本时推进。更简单：在 `refreshData` 外串行化（同一时刻只允许一个 quotes 刷新，最新请求合并重跑）。多标签可在 API 加 `If-Match`/版本号返回 409 + 策略（或文档明确单写者限制）。
- **回归测试**：延迟 stub 并发两 PUT（B 新代码 quote 必须保留）、慢轮询与 PUT 并发、交易中/休市两种 phase。

### P2-2 · Host 头未校验：DNS rebinding 可读取 `/data`（自选/持仓偏好隐私）；无 Origin 的 PUT 任意 Host 也返回 200
- **位置**：`index.js:384-393`（仅当 `origin !== undefined` 才校验 Origin 白名单）、`:452-492`（`/data`、`/`、静态路由不校验 Host/Sec-Fetch-Site）。
- **复现（已运行）**：`GET /data` 带 `Host: evil.example:<port>` → **200** 返回全部 watchlist（无 `Access-Control-Allow-Origin`，但 DNS rebinding 后浏览器视角为同源，可直接读响应；页面无 CORS 保护不了 rebinding）；`PUT /api/watchlist` 带 `Host: evil.example`、无 Origin → **200 `{ok:true}` 落盘**（非浏览器客户端/脚本可写；浏览器跨站 PUT 仍受 Origin 白名单约束，实测 `Origin: null` 403、`Origin: http://localhost:<port>` 200）。`/api/search` 同样可经 rebinding 被当免费代理（固定上游，SSRF 风险低）。
- **最小修复**：在 `handleDashboardRequest` 最前统一校验 `Host` 必须是 `127.0.0.1:<dashboardPort>` 或 `localhost:<dashboardPort>`（缺失/其他→403）；可选再加 `Sec-Fetch-Site: cross-site` 拒绝。PUT 无 Origin 时也要求 Host 合法（curl/本机脚本仍带合法 Host，不受影响）。

### P2-3 · 唯一损坏备份被第二次损坏覆盖，丢失更早的可人工恢复数据
- **位置**：`lib/watchlist-store.js:19-30`（`recover`: `renameSync(file, join(dir, 'watchlist.corrupt.json'))` 固定文件名，覆盖已有备份）。
- **复现（已运行 /tmp/reviewer-store-probe.mjs）**：写入含 FIRST 的非法 JSON → load → backup 含 FIRST=true；再写入含 SECOND 的非法 JSON → load → backup 含 FIRST=**false**、SECOND=true。第一次损坏现场被永久覆盖。
- **最小修复**：备份名带时间戳/序号（`watchlist.corrupt.<ISO/epoch>.json`，或存在时追加 `-2`），首次损坏不覆盖旧备份；顺手 `fsync` 目录可在后续做，但不是本条阻塞点。

### P2-4 · 添加/删除/撤销/保存失败的提示同时写入 toast（role=status）和 liveAnnouncer（role=status），读数可能重复
- **位置**：`dashboard.html:515-516`（`#toast role=status aria-live=polite aria-atomic=true`，`#liveAnnouncer role=status aria-live=polite`）；同文案双写：`:1750-1755`（添加/保存失败）、`:2656-2657`（已添加）、`:3007-3008`（已删除）、`:3041-3042`（已撤销删除）；`announce()` 在 `:1299-1304`。
- **问题**：`removeItem` 先 `showToast('已删除 X', action=撤销)` 再 `announce('已删除 X')`；`addItem` 先 toast「已添加 X · 自选 n/30」再 announce「已添加 X，共 n 只」。两个独立 polite live region 在几十毫秒内都变文本，VoiceOver/NVDA 可能读两遍（且第二遍与第一遍措辞不同）。`#toast` 内还嵌了可交互的撤销按钮，放在 live region 里语义混杂。
- **最小修复**：toast 只做视觉（去掉 `role=status/aria-live/aria-atomic`），所有需要播报的文案只走 `announce()`（把「撤销」按钮放在 live region 外或用 `aria-label` 说明）；或保留 toast 为唯一 live region 并删除同文案的 `announce()`。对「选择/进入编辑」等纯 announce 保持不变。
- **测试缺口**：现有测试分别断言 `toastRole=status` 与 `liveText.includes(...)`，等于把重复结构测成了预期；应改为断言只存在一个会播报同文案的 live region。

### P2-5 · 聚焦右栏 4×2 数据带在真实大数值下裁切（成交量「120.00 万手」、成交额「9876.54 亿」）
- **位置**：`dashboard.html:232-235`（`.focus-stats` 列宽 `1.1fr 1.1fr .9fr .9fr`、`column-gap:4px`、`dd` 11px `overflow:hidden` 无省略号），数值格式 `fmtVolume/fmtAmount`（约 `:675-681`/`:669-674`）；对比 `.detail-stats` 列宽足够（实测 67px）。
- **实测（/tmp/reviewer-shot-probe.mjs + 截图 /tmp/reviewer-thirty.png、/tmp/reviewer-detail-settled.png 的 focus 视图）**：
  - 30 只 fixture 聚焦「测试股票01」：成交量单元 `text='120.00 万手'`，`scrollWidth 64 > clientWidth 58`，截图里「手」被切掉，与右侧「成交额」贴连。
  - 「贵州茅台」override amount=98765432：focus 的「成交额」`9876.54 亿`，`scrollWidth 61 > clientWidth 58`（详情 stats 同值 67px 完整）。
  - 这些量级在 A 股常见（银行/ETF 日成交百万手、成交额近万亿）。
- **最小修复**：给成交量/成交额列更多宽度（如 `grid-template-columns: 1fr 1fr 1.15fr 1.15fr` 或为 `[data-stat=volume]/[data-stat=amount]` 设 `minmax(max-content, 1fr)` 并允许其他列收缩），或紧凑格式（去掉「万手/亿」前空格、减少一位小数，如 `120.0万手`、`9877亿`），并相应调 `dt/dd` gap；需保留 42px 主价与 22px 行高。补一个长数值特例的几何/无裁切断言（`scrollWidth <= clientWidth`）。

### P2-6 · 搜索/自选名称无 24 码点上限校验：上游超长名称可被展示并可选中添加，但服务端 400 → 永远「添加失败，请重试」
- **位置**：`lib/watchlist.js:12,48-53`（`MAX_NAME_LENGTH = 24`，`Array.from(name).length > 24` 拒绝）；`lib/search.js:23-31`（`parseSmartbox` 仅 trim，不截断/不限制长度）；`dashboard.html:2449-2454`（runSearch 仅 `!name`）与 `:1312-1321`（normalizeItem 同样不限长）；服务端 `index.js:412-413` 回 400 文本，客户端 `flushWatchlist` 只按 !ok 统一「添加失败，请重试」，不显示校验原因。
- **复现**：node 探针 `parseSmartbox` 解析 25 字名称 → 返回 1 条；`validateWatchlist([...])` → `{ok:false,error:'第 1 项名称过长（最多 24 个字符）'}`。即上游若给出 >24 码点名称（长 ETF/联接基金等），UI 把它列为「＋ 添加」，点击后 PUT 400，乐观行回滚 + 通用错误，重试永远失败。
- **最小修复**：`parseSmartbox`（或客户端 runSearch 过滤）对名称按码点截断/超长丢弃，保证搜索给出的条目一定能通过 `validateWatchlist`；同时在 `addItem`/`normalizeItem` 复用同一约束（长度、类型、code）；若保留长名则放宽服务端上限并同步所有测试与文件迁移校验。失败 toast 可附带服务端校验文案（安全地按文本显示，不直接呈现未知 HTML）。

### P2-7 · 详情标题宽度实现 100px，设计规范为 110px；6 字 ETF 名被省略（4 字股票名已完整）
- **位置**：`dashboard.html:248-249`（`.detail-title { max-width: 100px }`、`#detailName { max-width: 100px }`）vs `docs/DESIGN-v3.md:110`（`h2#detailName …（max-width 110px 省略）`）。
- **实测（/tmp/reviewer-ui-probe.mjs）**：4 字「贵州茅台」+1688.88/+88.88/+5.56%：`#detailName` w=72.97、scrollW=73、clientW=73，完整无省略（**任务要求的 4 字完整已满足**）。6 字「沪深300ETF」+4.12：scrollW=103 > clientW=100，视觉省略。
- **最小修复**：按设计改为 `max-width: 110px`（103px 即可完整容纳该 6 字名，且实测头部仍有 496-467.6=28.4px 余量，不会挤占分段/关闭）；或在 DESIGN 明确只保留 4 字完整、6 字省略并说明 deviation。

### P2-8 · 触控目标普遍小于 44×44（桌面鼠标可接受，触控/弱操作不便）
- **位置/实测尺寸**：`.drag-handle` 24×36（`dashboard.html:158`）、`.row-remove` 28×28（`:160`）、`.seg-btn` 42×26（`:191`）、`#openDetail` 28×28（`:193`）、`.ghost-btn` 32×32（`:246`，详情关闭/上一个/下一个）、`#searchClose` 28×28（`:305-307`）、`#searchClear` 28×28（`:315`）、`#toastAction` 24 高。整行 `.row-pick` 46 高、添加/编辑按钮 28 高。
- **说明**：这是 macOS 刘海/桌面 WebView，主交互有键盘等价（Space/Enter/Delete/↑↓/Esc）与整行 46px 命中区，故不升 P1；但任务清单明确要审触控目标。
- **最小修复**：不改变行高/视觉的前提下扩大命中区（handle 可用伪元素/负 margin 扩到 ≥36–44 宽；remove 行内可点击区 36–44；搜索关闭/清空 36×36；ghost 按钮 36 或保持视觉 32 + hit 40+），或明确设计验收只要求鼠标 + 键盘可达并记录。

## 5. P3（低优先/文档）
- **P3-1 `aria-expanded` 恒为 true**：`dashboard.html:498` 搜索输入写死 `aria-expanded="true"`，open/close 只在按钮 `#addBtn` 切换（搜索 overlay hidden 时不入树）；在 idle/empty/error（没有可选项/加载中）时仍宣称展开。建议随 `searchState==='results'` 切 true/false。
- **P3-2 在途第二个 add 失败文案不准确**：`handlePutSuccess` 在首个 PUT 成功时清空 `addContext = null`（`:1698`）；若用户在首个 PUT 在途时又加了 B（`pending` 队列），B 的 PUT 失败时 `handlePutFailure` 因 `addContext==null` 走非 pureAdd 分支：回滚正确（去掉 B、保留首个 PUT 的 A），但 toast 是「保存失败，已恢复原顺序」而焦点回到选中行而非 addBtn。建议按「最后一次本地变更是 add」或队列事务记录判断 pureAdd。
- **P3-3 文档漂移**：`docs/RESEARCH-v3.md` 仍是评审前的研究稿（建议 shape 440/page 380、line 10/41-52、验收清单 544-545/653 未更新），`docs/DESIGN.md` 仍是 260 版；`docs/DESIGN-v3.md`、`README.md`（12:49 已更新 420/360）一致。发布说明/测试引用应以 DESIGN-v3 为准或把 RESEARCH 标注为历史。

## 6. 宿主高度改动评审（`host/Atoll`）

**改动范围**：`git diff 75b8312..HEAD --stat` → 仅 `DynamicIsland/sizing/NotchTabSize.swift`（+36/-2）与 `DynamicIslandTests/NotchSizingTests.swift`（+15）。当前未提交 diff 仅把 `extensionTabMaxPreferredHeight` 480→**420** 并同步两处测试断言/注释。HEAD `9fa1a8b` 的 480 版本相对 75b8312 把旧上限 `base + statsAdditionalRowHeight`（标准刘海 200+132=332）替换为扩展专用 `extensionTabClampedPreferredHeight(preferred, baseHeight, screenHeight, topInset)`：
- `NotchTabSize.swift:76-79`：`notchTabContentSize` 的 `case .extensionExperience` 独占调用 `extensionTabPreferredHeight(baseSize:)`；`.timer/.notes/.clipboard/.home/.shelf/.stats/.colorPicker/.llmUsage` 分支未改，`statsAdditionalRowHeight`（matters.swift:226，=132）未被修改或复用；`extensionMinimalisticPreferredHeight` 仍用原 `base+statsAdditionalRowHeight`，未受影响。**结论：扩展专用上限，不影响 stats/notes/minimalistic。**
- `NotchTabSize.swift:198-215`：读取 descriptor `preferredHeight`；`screenHeight = NSScreen.screens.map(\.frame.height).min() ?? main ?? 800`；`topInset = max(notchTopScreenBleedAmount(4), dynamicIslandTopOffset(默认 6，用户可调))`；调用 clamp。
- `NotchTabSize.swift:225-240`：`extensionTabMaxPreferredHeight = 420`（uncommitted）；`screenHeightLimit = screenHeight - notchShadowPaddingStandard(18) - topInset`；`maxHeight = max(minHeight=baseHeight, min(420, screenHeightLimit))`；`return min(max(preferred, baseHeight), maxHeight)`。**最短屏 clamp 存在**且永远不会低于 baseHeight（极短屏保留 base）；即 420 请求在屏高 ≥444（物理刘海屏公式）时得 420，屏更矮时被夹小。
- **Kit 校验实测（读 DerivedData checkout 源码）**：`AtollNotchExperienceDescriptor.swift:186-190`：`if preferredHeight < 160 || preferredHeight > 420 { return false }`；`AtollWidgetWebContentDescriptor` init 把 `webContent.preferredHeight` clamp 到 `[40,420]`。所以扩展发 440 会被 kit 拒绝，`index.js:287 preferredHeight: 420` + `:295 webContent.preferredHeight: 360` 与宿主 uncommitted 上限 **420** 对齐；`index.js:281-295` 注释 442（物理刘海）/444（岛）与源码常量一致。
- **测试**：`NotchSizingTests.swift:85-99` 断言 320→320、420→420、600→420、100→200（base 钳制）、屏高 400/topInset 6→376、屏高 180→base；纯函数断言与实现一致。**注意：本轮未执行 xcodebuild/Swift 测试**（环境耗时/职责边界），请 owner/CI 跑一次 `NotchSizingTests`；另外 420 是当前工作区未提交修改，发布/合入宿主前必须提交，否则 HEAD 仍是 480 与注释/kit 限制不一致（虽然 kit 拒绝 >420 请求，480 上限实际不会被合法扩展触达，但代码/测试应与 420 一致）。

## 7. 测试质量与缺失关键用例

### 7.1 判断
- **真实执行、无跳过**：`node --test test/*.test.mjs`，Chrome runtime 用 `findChrome`（本机存在），0 skip/todo/cancelled；`server-api.test.mjs` 用真实 `index.js` 拷贝 + 真实 lib + fetch/WebSocket stub + 临时 `ATOLL_ASTOCK_HOME`，不触真实文件/网络；`runtime-*` 真实 dashboard + fixture server。
- **不弱化**：旧断言仍保留（v3 几何、ARIA、token、无 v2 残留、无外部资源、无 innerHTML 等）；新增 runtime-reorder 覆盖拖拽取消/键盘/自动滚动/撤销 hover/失败回滚/拖拽遇轮询；runtime-live 覆盖离线保留/恢复/reduced-motion/旧快照保护。12:45 的三条失败是改动中版本的真实失败，12:50 UI 修复后 119/119，非删测试通过。
- **测试盲区**：几条我复现的 P1/P2 无测试锁定；特别是超时语义、服务端并发、Host、备份、长名称/长数值、live region 去重。

### 7.2 建议补的关键回归用例（按优先级）
1. **PUT 超时语义**（P1）：真实或 fixture server `putDelayMs=6500/9000` + putMode ok：断言不显示失败 toast、不回滚，最终 UI=server；另保留 HTTP 500 回滚断言。
2. **服务端并发写**（P2-1）：延迟 stub 两个并发 PUT（A 慢 B 快且 B 增加新代码）→ 断言最终 `/data` 中 B 新代码 quote 仍为真实值非 null；慢 `refreshData` 与 PUT 交错；休市 phase 下 `lastFetch` 不被旧请求推进。
3. **Host/DNS rebinding**（P2-2）：`Host: evil.example` 的 GET `/data`、PUT、`/` 全 403；合法 Host 仍 200；无 Origin + 合法 Host 的 PUT 按设计处理。
4. **连续两次损坏**（P2-3）：两个 corrupt 文件后两份备份都在/首份不丢。
5. **搜索结果校验闭环**（P2-6）：fixture/search stub 返回 25 码点名称 → 不出现在可添加结果或能成功添加；断言 UI 结果集合 ⊆ validateWatchlist 可接受集合。
6. **长数值布局**（P2-5）：focus 成交量 `120.00 万手`、成交额 `9876.54 亿` 时 stats dd `scrollWidth <= clientWidth`，截图/几何无裁切。
7. **live 去重**（P2-4）：删除/添加/撤销时只有一个 live region 文案变化；toast 无 live role（或 announcer 不重复）。
8. **多标签写冲突**（P2-1 附带）：若产品接受 last-write-wins 应写明；否则加版本 409 测试。
9. **宿主 Swift**：`xcodebuild test -scheme DynamicIsland -only-testing:DynamicIslandTests/NotchSizingTests`（类名以工程为准）跑通，含 420 与短屏 clamp 两测试；确认 420 修订已提交。

## 8. 附：探针命令与证据位置
- 独立探针脚本：`/tmp/reviewer-ui-probe.mjs`、`/tmp/reviewer-shot-probe.mjs`、`/tmp/reviewer-detail-probe.mjs`、`/tmp/reviewer-server-probe.mjs`（+ `/tmp/reviewer-wrap-stub.mjs`）、`/tmp/reviewer-store-probe.mjs`；均为 /tmp 临时文件，可删。
- 截图：`/tmp/reviewer-main.png`、`/tmp/reviewer-thirty.png`、`/tmp/reviewer-edit.png`、`/tmp/reviewer-search.png`、`/tmp/reviewer-detail-settled.png`（主界面/30 只/编辑/搜索/详情 638×360@2x）。
- 测试日志：`/tmp/reviewer-v3-test2.log`（119 pass）。
- 首次评审（12:45–13:00）判定：**No-Go until P1-1 fixed**（历史快照）。复审后最终判定见 §9：**YES**。

## 9. 复审记录（2026-12-23 13:20，task-17）

### 9.1 复审快照与测试
- **复审快照**：`dashboard.html` mtime `13:18:21` sha256 `db0d3fe0d2dc27dfdc57fbff…`；`index.js` mtime `13:04:44` sha256 `9af5a27b5e0792dc870006f5…`；`lib/watchlist-store.js` `13:01:49` sha256 `aa1f2c19ae994abeca61e7d5…`；`lib/search.js` `13:05:31` sha256 `a5ba9559597363c69ed0abe8…`；`lib/watchlist.js` 未变（12:07:42）。测试文件最新 mtime：`server-api` 13:14:15、`runtime-watchlist` 13:16:21、`static-contract` 13:14:46、`runtime-detail` 13:15:07、`runtime-reorder` 13:12:23、`runtime-states` 13:12:47、`server-contract` 13:10:06。
- **最终 `npm test`（13:20:43，稳定快照）**：**`tests 131 / pass 131 / fail 0 / cancelled 0 / skipped 0 / todo 0`，35.81s**（`/tmp/reviewer-v3-test6.log`）。此前 13:08 一次 `123 tests / 121 pass / 2 fail`（`server-contract` 仍断言旧 PUT `{ok,snapshot}` 字面结构与旧 `try { await refreshData }`，QA 13:10:06 更新静态契约后恢复；13:12:52 为 126/126，13:18 QA 补到 131）。
- **宿主**：`host/Atoll` 工作区已 clean，HEAD `513b9b6 fix(extensions): align notch tab ceiling with 420pt kit limit`（`NotchTabSize.swift:225` = 420），在 `9fa1a8b` 之上仅收敛上限与测试；`NotchSizingTests` 仍只做了源码评审，**未运行 xcodebuild**（非本轮 test/ 范围）。

### 9.2 P1-1 复验（已修复 ✅）
- **代码**：`index.js:416-441` 保存后先 `watchlistGeneration += 1`、更新 `state.watchlist`/prune，立即 `sendJson(200, {ok:true, snapshot})`，再后台 `refreshData().catch(markOffline)`；`dashboard.html:563 PUT_TIMEOUT_MS=12000`，`:1693-1734` 区分 `timedOut` → `handlePutUncertain(sent)`（`:1736-1750`：不立即回滚、不弹错、`dirty=true`、200ms 后 `pollData`），`reconcileWatchlist`（`:1637-1677`）在 `uncertainPut` 时最多 2 次短重询（700ms/1400ms）后仍不一致才 `handlePutFailure`；HTTP 4xx/5xx 与非超时网络错误仍立即回滚。
- **独立探针 A（fixture 超时，`reviewer-ui-probe2.mjs`，putDelayMs=12500 > 12s 超时）**：
  - 成功落盘场景：`t=0.38s` 4 行 + 已添加 toast；**无回滚、全程无失败 toast**；服务端 items=4、puts=1 → 超时后经 `/data` 对账保留乐观行（修复前会在 6s 回滚并报错）。
  - 失败场景（putMode=error，同样 12.5s 后 500）：超时瞬间不回滚；约 `t=14.75s` 两次重询仍不一致后回滚为 3 行并弹「添加失败，请重试」。
- **独立探针 B（真实 `index.js` + 延迟上游，`reviewer-server-probe2.mjs`）**：A/B 两个 PUT 响应时间 **8ms / 6ms**（修复前要等行情 8s + 图 2s）；慢行情 1.5s 不再拖住保存响应。
- **独立探针 C（真实 `index.js` + 真实 `dashboard.html` 端到端，`reviewer-live-e2e.mjs`）**：交易中加贵州茅台，`t=38ms` 行出现 price=`--`/「图表加载中…」；`t=447ms` 报价 1234.56、图表就绪、空态消失。快照 `PUT` 立即确认 + 客户端短轮询生效。
- 结论：原 P1 场景（UI 报失败但服务端已保存并复活）**不再复现**；结果未知时既不误报失败也不丢本地乐观态。

### 9.3 P2 复验
| 原编号 | 状态 | 复验证据 |
|---|---|---|
| P2-1 并发 quotes | **已修 ✅** | `index.js:159-160,523-548`：`watchlistGeneration`（每个保存成功的 PUT 自增）+ `refreshAttempt`；`await fetchQuotes` 后 generation/attempt 任一变化直接丢弃，不改 quotes/updatedAt/lastFetch、不调度旧图；成功与抛错路径都先校验。`reviewer-server-probe.mjs`：A=[旧,茅台] 慢 1.4s、60ms 后 B=[旧,平安] 快 → 最终 `/data` watchlist=B、**sz000001 price=10.5**、old quotes 正确；`reviewer-server-probe2.mjs` 变体：A 慢 1.2s 后 502、B 成功 → 最终 `online=true, lastError=null, sz000001=10.5, updatedAt=B 的时间`；旧请求错误不再 `markOffline`。残留：多标签全量写仍 last-write-wins（无 ETag/revision，产品未定，非本轮缺陷）。 |
| P2-2 Host 校验 | **已修 ✅** | `index.js:443-451` 路由最前校验小写 `host ∈ {127.0.0.1:<port>, localhost:<port>}`。独立探针：`Host: evil.example` 对 `GET /`、`/index.html`、`/data`、`/api/watchlist`、`/api/search?q=abc`、`/viewport`、`/favicon.ico`、`PUT /api/watchlist` **全部 403 `{error:'请求来源不被允许'}`**；`/data` 响应无行情/自选、PUT 未写盘（home 无文件）、search 上游调用 0 次；`Host: localhost:<port>` 与 `127.0.0.1:<port>` 正常 200；`Origin: null` 仍 403、合法 Origin 200。 |
| P2-3 备份覆盖 | **已修 ✅** | `lib/watchlist-store.js:19-42` `nextCorruptBackupPath`：base 存在则 `corrupt-2.json`、`-3`…。独立 `reviewer-store-probe.mjs`：两次损坏后 `corrupt.json` 仍含 FIRST、`corrupt-2.json` 含 SECOND（修复前 FIRST 被覆盖）；symlink 保存仍原子替换、不写外部目标。QA 另补连续 4 次损坏用例。 |
| P2-4 live 双播报 | **部分处理 → 降为 P3 残留** | `dashboard.html:515-516` toast 仍 `role=status aria-live=polite`，`liveAnnouncer` 仍 `role=status`；`announce` 文案已改为不同句（添加 `:2722-2723`「· 自选 n/30」vs「共 n 只」；删除 `:3073-3074`「已删除 X」vs「已删除 X，可撤销」；撤销 `:3107-3108`；失败 `:1816-1817`/`:1820-1821`），不再逐字重复，但同一次操作仍会触发两个 polite live region（SR 仍可能听到两句）；不是阻断项，测试只断言两句不同（QA 用例）。建议后续让 toast 仅视觉或 announcer 独立。 |
| P2-5 focusStats 裁切 | **已修 ✅** | `dashboard.html:232-235` 改为 `repeat(4,auto)` + `justify-content:space-between` + `gap:2px`、dd `letter-spacing:-.02em; flex:none; overflow:visible`。独立 `reviewer-shot-probe.mjs`：30 只「成交量 120.00 万手」完整显示（修复前「手」被切）；`reviewer-stats-probe.mjs` 极值：`10000.00 亿手`/`100000.00 亿`/`100.00%` 时 `#focusStats` 仍 344×344 不溢出、8 个 `.stat` 均在 x=270..614 内且互不重叠、dd scrollWidth=clientWidth；`reviewer-detail-probe.mjs` 详情 stats 正常。 |
| P2-6 名称 24 码点 | **已修 ✅（服务端+客户端双保险）** | `lib/search.js:23-26` 已改为 `Array.from(fields[2].trim()).slice(0,24).join('')`（码点截断；按码点计与 `validateWatchlist` 一致）；`dashboard.html:1320` `normalizeItem` 与 `:2518` 搜索结果解析均过滤 `name.length > 24`（UTF-16 单位，对中文等价、对超 24 单元的 emoji 更严格但不影响 A 股名）。25 码点探针现在返回 24 码点且 `validateWatchlist` 通过；QA 补截断与可添加运行时用例。 |
| P2-7 详情标题 100→110 | **已修 ✅** | `dashboard.html:248-249` 改 `max-width:110px`。`reviewer-ui-probe.mjs`：6 字「沪深300ETF」`scrollWidth=clientWidth=w=103`（修复前 103>100 省略）；4 字「贵州茅台」+1688.88/+88.88/+5.56% 仍 73px 完整，head 无溢出、close right=622、分段/报价未挤占。 |
| P2-8 触控目标 | **按 DESIGN 保留（非阻断）** | 手柄 24×36、remove 28×28、seg 42×26、searchClose/Clear 28×28、ghost 32×32 未改（ui-engineer 确认按 DESIGN 规格）；桌面 notch 场景 + 键盘等价可接受，保留为发布后体验债。 |
| P2-9（复审新发现 → 已修 ✅） | **已修 ✅** | 修复 (a) 后真实 `index.js` PUT 立即返回的快照中，新加代码 quote=null、chart 缺键；修复前客户端 PUT 成功后不主动 poll，真实端到端实测交易中 `t=38ms` `--`/「图表加载中…」，直到下一轮 3s 轮询 `t=2503ms` 才填 1234.56；休市/午休 30s 轮询 → 新加行最长约 30s 才补报价/图。复验：`dashboard.html:1779-1786` `handlePutSuccess` 后 `[350,950,1800].forEach(setTimeout(()=>{ if(!document.hidden) pollData(); }, delay))`（普通 `/data` 轮询，受 `pollInFlight`/`pollData` epoch/dataSeq/单飞与 `uncertainPut` 保护）。加 nudge 后重跑 `reviewer-live-e2e.mjs`：`t=38ms` price=`--`；**`t=447ms` price=1234.56、图表空态消失**；无重复 PUT（puts=1）。残留：nudge 只覆盖前 1.8s；若上游后台刷新 >1.8s，休市时仍回落到 30s 常规轮询（非阻断，可后续按缺失行情条件延长短轮询）。 |

### 9.4 残留（非阻断）
- **P3-1** `searchInput aria-expanded` 仍恒 true（`dashboard.html:498`），ui-engineer 称 DESIGN H.1/D.3 明文保留；可访问性语义仍不理想。
- **P3-2** 在途第二个 add 失败文案仍可能通用（`addContext` 在首个 PUT 成功时清零），回滚正确。
- **P3-3** `docs/RESEARCH-v3.md` 仍为 380/440 旧研究结论；`README.md`/`DESIGN-v3.md` 已是 420/360/442/444/110px 等最终值。
- **P3-4** live 双 region 仍各播一次（文案已不同，见上）。
- **P3-5** 触控目标按 DESIGN 保留；`aria-expanded` 与触控同属规格接受项。
- **宿主**：420 修订已提交 `513b9b6`；本轮未跑 Swift `NotchSizingTests`（仅源码审查一致），建议 CI 确认；宿主窗口高度在极短屏会被 clamp 到 <420（页面 360 固定，属既有设计边界）。

### 9.5 最终结论
**Release-ready = YES。** 原 P1-1 已由「服务端先落盘即 200 + 后台刷新 generation/refreshAttempt 防旧覆盖」与「客户端 12s 超时 + uncertainPut 对账」双侧修复并经真实服务器/真实 dashboard 独立复验；原 P2-1/2/3/5/6/7 与复审新发现的 P2-9 均已修复复验；最终 `npm test` **131/131 全绿、0 skipped**。剩余为 P3 级语义/文案/文档/规格接受项（含多标签 last-write-wins 作为已知契约、Swift 测试未在本轮执行），不构成发布阻断。

