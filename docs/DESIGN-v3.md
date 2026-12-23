# DESIGN-v3 · atoll-astock 638×360 自选行情终端设计规范

> 状态：**Ready for implementation / acceptance** · Owner：ux-designer（task-11）· 唯一交付物：本文件（不改代码）。
> 目标视口：**638 × 360 CSS px @1x**。宿主契约：`tab.preferredHeight = 420`（48 tab bar + 12 notch padding + 360 page）、`webContent.preferredHeight = 360`（宿主 kit `TabConfiguration.isValid` 限制 `preferredHeight ≤ 420`，440 被拒）。真机窗口 = 420 + 18 shadow + 4 bleed = **442pt**（物理刘海）/ **444pt**（Dynamic Island）。48/12pt 由宿主处理，页面不得再补 padding。**历史（已作废）**：初版按 638×380 / shape 440 / 窗口 462、464 设计，因宿主校验限制已整体改为 638×360，旧数值不再有效。
> 依据：`docs/RESEARCH-v3.md`、`docs/DESIGN.md`（v2 资产沿用与替换）、`lib/{watchlist,watchlist-store,search,state,market}.js`、lead/backend 已确认契约。与 RESEARCH-v3 的差异见 §J，**冲突处以本文为准**。
## 0. 范围与明确不做

- 本轮交付三件事：① 把 638×260 三卡改成 **638×360「左自选表 + 右聚焦行情」双栏主从**（视觉不再扁）；② **添加自选**（顶栏按钮 + 列表末尾添加行 + `/` → 全舞台搜索层）；③ **编辑态拖动排序**（鼠标/触控 + 键盘等价）与删除撤销。
- 自选是**服务端文件**（`~/.atoll-astock/watchlist.json`，0600/0700，`ATOLL_ASTOCK_HOME` 可覆盖）；页面只通过 `/data` 与 `/api/*` 读写，**不用 localStorage 存自选**（端口随机导致 origin 变化）。`localStorage` 只保留图表模式 `atoll-astock-mode`。
- 默认自选固定为 3 个指数：`sh000001 上证指数(ZS)`、`sh000688 科创50(ZS)`、`sz399006 创业板指(ZS)`；**不自动塞入任何示例股票**。
- **v3 明确不做**：分组/文件夹、多选/批量删除/批量导入、自定义表头、左滑删除、删除确认弹窗、触觉反馈、`bj` 市场、Level2/交易；**列头点击排序不做**（lead 口径为可选；本轮核心是手动拖拽，排序会引入 `sortMode` 与拖拽互斥的第二套状态，v3.1 若加：仅会话内 `manual → pctDesc → pctAsc → manual`，自动排序时手柄禁用或起拖先回手动，顺序写回只认手动序）。`恢复默认指数` 按钮不做，空态只给「＋ 添加自选」。
- 自选上限 **30**，类型仅 `GP-A`（显示「股票」）/`ZS`（「指数」）/`ETF`（「ETF」），代码仅 `sh|sz` + 6 位数字；这些是 `lib/watchlist.js` 的服务端真值，前端只做同规则预校验。
## A. 设计目标与第一性原理

**为什么 v2 显得扁（事实）**：638×260 = 2.45:1 的横条；260 中 84pt 是顶/底 chrome，只剩 176pt；三张 198×176 等权卡并排，同一层级重复三次，没有主次；每卡 30px 价 + 76px 图，价格绘图区只有 48px；比较对象只有「三个几乎一样的东西」，眼睛没有落点。这不是配色问题，是**信息结构问题**。

**第一性原理**：自选终端的核心循环是「扫列表 → 选一只 → 看它」。v2 把「看它」压成三个缩略图之一；v3 让三件事各占其位：
1. **自选列表**（左 236pt，连续行表）：只回答「有哪些、现在怎样、哪只是我选中的」。行表而非卡片：一条基线、固定列宽、tabular 数字右对齐、46pt 行高——这是同花顺式「专业行情感」的第一来源（官方手机自选即「名称大字 + 代码小字」左对齐、数字列右对齐、行间细线）。
2. **聚焦行**（左侧暖金 3pt 光条 + 渐变淡底 + 右栏标题回显）：连接列表与详情；暖金只做交互强调，红绿只表达涨跌，两者不串用。
3. **详情**（右 368pt 聚焦行情 → Enter 进全屏）：34px 现价是唯一主角；74px 主绘图区 + 成交量 + 时间轴 + 8 项数据构成完整的「读图—读数」闭环。

**视觉上如何不扁又不吵**：
- **一处连续墨色玻璃 + 两张不同「海拔」的面板**：左侧列表是下沉的账本（更暗、更平、细线、斑马纹），右侧聚焦是抬升的玻璃卡（更亮渐变、顶部冷光、方向色 8–10% 极淡氛围光、深投影、内高光）。不再给每行/每块加圆角描边卡片——圆角卡片过多正是「仪表盘感/扁平感」的来源。
- **纵向构图撑满右栏**：名称行 28 → 大价 44 → 图例 14 → 主图 74 → 量 12 → 轴 12 → 数据带 48，七层垂直节奏；左栏列头 + 5 行 × 46 的等距行线，两栏顶底对齐（278pt）。
- **数字的秩序感**：所有价格/涨跌/统计用 `tabular-nums lining-nums`，右列右对齐；主价 34px/800、`-0.02em` 紧字距；名称 15/700、代码 10px 大写字距 `.04em` 弱化为第三层。
- **Obsidian Tape 的高级感保留**：墨蓝近黑底 `#04070c→#0a111c`、冷色 1px 发丝线、暖金 `#ffc857` 仅用于添加/选中/焦点/编辑状态、克制的红绿（作文字时用 `#ff666b/#3bd483`，作面积/底色只给 10–15%）、玻璃用 `backdrop-filter: blur(18px) saturate(118%)` + 实色 fallback，无噪点、无霓虹发光、无渐变文字、无外链资源。

**可测量目标（验收硬指标）**：

| # | 指标 | v2 实测 | v3 目标 | 断言方式 |
|---|---|---:|---:|---|
| M1 | 聚焦主绘图区高度（不含量/轴） | 48（卡内） | **≥ 74px** | `#focusPlotSvg` 高度 = 74；详情主图 136 |
| M2 | 自选列表完整可见行数 | 3 张卡（非行表） | **≥ 5 完整行** + 第 6 行露头 22px | 46px 行 × 5 = 230 ≤ 视口 252；行高 46 |
| M3 | 现价字号 | 30px（卡）/36px（详情） | **聚焦 34px / 详情 42px / 行 13px** | computed `font-size` |
| M5 | 首屏主信息可见（无滚动） | 3 个标题 + 3 个价 | 5 行行情 + 1 只大价 + 主图 + 8 项数据 | 视觉/几何 |

## B. 整体布局与精确几何（638×360 @1x）
### B.1 骨架与页面坐标

`html, body { width:100%; height:100%; margin:0; overflow:hidden; background:transparent; }`；`.stage { position:absolute; inset:0; border-radius:22px; overflow:hidden; background:var(--stage-bg); }`。`.shell` = flex column，`padding:8px 12px`，宽 638 高 360。**无任何按高度切换的媒体查询**；唯一的固定尺寸就是 360。

```
y=8  ┌ #topbar 614×32 ─────────────────────────────────────────────────────────────┐
     │ [◈] A股 自选 3/30          [＋ 添加自选] [编辑]  ● 交易中  14:32              │
y=48 ├ #watchPane 236×278 ──────────┬ #focusPane 368×278 ─────────────────────────┤
     │ 列头 名称/代码  现价/涨跌幅  │ 贵州茅台 SH·600519 股票    [分时|K线] [⤢]   │ 28
     │ 贵州茅台  ╱╲   1688.00       │ 1688.00  ▲+12.34 [+0.74%]                   │ 44
     │   SH·600519     ▲+0.74%      │ ●价格 ●均价 ┄昨收                  分时·全天 │ 14
     │ 上证指数  ╱╲   3619.74       │ ▁▂▃▅▆▇█ 主绘图区 344×74 █▇▆▅▃▂▁             │ 74
     │   SH·000001     ▲+0.10%      │ ▮▮▮ 量 344×12 ▮▮  09:30 10:30 11:30/13:00 14:00 15:00 │ 12+12
     │ 科创50    ╱╲   1343.90       │ 今开 最高 最低 昨收 / 成交量 成交额 振幅 时间  │ 48
     │ 创业板指  ╲╱   2338.39       │  （8 项数据带：两行开放表格，无圆角盒）       │
     │ ＋ 添加自选          3/30    │                                              │
y=326└──────────────────────────────┴──────────────────────────────────────────────┘
y=332  腾讯财经 · 实时分时 · 更新于 14:32:05     ↑↓ 选股 · 1/2 切图 · Enter 详情 · / 添加 · 仅供参考
```
（示意图只表达层级与顺序，精确数值以下表为准；左栏 `⠿?` 表示编辑态才出现的手柄与删除按钮。）

| 区域 | 选择器 | x | y | 宽 | 高 | 说明 |
|---|---|---:|---:|---:|---:|---|
| 舞台 | `.stage` | 0 | 0 | 638 | 360 | radius 22，overflow hidden |
| 顶栏 | `#topbar` | 12 | 8 | 614 | 32 | flex，space-between，align center |
| 工作区 | `#workspace` | 12 | 48 | 614 | 278 | 顶栏下间距 8；flex row，gap 10 |
| 自选面板 | `#watchPane` | 12 | 48 | 236 | 278 | radius 14；**无 CSS border**，1px 环用 inset box-shadow，内容盒 = 236×278 |
| 聚焦面板 | `#focusPane` | 258 | 48 | 368 | 278 | radius 14，同上；12+236+10=258；258+368+12=638 |
| 底栏 | `#footer` | 12 | 332 | 614 | 20 | 工作区下间距 6；332+20+8=360 |
| 纵向验算 | — | — | — | — | — | 8+32+8+278+6+20+8 = **360** |

### B.2 左栏：自选表（#watchPane，236×278）

| 块 | 选择器 | 相对面板 x,y | 宽×高 | 规格 |
|---|---|---|---|---|
| 列头 | `.list-head` | 0,0 | 236×26 | `aria-hidden=true`；flex `justify-content:space-between; align-items:center; padding:0 8`；左 `名称 / 代码`、右 `现价 / 涨跌幅`（10px/14、500、`--text-3`、右对齐、均 `white-space:nowrap`；右标签可占用中间 44px 列空间，不与行内列强绑定）；底边 1px `--stroke-hairline` |
| 行视口 | `#watchlist` | 0,26 | 236×252 | `overflow-y:auto; overscroll-behavior:contain`；**隐藏滚动条**（`scrollbar-width:none; ::-webkit-scrollbar{display:none}`）→ 行宽恒 236、无布局跳动；滚动靠滚轮/触控板/键盘/自动滚动；252 = 5×46 + 22（第 6 行露头 22px，明确提示可滚） |
| 行容器 | `#watchRows[role=list]` | — | 236×46n | 无 padding、无 gap；行高 46、`box-sizing:border-box`；行间 1px `--stroke-hairline`（行内 border-bottom） |
| 普通行 | `.row[data-code]` | — | 236×46 | 见下；第 n 行页面 y = 74 + 46×(n−1) |
| 添加行 | `#addRowBtn.row-add` | 行后 | 236×46 | 紧跟最后一行（不是 sticky）；虚线/发丝顶边；左「＋ 添加自选」12px/16 600 `--accent-ink` + 右 `3/30` 10px `--text-3`；padding `0 10`；编辑态隐藏 |
| 空态 | `#watchEmpty` | 0,26 | 236×252 | 见 §C.4；n=0 时代替行与添加行 |

**浏览态行结构**（`div.row[role=listitem]` 内三个兄弟：`button.drag-handle[hidden]` + `button.row-pick` + `button.row-remove[hidden]`）：
- `.row-pick[data-action=pick]`：占满 236×46，`display:grid; grid-template-columns:minmax(0,1fr) 44px 60px; column-gap:6px; align-items:center; padding:0 8px; text-align:left`；内宽 220 → 名称块 104 / spark 44 / 报价块 60。
- **名称块** `.cell-name`：`.name` 13px/17 600 `--text-1` 单行省略（13px 下 104px ≈ 7 个汉字）；`.code` 10px/13 500 `--text-3`、`letter-spacing:.04em`、格式 `SH · 600519` / `SZ · 399006`；两行间距 2 → 共 32px，垂直居中（上下各 7）。
- **迷你图** `svg.row-spark`：44×18，`viewBox="0 0 44 18"`，无轴、无量、无填充；永远画**分时价格折线**（1.25px、方向色、`vector-effect:non-scaling-stroke`、`stroke-linejoin:round`），x 按固定全天映射 `t/240×44`；`charts[code]` 缺键或 `minute` 为空时整条隐藏（`visibility:hidden`），不画假线、不进入加载态。**行 sparkline 不随 1/2 模式切换**（K 线只在聚焦/详情画），作为每只票稳定的走势指纹。
- **报价块** `.cell-quote`：右对齐两行。`.price` 13px/17 600 方向色（缺失 `--` 用 `--text-3`、类 `.is-empty`）；`.pct` 11px/14 600 方向色，内容 `▲`/`▼`/`—` + 2px + 带符号百分比（`+0.74%`/`-1.19%`/`0.00%`），涨跌用 `.is-up/.is-down/.is-flat` 驱动 token；`aria-label` 在 `.row-pick` 上写完整语义（见 §H）。
- **行状态**：斑马纹 `.row:nth-child(even)` 底色 `--row-zebra`（2% 白）；hover（`@media (hover:hover)`）`--row-hover`；选中行 `.row.is-active`：`--row-active` 暖金渐变（左 17% → 42% 处 6% → 86% 处 0）+ `::before` 绝对左 0、上下各 8px、宽 3px、radius 2 的暖金竖条 + `.name` 升为 600 `--text-1`、`.code` 提亮为 `--text-2`；**选中不使用红/绿**。价格轮询只更新文本与 class，不重建行（§F.3）。

**编辑态行**（`body.is-editing`）：`.row` 改为 `display:flex; align-items:center; gap:4px; padding:0 6px`；子项 = `.drag-handle`(24×36) + `.row-pick`(flex:1，内 grid 改为 `minmax(0,1fr) 60px`、gap 4、padding `0 4`，`.row-spark{display:none}`) + `.row-remove`(28×28)。宽度验算：224 − 24 − 4 − 4 − 28 = 164；164 − 8 = 156 → 名称块 92 / 报价块 60。价格与涨跌仍显示（不隐藏数字）。手柄/删除 `hidden` 属性在编辑态移除。详见 §E。
### B.3 右栏：聚焦行情（#focusPane，368×278）

内容盒：`x=270..614`（宽 344）、`y=60..313`；`padding:12px 12px 13px`。内部用纵向 flex（或绝对行的 grid）：`28 / 2 / 44 / 4 / 14 / 3 / 74 / 2 / 12 / 2 / 12 / 8 / 48` + 上下 padding 12/13 = **278**。

| 块 | 选择器 | x | y | 宽×高 | 规格 |
|---|---|---:|---:|---|---|
| 身份行 | `.focus-head` | 270 | 60 | 344×28 | 左 `.focus-id`：`#focusedName` 15px/20 700 `--text-1`（单行省略）+ 6 + `#focusedCode` 10px/14 `--text-3`（`SH · 600519`）+ 6 + `#focusedType` 类型徽标（h 16、padding 0 5、radius 4、10px/14 600、`--stroke-1`、`rgba(255,255,255,.05)`；「股票/指数/ETF」）；右 `.focus-tools`：模式分段 `.seg[role=group][aria-label=图表类型]`（外框 28 高、padding 0 2、radius 9、1px `--stroke-1`；内 `button.seg-btn[data-mode]` 各 42×26、radius 6、12px/16 600；激活 `--accent-bg/--accent-border/--accent-ink` + `aria-pressed=true`）+ gap 6 + `#openDetail` 28×28 图标按钮（对角展开箭头，`aria-label="打开全屏详情：{name}"`、`aria-haspopup=dialog`） |
| 报价块 | `.focus-quote` | 270 | 90 | 344×44 | 左 `#focusedPrice.price-hero` 34px/40 800、`letter-spacing:-.02em`、方向色、tabular、不换行（缺失 `--`）；其后 gap 8：`#focusedChange` 13px/18 700（`▲ +12.34`/`▼ -28.08`/`— 0.00`）+ gap 6 + `#focusedPct` chip（h 20、padding 0 6、radius 5、12px/18 700、14% 方向底、30% 方向边；`+0.74%`）；基线对齐，整体 `align-items:baseline`。不放大涨跌额成第二主角。 |
| 图例 | `.focus-legend` | 270 | 138 | 344×14 | 11px/14 `--text-2`，项间 10。分时：白点 `价格`、黄点（`--avg`）`均价`、虚线 `昨收`；K 线：`15分K`、红块 `红涨`、绿块 `绿跌`、虚线 `昨收`。右端 `#focusLegendMode` 10px `--text-3`：`分时 · 全天` / `15分K · 16槽`。 |
| 主绘图区 | `#focusPlot`（内含 `svg#focusPlotSvg`） | 270 | 155 | 344×74 | 分时白价线（`--price-line` 1.5px）+ 黄均线（`--avg` 1.1px）+ 昨收虚线（`--baseline`，50% 高度）+ 面积渐变 `--area`；K 线 16 槽。**不做右侧价格轴**（344px 宽给满绘图区；精确价位由 8 项数据与全屏详情 44px 轴承担）。`role=img` 在 `#focusChart` 上。 |
| 成交量 | `svg#focusVolSvg` | 270 | 231 | 344×12 | 分时：单分钟量差柱（同向最多 60 根）、K 线：16 根同向量柱；opacity .72；零量不画；最小柱宽 1px |
| 时间轴 | `#focusTimeAxis` | 270 | 245 | 344×12 | 5 刻度 10px/12 `--text-3`：`09:30`（左对齐 0%）、`10:30`（25% 居中）、`11:30/13:00`（50% 居中，午休处有竖向虚线）、`14:00`（75% 居中）、`15:00`（右对齐 100%）；tabular；固定全天，不提供「自适应」 |
| 数据带 | `dl#focusStats.focus-stats` | 270 | 265 | 344×48 | 2 行 × 22 + row-gap 4；grid `grid-template-columns:1.1fr 1.1fr .9fr .9fr; column-gap:4px` → 91.3 / 91.3 / 74.7 / 74.7（宽列给「成交量/成交额」，窄列放「最低/昨收/振幅/时间」）。顺序（行优先，**与详情统一**）：`今开 最高 最低 昨收 / 成交量 成交额 振幅 时间`。每格 `border-top:1px solid var(--stroke-hairline)`，flex 垂直居中、gap 3、`min-width:0`、`white-space:nowrap`：`dt` 10px/14 `--text-3` 左、`dd` 11px/14 600 `--text-1` 右 tabular（label 左、value 紧随其后而非两端对齐）；实现后须用真实字体量测，若仍溢出允许把比例微调为 `1.05fr 1.05fr .95fr .95fr` 或 `letter-spacing:-.01em`，不得换行或省略数字。时间显示 `HH:mm`（`quoteTime` 截取），缺失 `--`。 |
| 空/无选中 | `#focusEmpty` | 270 | 60 | 344×253 | `#focused` 整体 `hidden`；居中：图标 24 + `暂无聚焦行情` 13/18 600 + `从左侧选择一只自选，或按 / 添加` 11/16 `--text-3` |

聚焦面板顶光按方向：`#focusPane[data-dir=up] --focus-glow: rgba(255,100,105,.10)`；`down: rgba(59,212,131,.09)`；`flat/empty: rgba(255,255,255,.075)`。方向色只做氛围，不用作边框或选中。
### B.4 全屏详情（#detail，638×360，覆盖整个舞台）

沿用 v2 的 dialog / focus trap / Esc / ←→，几何按 360 重排：`#detail { position:absolute; inset:0; z-index:20; border-radius:inherit; overflow:hidden; background:var(--overlay); }`。`.detail-shell { padding:10px 16px 8px; }` 内框 **606×342**（x 16..622）。

| 区域 | 选择器 | x | y | 宽×高 | 规格 |
|---|---|---:|---:|---|---|
| 详情顶栏 | `.detail-head` | 16 | 10 | 606×60 | `[#detailPrev 32×32] 8 [标题块: h2#detailName 18px/24 700（max-width 110px 省略）+ #detailCode 11px/15 `--text-3`] 8 [#detailNext 32×32] 8 [1×28 竖线] 8 [报价块 #detailQuoteSummary: #detailPrice 42px/42 800 方向色 tabular（-0.02em）+ 13px/16 涨跌行（#detailDelta + #detailPct chip 12/16）] flex [.seg 分时/K线（外 32，内按钮 44×30）] 8 [#detailClose 32×32]`；按钮 ghost：radius 8、`rgba(255,255,255,.05)`、hover `--stroke-2`。`.detail-quote { min-width:0; white-space:nowrap }`；验收以「贵州茅台 + 1688.00 + +12.34 [+0.74%]」在 606 内实测不挤占分段/关闭；溢出时先收 gap（8→6）与 chip padding，不缩小 42px 主价。 |
| 图例 | `#detailLegend` | 16 | 76 | 606×16 | 12px/16 `--text-2`；分时 `● 价格 ● 均价 ┄ 昨收`；K 线 `15分钟K线 · ■ 红涨 · ■ 绿跌 · ┄ 昨收`；右端 `#detailLegendMode` |
| 主绘图区 | `svg#detailPlotSvg` | 16 | 94 | **552×136** | 与 v2 同绘制规则：分时白线 1.75px + 黄均线 1.25px + 面积 + 末点 5px；K 线实体 `clamp(5px, step×.36, 12px)`（step=34.5 → 12px）+ 1px 影线；固定全天 16 槽；网格 25/75% 发丝线、50% 昨收虚线、50% 午休竖虚线；昨收居中对称值域（half 规则沿用 v2 §1.6.2） |
| 价格轴 | `#detailPriceAxis` | 578 | 94 | 44×136 | 3 刻度（上沿 / 昨收 / 下沿）10px/14 `--text-3` 右对齐 tabular，与绘图共用同一 `yForPrice()` |
| 成交量 | `svg#detailVolSvg` | 16 | 232 | 552×18 | 分时 1 分钟柱 / K 线 16 槽量柱；同向色 opacity .72；轴列同位置右对齐标签 `成交量` 10px `--text-3`（x 578..622） |
| 时间轴 | `#detailTimeAxis` | 16 | 252 | 552×14 | 5 刻度 10px/14：`09:30` `10:30` `11:30 / 13:00` `14:00` `15:00`，对齐 0/25/50/75/100%，端点为左/右对齐 |
| 八项数据 | `dl#detailStats.detail-stats` | 16 | 274 | 606×56 | 4 列 × 147（column-gap 6）× 2 行 × 25（row-gap 6）= 588+18 / 50+6。每格 `border-top:1px solid var(--stroke-hairline)`、padding `0 8`、flex 两端对齐：`dt` 10px/14 `--text-3`；`dd` 12px/16 600 `--text-1` tabular。顺序（**与聚焦一致**）：`今开 最高 最低 昨收 / 成交量 成交额 振幅 时间`（时间为 `HH:mm:ss`） |
| 底部提示 | `#detailFoot` | 16 | 336 | 606×16 | 左 `← → 切换自选 · 1/2 切图 · Esc 返回` 11px/14 `--text-3`；右 `#detailPosition`（`2 / 6`，tabular）；`aria-hidden=true` |

纵向验算：10+60+6+16+2+136+2+18+2+14+8+56+6+16+8 = **360**；横向：16+552+10+44+16 = 638。十字线/tooltip：仅详情主图+量区（552×156，y 94..250）内显示；竖线贯穿主图+量、横线仅主图、吸附规则沿用 v2 §1.6.3；tooltip 240px、`--surface-raised` 96%、8px 圆角、`--shadow-raised`，夹在 552×156 内；`pointerleave`/切股/切模式/关闭即隐藏。`?crosshair=0.5` 继续在详情 50% 处显示。

**固定全天映射（聚焦/详情/行 sparkline 共用）**：交易分钟 `t` = 09:30→0 … 11:30=13:00→120 … 15:00→240，`x=t/240×W`；午休只占 x=50% 一条虚线；交易中才允许用 `updatedAt` 补 `now` 点，其它 phase 不补。K 线 `x=(slot+.5)/16×W`，`slot∈[0,15]`；若遇旧 18 桶数据，先按 v2 §1.6.2 规则合并（0–7→0–7、8→7、9–16→8–15、17→15：open 取最早、close 取最晚、high=max、low=min、vol=sum）再画，绝不画 18 根。服务端 `buildCandles` 已产出 16 槽，前端此步仅作防御。
### B.5 顶栏、底栏与 toast

- **顶栏** `#topbar`（614×32）：左 `.brand`：24×24 内联 SVG 标记（抽象 K 线折线，暖金 + 近白，非第三方 logo，`aria-hidden`）→ 6 → `<h1>A股</h1>`（15px/20 700）→ 8 → `#countSub`（11px/16 500 `--text-2`，文案 `自选 3/30`；加载中为 `自选 --/30`）。右 `.top-actions`（gap 8，align center）从左到右：`#addBtn`（primary：h 28、padding 0 10、radius 8、`--accent-bg/--accent-border/--accent-ink`、12px/16 600，12px 加号图标 + `添加自选`；`aria-haspopup=dialog`、`aria-expanded`、`aria-keyshortcuts="/"`）→ `#editBtn`（次按钮：h 28、padding 0 10、radius 8、12px/16 600，`rgba(255,255,255,.05)` 底 + 1px `--stroke-1`；文案 `编辑` ↔ `完成`，`aria-pressed`、`aria-keyshortcuts="E"`；空列表时 `disabled`；编辑态用 accent 激活样式）→ `#market`（`role=status aria-live=polite aria-atomic=true`；胶囊 h 24、padding 0 9、radius 999、11px/16 600、`--text-1`；6px 状态点 + 6 + `#marketText`；交易中=暖金点 + `--accent-bg/--accent-border` + 2.4s 呼吸；其它 phase=中性点/中性底；加载中/离线=中性）→ `#clock`（11px/16 `--text-2` tabular，`HH:mm`，最小宽 34 右对齐，`aria-label="当前时间 HH:mm"`）。右组总宽 ≈ 280 < 614−132。
- **底栏** `#footer`（614×20）：flex align center gap 6，11px/16 `--text-3`，不换行。左：4px 中性点（`aria-hidden`）→ `腾讯财经` → `·` → `#modeHint`（`实时分时` / `15分钟K线`）→ `·` → `#updated`（`更新于 HH:mm:ss` / `等待数据` / `连接中断 · 显示 HH:mm:ss 数据` / `连接中断 · 正在重试`）。右（`margin-left:auto`）：`#keysHint`（默认 `↑↓ 选股 · 1/2 切图 · Enter 详情 · / 添加`；编辑态 `拖动 ⠿ 排序 · Space 提起/放下 · Esc 退出`）→ `·` → `仅供参考`。分隔点 `aria-hidden`。
- **toast** `#toast`：`position:absolute; left:50%; bottom:36px; transform:translateX(-50%); z-index:40; max-width:560px; height:32px; padding:0 6px 0 12px; border-radius:10px; background:rgba(16,26,41,.97); box-shadow:var(--shadow-toast), inset 0 0 0 1px var(--stroke-2); display:flex; align-items:center; gap:10px; font:600 12px/16 var(--font)`；`role=status aria-live=polite aria-atomic=true`，`hidden` 时不在树中；内含 `.toast-text` 与可选 `button#toastAction`（h 24、padding 0 8、radius 6、`--accent-ink`、12px 700）。显示 5000ms；hover/focus-within 暂停计时，离开恢复剩余时间；新 toast 覆盖旧的（单层撤销）。`bottom:36` 让它压在两面板底部之上但高于底栏，`pointer-events:none` 外壳、按钮 `auto`。
## C. 状态与交互
### C.1 主界面（浏览态）

- **首屏/轮询**：`/data` 每 3s 轮询（`cache:"no-store"`，隐藏标签页可暂停，恢复可见立即拉一次）。**聚焦标的状态** `focusedCode`：初始 = `watchlist[0]?.code`；刷新后若仍在自选则保留，否则回退到原索引/首项；列表为空 → 无聚焦（`#focusEmpty`）。
- **选中行**：鼠标单击 `.row-pick` 或双击任意处 → `selectRow(code)`：更新 `focusedCode`、`aria-current`、暖金高亮、右栏 `#focused[data-code]` 全部内容；**单击不打开详情**（主从模式）。WebKit 点击按钮默认不聚焦 → 在 click 处理器里显式 `pickBtn.focus({ preventScroll:true })`，保证随后 ↑↓ 可用。
- **键盘**（焦点在行表内或主界面无遮罩）：`↑/↓` 在自选顺序中移动焦点并同步选中（`focus = selection`），到边界停住，`scrollIntoView({block:'nearest'})`，`#liveAnnouncer` 播报 `已选择 贵州茅台，第 2 项，共 5 只，现价 1688.00，上涨 0.74%`（缺失时 `暂无行情`）；`Enter` 在 `.row-pick` 上直接 `preventDefault()` 并 `openDetail(focusedCode)`（不要依赖原生 click，否则要按两次）；`Space` 在 `.row-pick` 上仅选中（原生 click），**不**打开详情；行内 `Tab` 正常离开列表。
- **全局键**（`event.target` 不是 `input/textarea/select/[contenteditable]`，且 `!metaKey && !ctrlKey && !altKey`，且无遮罩）：`1` → 分时、`2` → K线（与聚焦面板/详情按钮等价，同步 `aria-pressed`、图例、`#modeHint`、`localStorage`）；`/` → 打开搜索；`E`（大小写均可）→ 切换编辑态（空列表 no-op）；`Enter` 仅在焦点位于 `.row-pick` 时打开详情，其它按钮走原生语义。；**点击行**只选中；**双击行**（`dblclick`）打开详情；`#openDetail` 按钮打开详情。打开详情时不改变 `focusedCode`。
- **模式**：`line`（分时，默认）| `candle`（15 分 K 线）；URL `?mode=` 优先于 `localStorage`；切换只重画聚焦图与详情图（120ms 仅新图淡入，reduced-motion 立即），**不重建行、不改行 sparkline、不改滚动/焦点**。
### C.2 全屏详情

- **打开**：`openDetail(code)`：记录 `detailReturnFocus`（当前焦点元素）与 `detailOriginCode=code`；`.shell` 设 `inert` + `aria-hidden=true`；`#detail.hidden=false`、`role=dialog aria-modal=true aria-labelledby=detailName aria-describedby=detailQuoteSummary tabindex=-1`；初始焦点放 `#detail` 本身（不直接聚焦按钮）。若搜索层打开则禁止打开详情（遮罩期间行表 inert，且 `openDetail` 首行检查 `if (searchOpen || detailOpen) return`）。
- **内容**：名称/代码/类型/现价/涨跌/图例/主图/量/轴/8 项数据全部取当前 `focusedCode` 的快照（`quotes` 按 code 取，`charts[code]` 取图；数据来自 `/data` 轮询，后台继续刷新，详情内原位更新，不重建、不闪）。
- **← / →**（或 `#detailPrev/#detailNext`）：按 **当前 `watchlist` 顺序**循环切股（含刚添加/重排后的顺序；`wrap`），同步 `focusedCode`、`aria-current`、右栏数据、`#detailPosition`（`3 / 6`）；播报 `已切换到 科创50，现价 1343.90，上涨 0.28%`；焦点保持不动（若焦点在按钮上则仍在原按钮；建议把焦点移回 `#detail` 或保留原按钮——统一为「保留当前焦点」）。切股时隐藏十字线。
- **1/2** 切图（同主界面）；**Tab/Shift+Tab** 只在 `[prev, next, segBtn×2（仅当前可见的那组）, close]` 内循环（详情内无其它可聚焦元素；tooltip/图不聚焦）；**Enter/Space** 触发按钮原生行为。
- **关闭**：`Esc` 或 `#detailClose` → `hidden=true`、移除 `.shell` 的 inert/aria-hidden、隐藏十字线、清除 `detailReturnFocus` 占位；焦点恢复到 `focusedCode` 对应的 `.row-pick`（若由 `#openDetail` 打开则恢复到 `#openDetail`），`focus({preventScroll:true})` 并 `scrollIntoView({block:'nearest'})`。背景点击不关闭（没有可点的「外部」）。`?detail=<code>`：首个 `/data` 到达后若 code 在自选中则直接打开；否则忽略。
- 详情内 `E`、`/`、`↑/↓` 不生效（仅 `1/2`、`←/→`、`Esc`、`Tab`、`Enter/Space`）。
### C.3 状态机（数据/连接）

| 状态 | 触发 | 左栏 | 右栏聚焦 | 顶栏/底栏 |
|---|---|---|---|---|
| 初始加载 | 首个 `/data` 返回前 | 4 行 46px 静态骨架（名称块 72×12 + 40×9；价 52×12；pct 44×10），不可点 | 骨架：价块 150×36、chip 56×20、图区 344×74 圆角 8 + 量 12 + 轴 12 色块、8 个数据块；`#watchlist`/`#focusEmpty` 区域 `aria-busy=true`；无 `#focused` | `#marketText=加载中`、`#clock=--:--`、`#updated=等待数据`、`#countSub=自选 --/30`、`#editBtn disabled` |
| 正常（有自选） | 200 且 `online !== false`，watchlist 非空 | 行表 + 添加行（或骨架/空态） | `#focused` 或（无有效行情时）带 `--` 的聚焦内容；图缺数据则图内显示 `暂无分时数据`/`暂无K线数据` | pill=`phase`；`#clock`=当前 Asia/Shanghai `HH:mm`；`#updated=更新于 HH:mm:ss`（`updatedAt`） |
| 离线（有旧数据） | `/data` fetch 失败/非 2xx/JSON 错，或 200 但 `online:false` | **保留全部行与顺序**；不清空、不回骨架、不丢焦点/滚动 | 保留最后价格/图/统计；若从未成功过 → `#focusEmpty` 文案 `暂时无法获取行情` | pill=`离线`（中性）；`#updated=连接中断 · 显示 HH:mm:ss 数据`（`lastSuccessAt` 或本地最后成功）；继续每 3s 重试，恢复后原位更新并播报 `已恢复连接` |
| 离线（首次即失败） | 首次 `/data` 失败 | 骨架替换为居中 `暂时无法获取行情` + `正在重试…` | `#focusEmpty` 同文案 | pill=`离线`；`#updated=连接中断 · 正在重试`；不显示报错堆栈；自动 3s 重试 |
| 空自选 | 200，`watchlist: []` | `#watchEmpty`（§C.4） | `#focusEmpty` | `#countSub=自选 0/30`；`#editBtn disabled`；pill 照常；`#modeHint` 照常 |
| 仅指数 | 默认 3 只 ZS | 正常 3 行 + 添加行 | 正常（指数无「成交量手」差异：成交额/成交量按现有 formatter 输出） | 正常 |
| 停牌/缺字段/缺图 | 某 quote 字段 `null`/NaN，或 `charts[code]` 缺失/空 | 行内缺失值 `--`（`--text-3`，不加方向类）；spark 隐藏 | 价 `--`、涨跌 `— 0.00`/`--`（不伪造平盘方向）、统计 `--`；图内居中：`charts[code]` **缺键 → `图表加载中…`**（待补图，非错误态、不重试、不播报失败）；**键在但数组为空 → `暂无分时数据`/`暂无K线数据`**；量/轴留空但时间轴仍画；仍可选中与打开详情 | 不变 |

- 价格/涨跌/饼图颜色只由 `pct` 方向决定（`pct > 0` up、`< 0` down、`=== 0` flat；非有限值 → 缺失态，类 `.is-empty`，不用 flat 颜色）。
- 轮询只在值变化时写 DOM；**不重建 `.row`、`#focused` 内部结构或详情节点**；焦点、`focusedCode`、滚动位置、详情开关、编辑态、拖拽状态在刷新后保持。
### C.4 空列表状态

`#watchEmpty[hidden=false]` 占满 `#watchlist`（236×252），flex column 居中，gap 6：内联 SVG `list-plus` 24px（`--text-3`，`aria-hidden`）→ `自选列表为空`（13px/18 600 `--text-1`）→ `添加指数、股票或 ETF，最多 30 只`（11px/16 `--text-3`，两行居中，最大宽 180）→ `#emptyAddBtn`（h 28、padding 0 12、primary 样式，`＋ 添加自选`）。`#addRowBtn` 与 `#watchRows` 此时 `hidden`。`#editBtn` 为 `disabled`，`E` 键 no-op；`↑↓/Enter` 无效；`Tab` 从顶栏直接到 `#emptyAddBtn`。首个自选添加成功后空态消失、行出现并聚焦。
## D. 添加自选（全舞台搜索层）

**形态决策：全舞台覆盖层 `#searchOverlay`（638×360，`position:absolute; inset:0; z-index:30; border-radius:inherit`）**，不是右栏命令面板。理由：① 结果行需要「名称 + 代码 + 类型 + 状态」一整行，368px 只能放 5 行 36px 且文案挤；全宽可给 606×48 的行、5 行完整 + 充分留白，接近同花顺「键盘精灵」的搜索体验；② 与 `#detail` 同为舞台级层，`role=dialog aria-modal=true` + `.shell` inert + focus trap 的模型一致，天然满足「搜索时不可打开详情」；③ 添加时会改变左栏顺序与选中，遮住列表避免半遮半掩的中间态。

**触发（三处同一 `openSearch(trigger)`）**：`#addBtn`、`#addRowBtn`、`/` 键。进入前若在编辑态：先取消任何提起/拖拽并退出编辑态（`setEditing(false)`，不落盘，无 toast）。若已打开详情则先关闭（或按钮在 inert 中不可达；`/` 在详情内不生效）。记录 `searchReturnFocus = trigger || document.activeElement`。`.shell` → `inert` + `aria-hidden=true`；`#searchOverlay.hidden=false`；`#addBtn aria-expanded=true`（关闭后复位）。
### D.1 几何（638×360；`.search-shell` padding 8px 16px 6px，内宽 606）

| 块 | 选择器 | x | y | 宽×高 | 规格 |
|---|---|---:|---:|---|---|
| 标题行 | `.search-head` | 16 | 8 | 606×28 | 左 `<h2 id="searchTitle">添加自选</h2>` 13px/18 700 `--text-1`；右 `#searchClose` 28×28 ghost 图标按钮（×，`aria-label="关闭搜索"`） |
| 输入条 | `.search-field` | 16 | 40 | 606×38 | radius 10、底 `rgba(4,8,14,.86)`、inset 1px `--stroke-2`；`:focus-within` → 边 `--accent-border` + 外晕 `0 0 0 3px rgba(255,200,87,.18)`；左 16px 放大镜（`--text-3`，`aria-hidden`）；`#searchInput` flex、15px/20 500 `--text-1`、无 border/outline、placeholder `名称 / 代码 / 拼音，如 茅台、600519、mt`（`::placeholder --text-3`）；右 `#searchClear` 28×28（× 图标，`aria-label="清空搜索"`，值为空时 `hidden`） |
| 状态行 | `#searchStatus` + `#searchKeys` | 16 | 81 | 606×14 | 左 `#searchStatus` 11px/14 `--text-3`（`role=status aria-live=polite aria-atomic=true`）；右 `#searchKeys` 10px/14 `--text-3` `↑↓ 选择 · Enter 添加 · Esc 关闭`（`aria-hidden`） |
| 结果视口 | `#searchResults[role=listbox]` | 16 | 98 | 606×240 | `overflow-y:auto`；隐藏滚动条（同左栏）；`aria-label="搜索结果"`；每行 48px → **5 行完整**（240px），最多 12 条（服务端上限）→ 其余滚动；`aria-busy` 在加载时为 true |
| 空/闲/错误 | `#searchEmpty` | 16 | 98 | 606×240 | 居中列（图标 24 + `#searchEmptyTitle` 13/18 600 + `#searchEmptyDesc` 11/16 `--text-3` + 可选 `#searchRetry` h 28 accent 描边按钮 `重试`） |
| 底提示 | `.search-foot` | 16 | 340 | 606×14 | 左 `仅支持 A 股 / 指数 / ETF · 自选上限 30 只`；右 `搜索由腾讯 smartbox 提供` 或留空；10px/14 `--text-3`，`aria-hidden` |

纵向验算：8+28+4+38+3+14+3+240+2+14+6 = **360**。
### D.2 结果行（48px）

`.search-row[role=option][data-code][id="search-opt-{code}"]`，`aria-selected` 仅当前高亮项为 true；block 级 div（不嵌套 button），点击由 `#searchResults` 委托。布局：`display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; column-gap:12px; padding:0 12px; border-bottom:1px solid var(--stroke-hairline)`。左：`.sr-name` 15px/20 600 `--text-1`（省略）；下 `.sr-sub` 10px/14 `--text-3`：`SH · 600519 · 股票`（市场前缀大写 + code + 类型中文）。右：`.sr-state` 12px/16 600 —— 可添加 `＋ 添加`（`--accent-ink`）；已在自选 `✓ 已添加`（`--text-3`）。**不显示现价**（`/api/search` 不返回行情，不为此追加请求或编造数字）。高亮 `.is-active`：`--row-active` 渐变 + `::before` 2px 暖金竖条（上下各 10px）；hover `--row-hover`；已添加行整体不用红绿。`.sr-sub` 类型映射：`GP-A→股票`、`ZS→指数`、`ETF→ETF`；市场 `sh→SH`、`sz→SZ`。所有文本经 `textContent` 写入。
### D.3 输入、防抖、竞态、IME

- `#searchInput`：`type="text"`（不用 `type=search`，避免与自绘清除按钮重复）、`role="combobox"`、`aria-autocomplete="list"`、`aria-expanded="true"`、`aria-controls="searchResults"`、`aria-activedescendant`（指向当前高亮 option id，无结果时移除）、`aria-label="搜索股票、指数或 ETF"`、`maxlength="32"`、`autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" inputmode="search"`。打开时 `focus()`（不清空已有值；若上次关闭保留了文本则全选，方便覆盖）。
- **归一化**：`q = input.value.trim()`；空串 → 回到 `idle`，取消在途请求，`seq++`；长度 1–32（`maxlength` 已限）。
- **防抖 250ms**（单一常量 `SEARCH_DEBOUNCE_MS = 250`，允许区间 180–300ms；不要散落魔数）。每次 `input` 事件（非 composing）重置计时器；计时到 → `runSearch(q)`。输入变化立刻 `seq++` 并 `abort()` 上一请求（即便尚未发出，旧计时器清除）。
- **单飞 + 序号**：`const seq = ++searchSeq; const controller = new AbortController();` 请求 `GET /api/search?q=${encodeURIComponent(q)}`（`cache:"no-store"`, `signal`）。仅当 `seq === searchSeq` 且 `q === input.value.trim()` 才应用响应；`AbortError` 静默忽略；其它失败/`!res.ok`/JSON 解析失败/客户端 **5500ms** 超时 → `error` 态。**超时不得倒挂（已落地）**：服务端 `SEARCH_TIMEOUT_MS = 3500ms`（≤4000ms），客户端 5500ms（比服务端大 2s）；查询 >32 字符或空返回 400、上游失败返回 502 `{error}`——客户端不直接读 `error` 文案做判断，统一展示固定中文。
- **Enter 在 debounce 期间**：立即 `flushSearch()`（清计时器、马上发当前 q）；在 `loading` 期间 Enter 无效（不自动添加，避免误加未看清的结果）。
- **IME**：`compositionstart` → `composing=true`，清 debounce（不查）；期间 `input` 只更新清除按钮可见性，状态行可置 `输入中…`，不发请求。`compositionend` → `composing=false` → 按当前值重新计时 250ms。`keydown` 若 `event.isComposing || composing || event.keyCode === 229` → **全部忽略**（Enter 不添加、Esc 不关闭、↑↓ 不移高亮，让输入法选词）。
- **IME 之外按键**（在 `#searchOverlay` 内）：`ArrowDown/ArrowUp` → 在结果间移动高亮（到边界停，不循环）；改变 `aria-activedescendant`、`aria-selected`、`.is-active`、并 `scrollIntoView({block:'nearest'})`；`Enter` → 激活当前高亮项（见 D.4）；`Escape` → 关闭搜索（见 D.5）；`Tab/Shift+Tab` → 在 `#searchInput → #searchClear（可见时）→ #searchRetry（错误态可见时）→ #searchClose → #searchInput` 之间循环（focus trap）；`/` 在输入框内正常输入字符。
### D.4 状态与文案

| 状态 | 触发 | 结果区 | `#searchStatus` | 交互 |
|---|---|---|---|---|
| `idle` | 打开且输入为空 / 清空后 | `#searchEmpty`：标题 `搜索 A 股、指数与 ETF`；说明 `输入名称、6 位代码或拼音首字母；例如 茅台 / 600519 / mt` | `输入名称、代码或拼音首字母` | 可输入；↑↓/Enter 无效 |
| `debouncing` / `loading` | 输入后 0–250ms / 请求在途 | 4 行 48px 骨架（名称 120×13、副行 80×9、右侧 56×12，`rgba(255,255,255,.05→.09)` 1.4s shimmer；reduced-motion 静态）；`#searchResults aria-busy=true` | `正在搜索…` | Enter 在 debounce 中 flush，loading 中无效 |
| `results` | 200 且 results 非空 | 结果列表（≤12）；首个「可添加」项自动高亮（若全部已添加则高亮第 1 项） | `找到 N 个结果` | ↑↓/Enter/点击/滚动 |
| `empty` | 200 且 `results: []` | `#searchEmpty`：标题 `未找到「{q}」`；说明 `支持 A 股、指数与 ETF；试试名称、6 位代码或拼音首字母` | `未找到「{q}」相关的 A 股、指数或 ETF` | 继续输入；无重试按钮 |
| `error` | 网络/超时/非 2xx/解析失败 | `#searchEmpty`：标题 `搜索服务暂时不可用，请稍后重试`；说明 `搜索由腾讯 smartbox 提供，可稍后重试或修改关键词`；`#searchRetry`（`重试`）可见，点击以当前 q 重发（`seq++`、清空错误） | `搜索服务暂时不可用，请稍后重试` | 改输入自动重查；不自动轮询重试 |

错误态不得残留旧结果（避免 Enter 误加过期项）：进入 `debouncing/loading/empty/error` 时清空 `#searchResults` 的 option 与 `aria-activedescendant`。
### D.5 添加、重复、上限、关闭与焦点

- **激活一项**（Enter 或点击）：① 若 `data-state=added` → 关闭搜索，选中该 code，焦点落到其 `.row-pick` 并 `scrollIntoView({block:'nearest'})`，播报 `贵州茅台 已在自选，已定位`（不发请求）；② 否则若 `items.length >= 30` → toast `自选已达 30 只上限，请先删除一只`，不关闭；③ 否则 `addItem(result)`。
- **`addItem({code,name,type})`（乐观）**：防御：已存在 → 按 ① 处理；已满 → 按 ②；否则 `items = [...committedItems, item]`（追加到末尾），`focusedCode=code`，关闭搜索（见 D.6）、渲染新行（`.is-new` 高亮 1600ms，accent 淡底，随后移除 class；reduced-motion 只做静态高亮）、新行 `.row-pick` 获得焦点、右栏切到它（行情未到前价格显示 `--`、`.is-pending`，直到 PUT 返回的 snapshot 或下一次 `/data` 填入）；toast `已添加 贵州茅台 · 自选 4/30`（`#liveAnnouncer` 同步一句 `已添加 贵州茅台，共 4 只`）；然后 `flushWatchlist()`（`PUT /api/watchlist` 带完整新 `items`）。
- **PUT 失败回滚（添加）**：若期间无更新的本地变更 → `items = committedItems`（不含新项），重渲染行表，`focusedCode` 回退到添加前的 code（列表为空则显示 `#focusEmpty`），焦点回退到 `#addBtn`，toast `添加失败，请重试`（错误态），并播报；搜索层不自动重开（用户再点添加重试）。若期间又有新变更 → 整链失败：回滚到 `committedItems` 并 toast `保存失败，已恢复原顺序`。
- **上限 30**：`#countSub` 显示 `自选 30/30`；`#addRowBtn` 仍可见但加 `aria-disabled="true"`、文字改为 `已达 30 只上限`；点击 `#addBtn` / `#addRowBtn` / 按 `/` 均不打开搜索，只 toast `自选已达 30 只上限，请先删除一只`（按钮**不用** `disabled`，保持可聚焦可解释）。删除一只后立即恢复可用。搜索层内不做「已满」行状态（进入即被拦截），`addItem` 仍保留 ③ 的防御分支。
- **结果点击后不残留**：添加触发后立即把状态置 `saving`（忽略后续 Enter/点击，最多一次 PUT）；搜索层关闭是同步的，因此不存在重复提交窗口。
- **关闭**（Esc / `#searchClose` / 添加成功 / 点击已添加项）：清 debounce、`abort()` 在途请求、`seq++`、清空输入与结果、`#searchOverlay.hidden=true`、恢复 `.shell`（移 inert/aria-hidden）、`#addBtn aria-expanded=false`；焦点：手动关闭 → `searchReturnFocus`（若仍在 DOM）；添加成功 → 新行 `.row-pick`；已添加项 → 对应行 `.row-pick`。
## E. 编辑态、拖动排序与删除
### E.1 进入/退出编辑态

- **入口**：`#editBtn` 点击，或全局 `E`（非输入、无 detail/search 遮罩、列表非空）。`setEditing(true)`：`body.classList.add('is-editing')`、`#editBtn aria-pressed=true`、文案 `完成`；每行 `hidden` 移除于 `.drag-handle`/`.row-remove`（正常态 `hidden`），`.row-add` 隐藏；`#watchRows` 设 `aria-describedby="reorderHint"`；状态播报 `已进入编辑模式，可拖动排序或删除`；若焦点不在 `#editBtn`，把它移到当前选中行的 `.drag-handle`（`roving tabindex`：只有选中行的 handle `tabindex=0`，其余 −1）；`.row-pick` 在编辑态全部 `tabindex=-1`（鼠标仍可点选）。`#keysHint` 切换为编辑提示（§B.5）。
- **退出**：再点 `#editBtn`（此时 `完成`）或 `Esc`（不在提起/拖拽中）：若在提起/拖拽 → `Esc` 先取消并留在编辑态；否则 `setEditing(false)`：收起手柄/删除、恢复 `.row-spark` 与浏览态列宽、`aria-pressed=false`、文案 `编辑`；不落盘（顺序已在 drop 时落盘）；播报 `已退出编辑模式`；若焦点在列表内 → 焦点移到 `#editBtn`（或当前行 `.row-pick`，统一取 `#editBtn`）。列表删除至空时自动退出编辑态（并禁用 `#editBtn`）。搜索/详情打开前先 `setEditing(false)`。
- **手柄视觉** `.drag-handle`：24×36 透明按钮（命中区符合 24×24 最小目标；视觉图标 6 点：2 列 × 3 行、点径 2.5px、间距 4px、颜色 `--text-3`）；`cursor:grab`，激活/悬停时点变 `--accent`、背景 `rgba(255,200,87,.08)`、radius 6；`touch-action:none`（必须常态写在元素上，不能等手势开始）；`aria-label="拖动排序：{name}，第 {i} 项，共 {n} 项"`；`aria-describedby="reorderHint"`。
- **删除按钮视觉** `.row-remove`：28×28、radius 7、底色 `--danger-bg`、1px `--danger-border`、图标「−」或「×」14px `--danger`（红色、形状为圆形减号，图标用 SVG `aria-hidden`）；hover 底色提至 22%；`aria-label="从自选删除 {name}"`；`data-action="remove"`。仅编辑态出现。
### E.2 指针拖拽（鼠标 / 触控 / 笔统一 Pointer Events，不用 HTML5 DnD）

1. **起手**：`pointerdown` 仅在 `.drag-handle`、主指针（`e.button === 0` 或 touch/pen）、非提起态。记录 `pointerId / code / fromIndex / startY / startScrollTop`；`handle.setPointerCapture(pointerId)`；`preventDefault()`；**尚未进入拖拽**。
2. **阈值 4px**：`pointermove` 累计 `|dy| > 4` 才进入拖拽；未过阈值就 `pointerup` → 不重排、无副作用（并抑制随后那次 `click`；鼠标点手柄不移动 = 无操作；键盘触发的 `click`（`detail === 0`）走 §E.4 提起/放下）。
3. **进入拖拽**：`body.classList.add('is-dragging')`；源行 `.row.is-placeholder`（原位置保留 46px 高度，内容 `opacity:.22`，虚线占位描边；不移动布局）；生成 `#dragGhost`（`div.drag-ghost`，`position:absolute`，宽 236 − 8 = 228、高 46、left 16、radius 10、内容克隆自源行文本 + 手柄 + 删除按钮外观，`aria-hidden=true`、`pointer-events:none`、z-index 30、`--surface-raised`、`--shadow-ghost`（含 1px `--accent-border`）、`transform: translate3d(0, Y, 0) rotate(.4deg)`；reduced-motion 去 rotate/scale）；`#dropIndicator`（1px+ 2px 实线暖金，left 20、宽 216、高 2、radius 1，左侧 6px 圆点 `--accent`，绝对定位在 `#watchRows` 内容坐标中、z-index 25、`aria-hidden`）。手柄光标 `grabbing`。
4. **跟手与目标**：ghost 的 `Y = clamp(pointerY − grabOffsetY, listTop, listBottom − 46)`（真实位置；自动滚动时按当前 scrollTop 重算相对）。`toIndex = clamp(Math.floor((pointerY − listRect.top + list.scrollTop − 4) / 46), 0, n − 1)`；ghost 的基准位置 = 源行内容坐标 `fromIndex×46`，`translateY = (pointerY − startY) + (scrollTop − startScrollTop)`（不乘任何系数）。指示线：`toIndex === fromIndex` 时隐藏；`toIndex > fromIndex` → `top = (toIndex + 1)×46 − 1`；`toIndex < fromIndex` → `top = toIndex×46`。**拖拽期间不改 DOM 顺序、不动行节点、不重建列表**（只改 class/transform/指示线），所以 3s 轮询只更新文本，不打断拖拽；期间 watchlist 对账延后（§F.3）。
5. **自动滚动**：仅当 `#watchlist.scrollHeight > 252` 且拖拽中。指针在视口上/下 28px 热区（`pointerY < listRect.top + 28` / `> listRect.bottom − 28`）→ 启动单个 `requestAnimationFrame` 循环；初速 3px/帧，随进入热区深度线性加速，最大 9px/帧（≈ 540px/s @60fps），钳制 `scrollTop ∈ [0, scrollHeight − 252]`；每帧滚动后按公式重算 `toIndex` 与指示线；指针离开热区/取消/放下即 `cancelAnimationFrame`。列表不溢出时（n ≤ 5 且无编辑行以外内容）不滚动。
6. **越界**：指针拖出面板左右或窗口外：ghost 仍被夹在列表垂直范围；`toIndex` 夹在 `[0, n−1]`；`pointerleave` 不取消（有 capture）；越界不做额外特效。
7. **放下（`pointerup`）**：释放 capture；若 `toIndex === fromIndex` → 仅清理；否则 `items = move(items, fromIndex, toIndex)`，移除 ghost/占位/指示线，`#watchRows` 原地移动该行 DOM（`insertBefore` 到目标位置）并更新 `aria-label` 的「第 i 项」与 data-index；`focusedCode` 不变（选中的仍是同一只票）；焦点 `handle.focus()`（若仍编辑态）；`flushWatchlist()`（乐观 PUT）。播报 `贵州茅台 已移到第 3 项，共 6 只`。**不退出编辑态**。
8. **取消**：`Esc`（拖拽中）、`pointercancel`、`lostpointercapture`、窗口 `blur`、`visibilitychange` → 清理 ghost/占位/指示线/class，恢复原顺序（DOM 未动过，无需重排），不 PUT、不 toast；焦点留在源行手柄；播报 `已取消排序`。取消后到下一次起手前忽略该 `pointerId` 的残余事件。
### E.3 删除 = 即时删除 + 5 秒撤销（唯一方案；不做确认弹窗、不做左滑）

1. 编辑态点击行内 `[data-action=remove]`：`const removed = { item, index: fromIndex }`；乐观 `items = items.filter(...)`；若删除的是 `focusedCode` → `focusedCode = items[Math.min(index, items.length − 1)]?.code ?? null`（下一行，否则上一行，否则空）；重渲染行表（其余行尽量复用节点）；播报 + 调 `showToast({ text: '已删除 贵州茅台', action: '撤销', ttl: 5000, kind: 'undo' })`；`flushWatchlist()`。
2. 焦点：删除后焦点移到原位置下一行（若删的是末行则新的末行）的 `.drag-handle`；若列表已空 → 自动退出编辑态，焦点到 `#emptyAddBtn`。
3. **撤销**（`#toastAction` 点击，或 toast 可见且非输入/无遮罩时全局 `⌘Z` / `Ctrl+Z`，`preventDefault`）：把 `removed.item` 插回 `Math.min(removed.index, items.length)`；选中它；`flushWatchlist()`；toast 换成 `已撤销删除 贵州茅台`（无 action，2.5s 自动消失）并播报。撤销只有在 toast 存活期内、且期间没有新的删除覆盖它时有效（**单层撤销**：新的删除会替换旧 toast 与其 `removed` 记录）；PUT 失败回滚后 toast 也失效。
4. **计时**：5000ms 后自动隐藏；hover/focus-within 暂停；离开恢复剩余时间；到 0 时 `removed` 清空、`#toast.hidden=true`。
5. **保存失败**：`flushWatchlist()` 失败 → 回滚到 `committedItems`、重渲染行表、恢复 `focusedCode`（若仍在列表）与焦点（原位置的 `.row-remove` 或 `.row-pick`）、失效 undo、toast `保存失败，已恢复原顺序`（kind: error，5s）、播报。
### E.4 键盘排序（与指针等价，编辑态）

- 焦点在 `.drag-handle`（或编辑态下 `#watchRows` 内的行元素）时：**Space / Enter** = 提起 → 已提起时 = 放下；未提起时 `preventDefault()`。**↑ / ↓**：未提起 → 在行之间移动焦点与选中（`scrollIntoView({block:'nearest'})`）；已提起 → 将当前项上移/下移一位（`move(items, idx, idx±1)`），**立即移动 DOM**（`insertBefore`）、更新 data-index 与手柄 `aria-label`、焦点保持在同一个手柄元素上（DOM 移动不丢焦点；移动后 `scrollIntoView({block:'nearest'})` 让目标行可见；若超出视口由 `scrollIntoView` 自动滚动）；位置到顶/到底时播报 `已到最前` / `已到最后`，不移动。**Space / Enter** 放下：若顺序变化 → `flushWatchlist()`；清除 `.is-lifted`；播报 `已放下 贵州茅台，第 3 项，共 6 只`；留在编辑态。**Esc**：已提起 → 恢复 `liftStartItems`（原顺序）、重排 DOM、清 lifted、焦点留手柄、播报 `已取消排序`（留在编辑态）；未提起 → 退出编辑态。`blur`（焦点离开列表）→ 若已提起，等同 Esc 取消。
- **提起视觉** `.row.is-lifted`：暖金 2px 内描边（inset box-shadow）+ `--row-active` 淡底 + 手柄点变 `--accent` + `transform: translateY(-1px)` + 阴影 `--shadow-raised`；不改变行高。`#watchRows` 在提起时 `aria-live` 之外另设 `data-lifted-code`（测试钩子，可选）。
- 播报节奏：指针拖拽只在放下/取消时各播一次（不在每个 index 变化时刷屏）；键盘每次位移播报 `第 k 项，共 n 项`，放下再播最终句。`#liveAnnouncer` 文案更新用 `textContent = ''` 后下一帧写（或交替写），保证重复文本也能被读出。
- `reorderHint`（视觉隐藏，`id="reorderHint"`）：`排序模式：按空格或回车拿起，方向键上、下移动，再按空格或回车放下，Esc 取消；Tab 可到删除按钮。`
### E.5 保存时机与并发（所有自选写操作共用 `flushWatchlist()`）

- **触发点**：每次 `drop`（仅顺序变化）、键盘 `drop`（仅顺序变化）、删除、撤销删除、添加（PUT 必发）。**每次 PUT 都发送完整 `{ items }`（当前顺序、全量 ≤ 30）**，不做差量、不做防抖；PUT 是唯一的写接口。
- **单飞队列 + 版本**：`let inFlight = null; let pending = false;`。`flushWatchlist()`：若在途 → `pending = true` 并返回（在途完成后若 `pending` 或本地 `items` ≠ 在途发送的 items 快照 → 再发一次最新 `items`）；否则发起 PUT。成功后 `committedItems = snapshot.watchlist`（服务器规范化顺序）；若本地当前 `items` 与发送时一致 → 应用 `snapshot` 到本地快照（quotes/charts/updatedAt…）并原位刷新；若不一致（期间又有本地变更）→ 只更新 `committedItems`，等下一轮队列发送最新。失败（网络错误、超时 6000ms、非 2xx、`ok!==true`）→ 见上：回滚到 `committedItems` + 重渲染 + toast + 播报；`inFlight` 清空；`pending` 清空。
- 请求：`fetch('/api/watchlist', { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ items }), signal })`；`items` 仅含 `{code,name,type}` 三字段（服务端会 trim 名称并规范化 code）。
## F. 数据与 API 契约（已与 backend 对齐）
### F.1 接口

| 接口 | 请求 | 成功响应 | 错误 | UI 使用 |
|---|---|---|---|---|
| `GET /data` | 每 3s，`cache:"no-store"`；交易/非交易阶段均以此驱动 | 200 `{ phase, updatedAt, lastSuccessAt, online, lastError, watchlist:[{code,name,type}], quotes:[{code,name,label,price,previousClose,open,high,low,volume,amount,amplitude,change,pct,quoteTime}], charts:{[code]:{candles:[{slot,open,high,low,close,volume}], minute:[[HHmm,price,cumulativeVolume]], updatedAt}} }`；`quotes` 按 `watchlist` 顺序**等长对齐**（缺行情也有占位行，数值为 `null`/NaN）；`charts` 以 code 为键（缺键/空数组均按 §F.5 处理；backend 默认回传全量 charts，首屏/新增 code 在后台补图完成前可暂时缺键）；`lastError` 为 `string|null`；`/data` 与 PUT 的 JSON 在 `Accept-Encoding` 含 `gzip` 时 gzip 压缩（`Content-Encoding:gzip`、`Vary:Accept-Encoding`、`Content-Length` 为压缩字节数、`Cache-Control:no-store` 保留；`q=0` 或未带则明文；浏览器 fetch 自动透明解压，UI 无需处理） | 非 2xx / 网络 / JSON 错 → 本地离线态 | 唯一的数据读取源；**不调用** `/api/snapshot`、`/api/minute`、`/api/watchlist`（GET 存在但不是 UI 依赖） |
| `PUT /api/watchlist` | `Content-Type: application/json`，body `{items:[{code,name,type}]}`；≤30 项、code 去重、`^(sh|sz)\d{6}$`、type ∈ `GP-A|ZS|ETF`、name 1–24 字符 | 200 `{ ok:true, snapshot:{同 /data 形状} }` | 400 `{error}`（校验失败/重复/超限）、403（Origin 不在允许列表）、413（>32KB）、415（Content-Type）、500 `{error}`（落盘失败） | 每次添加/删除/撤销/落地重排后调用；成功取 `snapshot.watchlist` 为权威顺序，并用 `snapshot` 刷新行情（新添加的票立即有报价） |
| `GET /api/search?q=` | `q` = trim 后 1–32 字符，`encodeURIComponent` | 200 `{ results:[{code,name,pinyin,type,market}] }`（服务端已代理腾讯 smartbox，过滤 `sh/sz` + `GP-A/ZS/ETF`，去重，最多 12 条；`market` 为 `sh|sz`） | 400（空或 >32 字，正常输入不会触发）、502 `{error}`（上游失败/超时） | 仅在搜索层使用；**结果不含价格**，不显示现价 |

时间：`updatedAt/lastSuccessAt/chart.updatedAt` 为毫秒时间戳，`quoteTime` 为 `YYYYMMDDHHmmss`；全部按 `Asia/Shanghai` 格式化（时钟 `HH:mm`、底栏 `HH:mm:ss`、聚焦数据带 `HH:mm`、详情数据带 `HH:mm:ss`）；phase 只信服务端，不用浏览器时区推断。格式化规则沿用 v2 §3.6（价格 `toFixed(2)`；成交量 ≥1e8 `亿手`、≥1e4 `万手`、否则 `手`；成交额（万元）≥1e4 `亿`、否则 `万`；振幅两位 + `%`；非有限值/缺失/`null` 统一 `--`，绝不出现 `NaN`/`undefined`/`Infinity`）。
### F.2 快照校验与排序 reconcile

- 收到 `/data` 或 PUT 的 `snapshot`：容错读取——`watchlist` 非数组按 `[]`；`quotes[i]` 缺失按 code 找或占位；`charts[code]` 缺键 = 本轮未回传（待补图），空数组 = 已回传但无数据，两者不可混为错误态。任何字段类型不符不得抛错、不得写入 `innerHTML`。
- **权威自选 = 服务端 snapshot.watchlist**。若本地 `items` 与服务端顺序/内容一致（JSON 相等）→ 只更新行情/图，不触碰行 DOM。若不一致且当前**无在途 PUT、无 edit drag/lift、无未决本地乐观变更** → 采纳服务端列表（重排/增删行，尽量复用原节点）；若正拖拽/提起/在途 PUT → 暂存 `deferredSnapshot`，结束后再对账（拖拽中不打断）。
- **过期响应保护**：每个 `/data` 请求记录 `startedEpoch = epoch`（`epoch` 在每次 PUT 成功应用 snapshot 时 +1）；响应到达时若 `epoch !== startedEpoch` → 丢弃该响应（它可能是 PUT 之前发出的旧列表/旧价）；错误响应若已过期同样丢弃。这保证「添加后紧跟着到达的旧轮询」不会把新行吞掉。
- 应用 PUT 的 `snapshot` 时：若本地 `items` 与发送时不同（用户又改了）→ 不覆盖本地列表，只更新 `committedItems` 与不需要顺序的行情数据；待队列下一发完成再收敛。
### F.3 乐观更新总表

| 操作 | 立即（0 RTT） | 后台 | 成功 | 失败（回滚） |
|---|---|---|---|---|
| 添加 | 行出现在末尾 + `.is-new` 1.6s + 选中/聚焦/滚动可见 + 右栏切换（缺行情先 `--`）+ 关搜索 + toast | PUT 全量 | 取 snapshot 行情原位填入；`committedItems` 更新 | 移除新行 → 恢复原列表/选中/焦点 → toast `添加失败，请重试` |
| 删除 | 行立即消失、选中转移到邻行、undo toast 5s | PUT 全量 | toast 保持可撤销 | 行回到原位（保持顺序）→ toast `保存失败，已恢复原顺序` → undo 失效 |
| 撤销删除 | 行插回原索引、选中、toast 换文案 | PUT 全量 | 同上 | 再次移除 → 恢复原列表 → 错误 toast |
| 拖拽/键盘放下 | 行已在目标位置、焦点在手柄、播报 | PUT 全量 | 原位刷新行情 | 回滚到 `committedItems` 顺序、重排 DOM、焦点回原行手柄 → 错误 toast |

### F.4 加载、离线与保留

- 加载骨架与最终布局同尺寸（§C.3、§G.3），零 CLS；`aria-busy` 只加在 `#watchlist`/`#focusEmpty` 等容器，不在每次轮询设置。
- 离线：`online:false` 或请求失败 → **绝不清空已有 watchlist/quotes/charts**；不重排、不回骨架、不关闭搜索/详情/编辑态（编辑保存失败走回滚）；恢复后原位更新并播报一次 `行情已恢复`。
- 本地状态（`items/committedItems/focusedCode/focusedMode/detailOpen/searchOpen/editing`）在轮询中保持；仅 `focusedCode` 因服务端列表不再包含它时按 §C.1 回退。
### F.5 30 只性能边界与行 spark 数据来源（backend task-14 已落地；不改视觉与契约形状）
- **UI 契约（本文强制）**：`charts` 按**部分映射**处理——**缺键 = 本轮未回传（待补图）**，**键存在且 `minute`/`candles` 为空数组 = 已回传但无数据**（如停牌）。行 `.row-spark`：两种情况都隐藏（§B.2 已允许）；聚焦/详情图：缺键显示中性占位 `图表加载中…`（不是错误态、不重试、不播报失败），空数组显示 `暂无分时数据`/`暂无K线数据`；不报错、不阻塞行渲染；UI 不假设 30 行都有 sparkline。**详情 ←/→ 切到未回传 chart 的自选**：先按缺键显示 `图表加载中…`（价格/涨跌/统计照常显示；quotes 也缺则该处 `--`），保持该股为聚焦请求优先，待在途或下一轮 `/data`/PUT snapshot 补图后原位重绘，不隐藏详情、不跳回、不报错。**验收**：30 只自选且分钟接口慢/挂起时，报价 `updatedAt` 仍按 ≤3–5s 刷新，缺 spark 的行正常显示名称/价格/涨跌；`charts` 缺键的聚焦/详情显示 `图表加载中…`；`/data` 线缆字节按 gzip 后实测 ≤70 KB（高熵 30 只 65.4 KiB；不设 60 KB 硬断言）。
- **后端已落地（backend task-14，2026-12-23；lead 拍板：不改 UI/测试契约，`/data` 默认仍回传全量 charts，不加 focus/codes 参数）**：`refreshData` 已 quotes-first——先 `applyQuotesSuccess`（`updatedAt/lastSuccessAt/online`），分时图走后台队列（全局并发 ≤3、同 code dedupe、失败退避、不阻塞报价循环；首屏 30 只补图 peak 并发 3、每 code 一次）；PUT 健康时给新增 code 的首图最多等 `CHART_PRIME_WAIT_MS=2000ms`（分钟接口挂起也不拖垮保存，超时后 snapshot 的 `charts` 可缺该键，按上面的部分映射处理）；`SEARCH_TIMEOUT_MS=3500ms`（见 §D.3）。**实测（30 只×241 分钟 + 16 根 K，高熵合成数据）**：原始 JSON 206,302 B（201.5 KiB），gzip 66,946 B（65.4 KiB）；重复度高的 stub 约 5 KiB。**结论与边界**：报价不再被分钟抓取串行阻塞（原先 30 只最坏 ≈ 30/4×8s 的等待已消除）；线缆字节按 gzip 后计，60 KiB 目标在高熵数据上略超（65.4 KiB，见 §J 残余风险），**不再设 ≤60KB 硬断言**；若日后要回到 ≤60 KiB，再演进「仅变化回传 / `sparks` 下采样 / 可见子集 + `/data` 参数」（UI 已兼容缺键，无需改契约）。
## G. 视觉 tokens 升级（解决「扁」）
### G.1 与 v2 的差异（为什么更不扁）

| 维度 | v2（260 三卡） | v3（360 双栏） |
|---|---|---|
| 信息架构 | 3 张等权 198×176 卡片并排，无主次 | 左连续行表（236）+ 右抬升聚焦卡（368）；选中行 → 聚焦 → 详情三级 |
| 面/层级 | 3 个独立圆角卡 + 多个内嵌小圆角格，层级单一 | 2 张不同海拔面板：左下沉账本（暗、平、细线、斑马纹、行分隔），右抬升玻璃（亮渐变、顶光、方向氛围、深影、内高光）；数据带改为开放表格（仅顶发丝线），不再一格一圆角 |
| 主价 | 3×30px | 聚焦 34px/800 + 详情 42px/800；行价 13px 退居扫描层 |
| 图表 | 3×172×48（占卡高 31%），带轴与量挤在 76px | 聚焦 344×74 + 量 12 + 轴 12；详情 552×136 + 量 18 + 轴 14；行 sparkline 44×18 只做指纹 |
| 顶栏 | 品牌 + 4 个分段控件 + 状态 + 时钟（控件占 ~450/614） | 品牌 + 计数 + 添加/编辑（2 个动作）+ 状态 + 时钟；图表模式移到聚焦面板内；删除「全天/自适应」切换（恒固定全天轴） |
| 主色策略 | 三卡各带方向发丝光 + chip + 徽标 | 选中/焦点只用暖金；红绿只表达涨跌；大面积只用 2–10% 氛围，文字用 `--up/--down` |
| 文本对比 | text-3 #8d9bb0；up #ff656a | text-3 提亮为 #93a3b8；up #ff666b；up/down 在聚焦最亮底也 ≥ 5.2:1 |
| 行/表 | 无（卡片） | 46px 行、26px 列头、发丝线、斑马纹 2%、暖金 3px 选中光条、tabular 右对齐 |
| 交互面 | 看行情 + 详情 | + 搜索层、编辑态、指针/键盘拖拽、删除撤销 toast、保存回滚 |
| 持久化 | mode 存 localStorage | 自选列表服务端文件；mode 仍 localStorage；`/data` 每 3s |

### G.2 Tokens（替换 dashboard.html 的 `:root`；未列出的旧 token 删除）

```css
:root {
  color-scheme: dark; --font: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", Arial, sans-serif;
  --bg-0:#04070c; --bg-1:#070c15;
  --stage-bg: radial-gradient(120% 85% at 50% -18%, rgba(86,124,170,.20), transparent 58%), linear-gradient(180deg, rgba(10,17,28,.97), rgba(5,9,15,.99));
  --surface-list: linear-gradient(180deg, rgba(13,22,36,.92), rgba(8,14,24,.96)); --surface-list-solid:#0c1523;
  --surface-focus: radial-gradient(125% 90% at 22% 0%, var(--focus-glow, rgba(255,255,255,.075)), transparent 62%), linear-gradient(180deg, rgba(24,38,58,.94), rgba(9,16,27,.98)); --surface-focus-solid:#111c2c;
  --surface-raised:#0d1624;
  --overlay: radial-gradient(90% 70% at 82% -10%, rgba(74,104,144,.20), transparent 65%), linear-gradient(180deg, rgba(10,17,28,.99), rgba(5,9,15,.995));
  --stroke-1:rgba(196,216,242,.14); --stroke-2:rgba(196,216,242,.30); --stroke-hairline:rgba(196,216,242,.075); --stroke-inset:rgba(255,255,255,.09);
  --text-1:#f6f8fb; --text-2:#bfcadb; --text-3:#93a3b8; --text-disabled:#5f6d81; --focus:#f4f7ff;
  --up:#ff666b; --up-bg:rgba(255,100,105,.13); --up-border:rgba(255,100,105,.30); --down:#3bd483; --down-bg:rgba(59,212,131,.12); --down-border:rgba(59,212,131,.28); --flat:#a8b4c5; --flat-bg:rgba(168,180,197,.10); --flat-border:rgba(168,180,197,.24);
  --price-line:#f5f7fa; --avg:#ffd166; --area:rgba(138,180,232,.14); --grid-line:rgba(196,216,242,.07); --baseline:rgba(196,216,242,.40);
  --accent:#ffc857; --accent-bg:rgba(255,200,87,.15); --accent-border:rgba(255,200,87,.42); --accent-ink:#ffe6b0;
  --danger:#ff8089; --danger-bg:rgba(255,122,134,.14); --danger-border:rgba(255,122,134,.36);
  --row-active:linear-gradient(90deg, rgba(255,200,87,.17) 0%, rgba(255,200,87,.06) 42%, rgba(255,200,87,0) 86%); --row-hover:rgba(255,255,255,.04); --row-zebra:rgba(255,255,255,.018);
  --shadow-list: 0 8px 22px rgba(0,0,0,.28), inset 0 0 0 1px var(--stroke-1), inset 0 1px 0 rgba(255,255,255,.05);
  --shadow-focus: 0 14px 34px rgba(0,0,0,.40), inset 0 0 0 1px rgba(196,216,242,.20), inset 0 1px 0 rgba(255,255,255,.10);
  --shadow-raised: 0 10px 26px rgba(0,0,0,.46), inset 0 0 0 1px var(--stroke-2), inset 0 1px 0 rgba(255,255,255,.08);
  --shadow-ghost: 0 16px 36px rgba(0,0,0,.55), inset 0 0 0 1px var(--accent-border), inset 0 1px 0 rgba(255,255,255,.12);
  --shadow-toast: 0 12px 30px rgba(0,0,0,.52), inset 0 1px 0 rgba(255,255,255,.08); --ring: 0 0 0 3px rgba(255,200,87,.18);
  --fs-hero:34px; --lh-hero:40px; --fs-detail-price:42px; --lh-detail-price:42px; --fs-focus-name:15px; --lh-focus-name:20px; --fs-detail-title:18px; --lh-detail-title:24px;
  --fs-name:13px; --lh-name:17px; --fs-price-row:13px; --lh-price-row:17px; --fs-pct-row:11px; --lh-pct-row:14px; --fs-change:13px; --lh-change:18px; --fs-chip:12px;
  --fs-body:12px; --lh-body:16px; --fs-meta:11px; --lh-meta:16px; --fs-micro:10px; --lh-micro:14px;
  --sp-1:2px; --sp-2:4px; --sp-3:6px; --sp-4:8px; --sp-5:12px; --sp-6:16px; --r-stage:22px; --r-panel:14px; --r-ctl:8px; --r-chip:5px; --r-toast:10px;
  --dur-press:80ms; --dur-fast:120ms; --dur-base:160ms; --dur-panel:180ms; --dur-pulse:2400ms; --dur-skeleton:1400ms; --ease-out:cubic-bezier(.2,.8,.2,1);
}
```

- **对比度实测（WebAIM 公式；取各面板合成后最亮底）**：

| 前景 | 左表最亮 `#0c1523` | 聚焦最亮 `#18283e` | 详情 `#0a111c` | 要求 |
|---|---:|---:|---:|---|
| `--text-1 #f6f8fb` | 17.21 | 13.98 | 17.78 | 主文本 ≥ 12 ✓ |
| `--text-2 #bfcadb` | 11.06 | 8.99 | 11.43 | ≥ 4.5 ✓ |
| `--text-3 #93a3b8` | 7.12 | 5.79 | 7.36 | 三级文字也 ≥ 4.5 ✓ |
| `--up #ff666b` | 6.42 | 5.22 | 6.64 | 方向文字 ≥ 4.5 ✓ |
| `--down #3bd483` | 9.53 | 7.74 | 9.85 | ≥ 4.5 ✓ |
| `--flat #a8b4c5` | 8.72 | 7.08 | 9.01 | ≥ 4.5 ✓ |
| `--accent-ink #ffe6b0` | 14.99 | 12.18 | 15.50 | 按钮/添加文字 ≥ 4.5 ✓ |
| `--danger #ff8089` | 7.58 | 6.16 | 7.84 | ≥ 4.5 ✓ |
| `--accent #ffc857` / `--avg #ffd166`（线/图标） | 11.90 / 12.70 | 9.67 / 10.32 | 12.30 / 13.12 | 图形 ≥ 3 ✓ |
| `--focus #f4f7ff` | 17.08 | 13.88 | 17.66 | 焦点环 ≥ 3 ✓ |

  `--text-disabled` 只用于禁用态，不承载行情数字；若 `backdrop-filter` 不可用，使用 `--surface-*-solid` 回退，对比度不下降。
- **字号阶梯**：34/40 800 聚焦价（`letter-spacing:-.02em`）；42/42 800 详情价；15/20 700 聚焦名；18/24 700 详情名；13/17 600 行名/行价；11/14 600 行 pct；13/18 700 涨跌额；12/18 700 chip；12/16 600 按钮/统计值（详情 12/16；聚焦 11/14）；11/16 500 图例/时钟；10/14 500–600 代码、列头、轴刻度、dt、状态行、提示（**全站最小 10px**，不出现 6.5–9px）。中文标签字距 0，代码 `.04em`，价格大数字仅负字距；不使用 `text-transform:uppercase`。
- **间距/圆角**：用上面 `--sp-* / --r-*`；不引入随机像素。z-index 仅 0（舞台）、20（详情）、30（搜索层/ghost）、40（toast）；tooltip/十字线在详情内部。**玻璃**：`.stage`、`.panel`、`#detail`、`#searchOverlay` 用 `backdrop-filter: blur(18px) saturate(118%)` + `-webkit-` 前缀，配实色回退渐变；只做 1px 冷色环 + 顶部 inset 高光 + 极淡方向光；无噪点贴图、无霓虹、无渐变文字。宿主负责底部外阴影，页面不画外投影。
- **动效**：只动 `transform / opacity / background-color / border-color / color / box-shadow`，**永不动画尺寸/字体/图表路径 `d`**；价格刷新无过渡、无 tick 闪烁；按钮 `:active` scale(.97) 80ms；行 hover 不改布局；`.is-new` 1.6s 淡出；toast 180ms opacity 入；详情/搜索层 180ms 纯 opacity 入（reduced-motion 立即）。 **`prefers-reduced-motion: reduce`**：显式覆盖为 `animation: none !important; transition-duration: .01ms !important`（针对 shimmer、脉冲点、`.is-new` 淡出、ghost 旋转/缩放、详情/搜索淡入、按钮缩放）；拖拽 ghost 仍跟手（位置是信息，不是装饰），toast 仍停留 5s，所有信息完整。
- Focus：`:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }`；面板内可能被裁的行按钮/手柄/删除用 `outline-offset: -2px; border-radius: 6px`；禁止 `outline:none` 无替代。输入框聚焦用 `--accent-border + --ring`。
### G.3 骨架规格

色块 `linear-gradient(100deg, rgba(255,255,255,.04) 20%, rgba(255,255,255,.09) 40%, rgba(255,255,255,.04) 60%)`、`background-size:200% 100%`、`animation: shimmer 1.4s linear infinite`，radius 4–8；reduced-motion 停。左 4 行骨架尺寸 = 真实行 46px（名称 72×12 + 40×9、价 52×12、pct 44×10、spark 44×18 圆角 6）；右骨架同几何（价 150×36、chip 56×20、图区 344×(94+2+12+2+12) 圆角 8 含 50% 基线、8 个数据块 60×10）；搜索 4 行 48px。骨架阶段 `.row` 不存在于 DOM（`#watchSkeleton` 独立节点）；`#watchlist aria-busy=true`，首包后移除骨架。
## H. DOM / ARIA 契约（稳定选择器，测试与实现共用）
### H.1 结构树（id 与 class 为契约；`hidden` 属性控制显隐）

```html
<body data-view="main|detail|search" data-mode="line|candle" data-connection="loading|online|offline">
<div class="stage">
  <div id="shell" class="shell">
    <header id="topbar"><span class="brand" aria-hidden="true">…svg…</span><h1>A股</h1><span id="countSub">自选 3/30</span>
      <div class="top-actions"><button id="addBtn" type="button" aria-haspopup="dialog" aria-expanded="false" aria-keyshortcuts="/">＋ 添加自选</button><button id="editBtn" type="button" aria-pressed="false" aria-keyshortcuts="E">编辑</button><span id="market" role="status" aria-live="polite" aria-atomic="true"><i></i><span id="marketText">加载中</span></span><time id="clock">--:--</time></div></header>
    <main id="workspace">
      <section id="watchPane" class="panel" aria-label="自选列表">
        <div class="list-head" aria-hidden="true">…名称/代码 … 现价/涨跌幅…</div>
        <div id="watchlist" aria-busy="false">
          <div id="watchSkeleton" hidden>…4 行 46px 骨架…</div>
          <div id="watchRows" role="list" aria-label="自选">
            <div class="row" role="listitem" data-code="sh600519" data-index="0">
              <button class="drag-handle" type="button" hidden aria-label="拖动排序：贵州茅台，第 1 项，共 3 项" aria-describedby="reorderHint">…6 点 svg…</button>
              <button class="row-pick" type="button" data-action="pick" tabindex="0" aria-current="true"><span class="cell-name"><span class="name">贵州茅台</span><span class="code">SH · 600519</span></span><svg class="row-spark" viewBox="0 0 44 18" aria-hidden="true" focusable="false">…</svg><span class="cell-quote"><span class="price">1688.00</span><span class="pct"><span class="pct-arrow" aria-hidden="true">▲</span>+0.74%</span></span></button>
              <button class="row-remove" type="button" data-action="remove" hidden aria-label="从自选删除 贵州茅台">…−…</button></div>
          </div>
          <div id="watchEmpty" hidden>…空态 + <button id="emptyAddBtn" type="button">＋ 添加自选</button>…</div>
          <button id="addRowBtn" class="row-add" type="button" data-action="add"><span>＋ 添加自选</span><span id="addRowCount">3/30</span></button>
        </div></section>
      <section id="focusPane" class="panel" aria-label="聚焦行情" data-dir="up|down|flat|empty">
        <div id="focused" data-code="sh600519">
          <div class="focus-head"><div class="focus-id"><span id="focusedName">…</span><span id="focusedCode">SH · 600519</span><span id="focusedType">股票</span></div><div class="focus-tools"><div class="seg" role="group" aria-label="图表类型"><button class="seg-btn" id="focusModeLine" data-mode="line" aria-pressed="true">分时</button><button class="seg-btn" id="focusModeCandle" data-mode="candle" aria-pressed="false">K线</button></div><button id="openDetail" type="button" aria-haspopup="dialog" aria-label="打开全屏详情：贵州茅台">…⤢…</button></div></div>
          <div class="focus-quote"><span id="focusedPrice" class="price-hero">1688.00</span><span id="focusedChange">▲ +12.34</span><span id="focusedPct">+0.74%</span></div>
          <div class="focus-legend" id="focusLegend">…<span id="focusLegendMode">分时 · 全天</span></div>
          <div id="focusChart" role="img" aria-label="贵州茅台分时图，09:30 至 15:00，最新 1688.00，上涨 0.74%"><div id="focusPlot"><svg id="focusPlotSvg" aria-hidden="true" focusable="false"></svg></div><svg id="focusVolSvg" aria-hidden="true" focusable="false"></svg><div id="focusTimeAxis" aria-hidden="true"></div></div>
          <dl id="focusStats" class="focus-stats">…8 × <div class="stat"><dt>今开</dt><dd>1680.00</dd></div>…</dl>
        </div>
        <div id="focusEmpty" hidden>…</div></section>
    </main>
    <footer id="footer"><span class="dot" aria-hidden="true"></span><span>腾讯财经</span>…<span id="modeHint">实时分时</span>…<span id="updated">等待数据</span><span class="foot-right"><span id="keysHint">↑↓ 选股 · 1/2 切图 · Enter 详情 · / 添加</span> · <span>仅供参考</span></span></footer>
  </div>
  <section id="searchOverlay" role="dialog" aria-modal="true" aria-labelledby="searchTitle" hidden>
    <div class="search-shell">
      <div class="search-head"><h2 id="searchTitle">添加自选</h2><button id="searchClose" type="button" aria-label="关闭搜索">×</button></div>
      <div class="search-field">…svg…<input id="searchInput" type="text" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="searchResults" aria-label="搜索股票、指数或 ETF" placeholder="名称 / 代码 / 拼音，如 茅台、600519、mt" maxlength="32" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" inputmode="search"><button id="searchClear" type="button" aria-label="清空搜索" hidden>×</button></div>
      <div class="search-status-row"><span id="searchStatus" role="status" aria-live="polite" aria-atomic="true">输入名称、代码或拼音首字母</span><span id="searchKeys" aria-hidden="true">↑↓ 选择 · Enter 添加 · Esc 关闭</span></div>
      <div id="searchResults" role="listbox" aria-label="搜索结果" aria-busy="false"><div class="search-row" role="option" id="search-opt-sh600519" data-code="sh600519" data-state="idle|added" aria-selected="true">…</div></div>
      <div id="searchEmpty" hidden><p id="searchEmptyTitle"></p><p id="searchEmptyDesc"></p><button id="searchRetry" type="button" hidden>重试</button></div>
      <div class="search-foot" aria-hidden="true">仅支持 A 股 / 指数 / ETF · 自选上限 30 只</div>
    </div></section>
  <div id="dropIndicator" aria-hidden="true" hidden></div><div id="dragGhost" class="drag-ghost" aria-hidden="true" hidden></div>
  <div id="toast" role="status" aria-live="polite" aria-atomic="true" hidden><span class="toast-text"></span><button id="toastAction" type="button" hidden></button></div>
  <div id="liveAnnouncer" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>
  <p id="reorderHint" class="sr-only">排序模式：按空格或回车拿起，方向键上、下移动，再按空格或回车放下，Esc 取消。</p>
  <section id="detail" role="dialog" aria-modal="true" aria-labelledby="detailName" aria-describedby="detailQuoteSummary" tabindex="-1" hidden>
    <div class="detail-shell">
      <header class="detail-head"><button id="detailPrev" type="button" aria-label="上一个：科创50" aria-keyshortcuts="ArrowLeft">‹</button><div><h2 id="detailName">贵州茅台</h2><span id="detailCode">SH · 600519</span></div><button id="detailNext" type="button" aria-label="下一个：上证指数" aria-keyshortcuts="ArrowRight">›</button><div id="detailQuoteSummary" class="detail-quote"><span id="detailPrice">1688.00</span><span class="detail-delta"><span id="detailDelta">▲ +12.34</span><span id="detailPct">+0.74%</span></span></div><div class="seg" role="group" aria-label="图表类型"><button class="seg-btn" id="detailModeLine" data-mode="line" aria-pressed="true">分时</button><button class="seg-btn" id="detailModeCandle" data-mode="candle" aria-pressed="false">K线</button></div><button id="detailClose" type="button" aria-label="关闭详情" aria-keyshortcuts="Escape">×</button></header>
      <div id="detailLegend"></div>
      <div id="detailChart" role="img" aria-label="…"><div class="detail-plot"><svg id="detailPlotSvg" aria-hidden="true" focusable="false"></svg></div><svg id="detailVolSvg" aria-hidden="true" focusable="false"></svg><div id="detailPriceAxis" aria-hidden="true"></div><div id="detailTimeAxis" aria-hidden="true"></div><div id="crosshairLayer" aria-hidden="true"><i id="crosshairLine"></i><i id="crosshairH"></i><i id="crosshairDot"></i><div id="crosshairTip"></div></div></div>
      <dl id="detailStats" class="detail-stats">…8 × <div class="stat"><dt>今开</dt><dd>…</dd></div>…</dl>
      <div id="detailFoot" aria-hidden="true"><span>← → 切换自选 · 1/2 切图 · Esc 返回</span><span id="detailPosition">1 / 6</span></div>
    </div></section>
</div></body>
```

### H.2 语义、状态与播报清单

- **行**：`#watchRows[role=list]` 的直接子元素 `.row[role=listitem][data-code][data-index]`；每行唯一可交互的“选股”按钮 `.row-pick[data-action=pick][aria-current="true"|absent]`；roving tabindex：浏览态仅选中行 `tabindex=0`，其余 −1；编辑态 `.row-pick` 全 −1、手柄 roving。`.row-pick` 的 `aria-label` 例：`贵州茅台 SH 600519，现价 1688.00，上涨 0.74%，第 1 项，共 6 只，已选中`（缺失行情：`暂无行情`；平盘：`平盘 0.00%`）。行内 `.price/.pct/.row-spark` 均在 `.row` 下。
- **模式**：两组 `.seg[role=group][aria-label=图表类型]`（聚焦 + 详情）中的 `.seg-btn[data-mode=line|candle]`，用 `aria-pressed`（不用 `role=tablist`）；`1` ↔ line、`2` ↔ candle；`aria-keyshortcuts="1"`/`"2"` 可加。
- **live region**：`#liveAnnouncer`（polite、atomic、`.sr-only`：`position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap`）只播报动作结果：选股切换（键盘/点击）、添加成功/已存在、删除/撤销、落到排序/取消排序、已到最前/最后、保存失败回滚、离线恢复、详情切股；**不播报每次 3s 价格刷新**。`#market` 仅在 phase 文案变化时变化。`#searchStatus` 承担搜索状态播报；`#toast` 本身 `role=status`。同一消息不双播（toast 可见时 `#liveAnnouncer` 不重复同句）。
- **图表**：`#focusChart`/`#detailChart` 为 `role=img` + 动态 `aria-label`（例：`贵州茅台 15 分钟 K 线图，09:30 至 15:00，最新 1688.00，上涨 0.74%`；无图时 `暂无分时数据`）；内部 SVG、轴、十字线、tooltip 全部 `aria-hidden=true focusable=false`。数据由 `<dl>/<dt>/<dd>` 可读。
- **颜色非唯一编码**：`▲/▼/—` + 正负号 + `%` + 行/聚焦的 `aria-label` 文字 + 涨跌额符号；选中态只用暖金/形状（左轨+淡底+`aria-current`）；编辑态删除按钮靠图标与 aria-label，不只红色；`chip` 与文字同色系。
- **触控/指针目标**：所有按钮 ≥ 24×24（`#addBtn/#editBtn` 高 28；`#openDetail` 28×28；`#searchClose/#searchClear/#searchRetry` 28 高/28×28；手柄 24×36；删除 28×28；分段按钮 42×26 / 44×30；整行 46、整结果行 48）。`button { touch-action: manipulation; }`；仅手柄 `touch-action:none`。；**其他**：`html lang="zh-CN"`、`<title>A股 · 自选行情</title>`；所有交互元素为原生 `button`（type=button）或带 role 的 div（option 由 combobox 控制）；所有动态文本 `textContent`，**禁止 `innerHTML` 写入任何接口/用户字符串**（含搜索 q 回显到 `未找到「{q}」`）；搜索结果/自选名称不拼 HTML。图标全部内联 SVG `aria-hidden`。无外链字体/脚本/样式/图片/`@import`/`url(http…)`；页面只请求本机 `/data`、`/api/search`、`/api/watchlist`。
- **快捷键总表**（均忽略 `meta/ctrl/alt` 组合，输入焦点内不生效）：

| 按键 | 生效上下文 | 行为 |
|---|---|---|
| `↑` / `↓` | 主界面焦点在行表（含编辑态） | 浏览态：移动焦点 + 选中（=滚动可见）；编辑态未提起：移动焦点/选中；编辑态已提起：上移/下移一位并即时重排 |
| `Enter` | 主界面 `.row-pick` 聚焦 | 打开全屏详情（编辑态改为提起/放下） |
| `Space` | 编辑态焦点在行/手柄 | 提起 ↔ 放下；浏览态 `Space` 仅选中（不打开详情） |
| `E` | 主界面、非输入、无遮罩 | 进入/退出编辑态（空列表 no-op） |
| `Esc` | 拖拽/提起中 → 取消排序；编辑态 → 退出编辑；搜索层 → 关闭搜索（IME 组合中不拦）；详情 → 关闭详情 | 对应上下文；浏览态无副作用 |
| `1` / `2` | 主界面或详情、非输入、非搜索、非提起中 | 分时 / K 线 |
| `/` | 主界面、非输入、无遮罩 | 打开搜索层（编辑态先退出编辑） |
| `←` / `→` | 详情打开 | 按自选顺序循环切股（`preventDefault`） |
| `Tab` / `Shift+Tab` | 详情、搜索层 | 各自容器内循环（focus trap）；主界面不拦截 |
| 搜索层 `↑↓` / `Enter` / `Esc` | 输入框聚焦且非 IME 组合 | 移动高亮 / 激活高亮项 / 关闭 |
| `⌘Z` / `Ctrl+Z` | 无遮罩、非输入、undo toast 可见 | 撤销刚删除的项（`preventDefault`）；可选增强，不替代 toast 按钮 |

## I. 验收清单（test-engineer / implementer / reviewer）

> 统一在 **638×360** 页面视口（`innerWidth=638, innerHeight=360`，DPR 1 或 2 均可；宿主真机窗口 442/444pt）检查；几何容差 ±0.5px；数据可用固定 JSON stub 或真实 `/data`。v2 的 260 布局断言全部作废。

**I.1 静态卫生与几何（必须全过）**
- [ ] 代码中无 `@media (max-height…)` 或任何按高度切换布局的规则；无 168/200/228/260 旧三卡回退；无 `.grid/.card` 三卡布局残留；无 `min-height` 强撑页面/面板/图区（`min-height:0` 允许）；无 6.5–9px 字号（最小 10px）；无外链资源与 `@import`；无 `innerHTML` 写入动态/接口字符串。
- [ ] `#workspace` rect = (12,48,614,278)；`#watchPane` = (12,48,236,278)；`#focusPane` = (258,48,368,278)；`#topbar` = (12,8,614,32)；`#footer` = (12,332,614,20)；`.stage` = 638×360、radius 22；`document.documentElement.scrollWidth === innerWidth`，无横向/页面纵向滚动。
- [ ] 左栏：`.list-head` 高 26（y=48..74）；`#watchlist` rect = (12,74,236,252)；`.row` 高 46、宽 236；默认 3 项位于 y=74/120/166；`#addRowBtn` 高 46 紧接其后；添加 5 项后前 5 行全部完整可见，第 6 行在视口内露出 22px（`row6.top < 326`）。；行内：`.cell-name` 104、`.row-spark` 44×18、`.cell-quote` 60（容差 1）；`.price` 13px、`.pct` 11px、`.name` 13px/600、`.code` 10px；所有行数字右对齐、tabular；列头 `现价 / 涨跌幅` 单行不换行（`white-space:nowrap`）；`scrollWidth ≤ clientWidth`。
- [ ] 右栏：`#focusedName` 15px/700；`#focusedPrice` 34px/800、行高 40（颜色随方向）；`#focusPlotSvg` 高 **74**、宽 344（x 270..614，y 155..229）；`#focusVolSvg` 高 12（y 231..243）；`#focusTimeAxis` 高 12（y 245..257）且含 5 个刻度；`#focusStats` 高 48（y 265..313）含 8 个 `dt/dd`，两行不换行、不溢出（最长「成交量 4.23亿手」「成交额 6204.27亿」「昨收 1688.00」「时间 16:14」）；各格 `white-space:nowrap`，按真实字体量测不换行/不溢出（溢出时按 §B.3 调列比）。
- [ ] 详情：`#detail` = 638×360 覆盖舞台（无缝隙、无居中 660 卡片、无外遮罩边距）；`#detailName` 18px/700；`#detailPrice` 42px/800；`#detailPlotSvg` = 552×136 at (16,94)；`#detailVolSvg` 552×18 at (16,232)；`#detailPriceAxis` 44×136 at (578,94)；`#detailTimeAxis` 552×14 at (16,252)；`#detailStats` 606×56 at (16,274)，8 格 147×25；`#detailFoot` y=336；底边内容无裁切；详情头部以「贵州茅台 + 1688.00 + +12.34 [+0.74%]」量测，`.detail-quote` 单行不换行且不挤压分段/关闭；数据带顺序与聚焦一致（今开 最高 最低 昨收 / 成交量 成交额 振幅 时间）。；搜索：`#searchOverlay` 638×360；`#searchInput` 高 38 且父容器 606×38 at (16,40)；`#searchResults` 606×240 at (16,98)，行高 48；5 行完整（240）；空/错/加载态占同一区域不跳动。

**I.2 视觉与主题**
- [ ] 默认 3 指数：左表 3 行（上证指数/科创50/创业板指）+ 添加行；右栏默认聚焦第一只；无任何示例股票；选中行有暖金左轨（≥2px）+ 渐变底 + `aria-current=true`，颜色不是红/绿；右栏 `#focusPane[data-dir]` 顶光随方向变化但不刺眼。
- [ ] 红涨绿跌 + `▲/▼/—` + 正负号：任取一涨一跌一平（可用 stub），行 `.price/.pct`、聚焦 `#focusedPrice/#focusedChange/#focusedPct`、详情 `#detailPrice/#detailDelta/#detailPct` 方向一致；缺失值显示 `--` 且无方向类，不平盘化；`NaN/undefined` 不出现在任何文本。
- [ ] 对比度抽检（可脚本）：§G.2 表全部达标（文字 ≥4.5:1，聚焦最亮底上 `--up` ≥5:1）；禁用态不承载数据。；`prefers-reduced-motion: reduce` 下无 shimmer 位移、无状态点脉冲、无按钮/ghost 缩放与旋转、详情/搜索层无淡入；拖拽 ghost 仍跟手；所有数值/文案完整。

**I.3 主界面交互与键盘**
- [ ] 单击任一行只选中并切右栏，不打开详情；双击打开详情；`#openDetail` 打开详情；点击后直接按 `↓` 生效（WebKit 焦点在行上）。
- [ ] `↑/↓` 移动选中并滚动可见；到边界停；`#liveAnnouncer` 播报一次且不随轮询重复；`Enter` 打开详情且不需要按两次；`Space` 只选中。
- [ ] `1/2` 在主界面与详情均切分时/K线：四组 `aria-pressed`（若详情打开）、`#modeHint`、图例、`#focusLegendMode`、`localStorage['atoll-astock-mode']` 同步；刷新保留；带 `Meta/Ctrl/Alt` 不触发；输入框/搜索层内不触发；切换不重建行、不丢焦点/滚动。；`?mode=candle`、`?detail=sh000001`、`?crosshair=0.5` 仍有效；`?detail=` 指向不在自选的 code 时忽略且不报错。

**I.4 全屏详情**
- [ ] `#detail` 为 `role=dialog aria-modal=true aria-labelledby=detailName aria-describedby=detailQuoteSummary`；打开时 `#shell` 为 `inert` + `aria-hidden=true`，初始焦点 `#detail`；`Tab/Shift+Tab` 只在 `上一个→下一个→分时→K线→关闭` 循环（`document.activeElement` 永在详情内）；无背景可点关闭。
- [ ] `←/→` 与按钮按 `watchlist` 当前顺序循环（含刚添加、刚重排的项）；标题/代码/大价/涨跌/图/统计/`#detailPosition` 同步，`#liveAnnouncer` 更新；十字线隐藏重算；焦点不丢。
- [ ] 分时固定轴：首点在绘图区左端（x=16）、午休在 50%、尾盘在右端；K 线固定 16 槽且午休在 50%；不出现 18 根柱；量柱与图对齐；十字线/tooltip 在 552×156 内夹紧、靠边翻转；`pointerleave`/切股/切模式/关闭后隐藏；轮询刷新保持十字线 x 比例且不闪。；关闭（`Esc`/×）：`hidden`、去除 inert、隐藏十字线；焦点回 `focusedCode` 行（或 `#openDetail`）；用 `←→` 切过的股在左表被选中并滚动可见。搜索层打开时无法打开详情（行表 inert + `openDetail` 守卫）。

**I.5 添加自选 / 搜索**
- [ ] 三个入口（`#addBtn`、`#addRowBtn`、`/`）都打开同一 `#searchOverlay`；自动聚焦 `#searchInput`；`#shell` inert；`#addBtn aria-expanded=true`；关闭后恢复焦点与 `aria-expanded=false`；编辑态/详情内按 `/` 符合 §D（退出编辑后开搜索；详情内不生效）。；输入中文（茅台）、6 位代码（600519）、拼音（mt / gzmt）各返回结果；结果行显示名称/代码/类型/`＋ 添加`或`✓ 已添加`；无现价；已添加项来自当前 watchlist；最多 12 条，超出滚动。
- [ ] 防抖：输入后 250ms 内不发 `/api/search`（快速连打只发最后一次）；`SEARCH_DEBOUNCE_MS` 为单一常量（180–300 内）；清除/关闭会 abort 在途请求；模拟慢响应 A（旧）晚于 B（新）返回时结果/状态仍为 B（序号丢弃）；`AbortError` 不进入 error 态。；Enter 在防抖期立即发起当前查询；loading 期忽略 Enter；IME：`compositionstart` 后输入中间态不发请求，`compositionend` 后 250ms 才发；组合期间 Enter/Esc/↑↓ 不触发应用动作；`keyCode 229` 防御；超时倒挂检查：服务端 smartbox 超时 =3500ms（≤4000ms）、客户端 5500ms；502/超时统一文案 `搜索服务暂时不可用，请稍后重试`。
- [ ] 状态：idle 提示；loading 4 行骨架 + `aria-busy=true`；results 首项可添加项自动高亮；empty 文案含查询词（纯文本安全，`<img onerror>` 等不被解析）；error（stub 502 / 断网 / 超时）显示重试按钮，点击以当前 q 重发，改输入自动重查；错误/空态不残留旧 option 与 `aria-activedescendant`。
- [ ] 键盘 `↑↓` 移动高亮（到边界停）并 `aria-activedescendant`/`aria-selected` 同步；`Enter` 添加；点击行添加；对 `✓ 已添加` 项 Enter/点击 → 关闭并定位已有行、无新增、无 PUT；重复代码不被 POST/PUT；`Tab` 在 input/清除/重试/关闭间循环。
- [ ] 添加成功：新行追加末尾并高亮 1.6s、被选中、焦点在新行 `.row-pick`、右栏切到它、toast `已添加 … · 自选 N/30`、`#countSub` 更新；PUT 成功返回 `snapshot` 后新行有报价（若服务端有）；`?detail` 不误触发。
- [ ] 30 上限：堆到 30 时 `#countSub=自选 30/30`、`#addRowBtn` 显示 `已达 30 只上限` 且 `aria-disabled=true`，点击 `#addBtn`/`#addRowBtn`/`/` 只 toast 不打开搜索；删除一只后恢复可添加；`addItem` 对第 31 只防御拒绝；服务端 400 不会出现（客户端不发送越界请求）。；添加失败（PUT 500/断网）：新行消失、原顺序与选中恢复、右栏回退、焦点回 `#addBtn`、toast `添加失败，请重试`、无残留 `is-new`；再次添加可成功。

**I.6 编辑 / 拖拽 / 删除**
- [ ] 浏览态无手柄/删除可见可聚焦；点 `#editBtn` 或按 `E` 进入：`aria-pressed=true`、文案「完成」、每行手柄（24×36，含 6 点）与删除（28×28 红）可见、sparkline 隐藏、名称块≥92、行高仍 46、无横向溢出；`#keysHint` 变为编辑提示；按 `E`/`Esc`/点「完成」退出并恢复；空列表 `#editBtn disabled`、`E` 无效。
- [ ] 指针拖拽（鼠标；Playwright mouse 或真实指针）：只从手柄起拖；移动 <4px 不重排；>4px 出现 ghost（宽 228、抬升阴影）与源行占位、指示线出现；拖到第 k 行中点以下/以上时指示线正确（向下在目标后、向上在目标前）；放下后顺序 = 预期、`PUT /api/watchlist` body `{items}` 完整正确、`#countSub` 不变、编辑态保留、焦点在该行手柄、`aria-label` 第 i 项更新；无重复 PUT（若顺序未变不发）。
- [ ] 自动滚动：30 项（或 8 项）时拖到视口底/顶热区，列表自动滚动且 ghost/指示线跟随、目标索引按 scrollTop 重算；离开热区即停；到边界不失控。
- [ ] 拖拽中轮询：模拟 3 次 `/data` 返回，被拖行 DOM 引用不变、ghost 不消失、焦点不跳、行文本更新但顺序不被快照覆盖（deferredSnapshot 在放下后对账）；若服务端顺序在此期间被外部改变，放下后的 PUT 以本地新顺序为准。
- [ ] 取消：拖拽中 `Esc`、`pointercancel`、窗口 `blur` → ghost/占位/指示线清除、顺序与 DOM 不变、无 PUT、无 toast、焦点在手柄。
- [ ] 触控：用 `touch`/`pen` pointerType（或移动端模拟）从手柄拖动同样生效；手柄 `touch-action:none`；列表其余区域纵向滚动仍可用；不会触发页面缩放/文本选择。
- [ ] 键盘排序：编辑态焦点在手柄 → `Space` 提起（`.is-lifted` + 播报）→ `↑/↓` 每次换位、DOM 即时移动、焦点留在同一手柄、播报第 k 项、滚出视口时 `scrollIntoView` → `Space` 放下触发一次 PUT 并播报；`Esc` 提起中取消恢复原顺序（无 PUT、仍编辑态），未提起时退出编辑；`blur` 取消；到顶/到底不移动并播报。
- [ ] 删除：编辑态点行内 `[data-action=remove]` → 行立即消失、PUT 全量、toast `已删除 贵州茅台 · 撤销` 5s；焦点移到邻行手柄；删的是当前聚焦行则右栏切到邻行；删空 → `#watchEmpty` + `#focusEmpty` + 自动退出编辑 + `#editBtn disabled` + 焦点 `#emptyAddBtn`。；撤销：5s 内点 `#toastAction`（或 `⌘Z`）→ 行回原索引、重新选中、再次 PUT 正确、toast 变 `已撤销删除 …`；5s 后/toast 被新删除替换后不能撤销；hover/focus 期间计时暂停；PUT 失败 → 回滚 + 错误 toast + undo 失效。；保存失败（stub PUT 500/超时）：任何 drop/delete 后 UI 回滚到 `committedItems` 的顺序与内容、选中恢复、toast `保存失败，已恢复原顺序`，无未处理 rejection。

**I.7 持久化与加载/状态**
- [ ] 增/删/排序后刷新页面（或重启服务）：列表顺序/内容与最后一次成功 PUT 一致（服务端 `~/.atoll-astock/watchlist.json`，`ATOLL_ASTOCK_HOME` 可指向临时目录验证 0600/0700）；仅 mode 存在 localStorage；清 localStorage 不自选丢失；换端口/origin 自选不丢。；首次加载：骨架与最终布局同尺寸、`aria-busy=true`、`#marketText=加载中`、`#editBtn disabled`；首包后无 CLS，无整页重载。
- [ ] 离线（已有数据）：3s 轮询失败 / stub `online:false` → 保留行/价/图、pill `离线`、`#updated=连接中断 · 显示 HH:mm:ss 数据`、继续重试；恢复后原位更新并只播报一次；期间不重建行、不丢焦点/滚动/编辑态/搜索层。；首次即失败：显示 `暂时无法获取行情` + `连接中断 · 正在重试`，0 console error，自动恢复后进入正常态。
- [ ] 状态：空自选、仅指数、停牌/字段缺失（`--`、无假平线、图内 `暂无分时数据/暂无K线数据` 但保留时间轴）、图表数据缺失、只有 quotes 无 charts、只有 charts 无 quotes——逐项截图/断言；`charts` 缺键的聚焦/详情图显示 `图表加载中…`（非错误态），详情 ←/→ 切到未回传 chart 的 code 不报错、不跳回、下一轮补图后原位重绘。
- [ ] 过时快照：添加后立刻返回一个 PUT 之前发起的 `/data`（旧 watchlist），新行不被吞掉、不闪断；PUT snapshot 先到、旧 GET 后到亦同。

**I.8 性能、a11y 与回归**
- [ ] 轮询稳定性：记录某 `.row` 与 `#focusedPrice` 节点引用，轮询 ≥3 次（及切换模式后）仍 `===`；同数据写入不触发 DOM 变更；行滚动位置/焦点/详情/搜索输入不被打断；`aria-busy` 轮询期间不置 true。；30 行：DOM 行数 30、无虚拟滚动也无可感知卡顿；3s 轮询只更新文本/路径；内存无持续增长；拖拽 30 项自动滚动流畅（rAF 单循环，无多循环叠加）；30 只 + 分钟接口慢/挂起：报价仍 ≤3–5s 刷新、缺 spark 或聚焦图 `图表加载中…` 的行/面板正常显示（§F.5）；`/data` 在 `Accept-Encoding:gzip` 下返回 `Content-Encoding:gzip` + `Content-Length`（压缩字节）+ `Cache-Control:no-store`，30 只高熵合成实测 201.5 KiB→65.4 KiB（不设 60KB 硬断言，超 60 KiB 目标记为残余风险）；不带 gzip 头时为明文可解析。
- [ ] axe/人工：无未命名按钮、无 dialog 缺名称/`aria-modal`、无重复 id、无 ARIA 引用指向不存在元素（`aria-controls/activedescendant/describedby/labelledby` 全部有效）；`role=option` 只属于 `#searchResults`；无嵌套 interactive；Tab 顺序与视觉顺序一致；focus ring 全程可见不被 overflow 裁切。；整过程（加载→轮询→搜索→添加→编辑→拖拽→删除→撤销→详情→离线恢复）0 console error、0 unhandled rejection；生产 DOM 不含 `undefined`/`NaN`/`[object Object]`。
## J. 与 RESEARCH-v3 的差异、风险与交付

**与 RESEARCH-v3.md 的差异（均以本文为准，已与 lead 的 task-11 口径对齐）**：
1. 外壳：顶栏 32 / 工作区 278 / 底栏 20（gap 8、6）；左栏**不设**「自选·N / 编辑」内层标题（添加/编辑只在顶栏），列头 26，行视口 252 = 5×46 + 22 露头。（RESEARCH-v3 按旧方案 296/248 等所写内容已作废。）
2. 右栏：聚焦主绘图区 **74**（RESEARCH 的 88 已随 360 方案作废），不设迷你价格轴（价格轴只在详情），图例/量/轴/数据带在 278 内按 §B.3 精确分布；数据带用 `1.1fr 1.1fr .9fr .9fr` 两行开放表格（非圆角盒）。
3. 上限 **30**（lead/backend 真值；researcher 的 20 已废弃）；删除仅编辑态 + 5s 单层撤销 + `⌘Z` 可选，无 `恢复默认指数`。
4. 搜索仍为全舞台层（与 researcher 一致），但 **防抖 250ms**（brief 要求 250–300；lead 允许 180ms）、行高 48、5 行完整；`/` 快捷键保留；空闲态示例 chips 不做（仅文案示例）。
5. **不做列头点击排序**（lead 标注可选）：v3 仅手动顺序；若 v3.1 加，按 lead 的互斥规则实现。`Delete/Backspace` 删除快捷键不做（删除按钮已可 Tab 到达）。**拖拽实现**：取「ghost + 源行占位 + 插入指示线，放下时一次重排」，不做拖拽中其他行实时让位/FLIP 动画——更少 DOM 变动、轮询更稳、键盘语义完全等价。

**风险与依赖**：
- **宿主高度（已对齐）**：宿主 kit `TabConfiguration.isValid` 限制 `preferredHeight ≤ 420`，故采用 `webContent.preferredHeight=360` + `tab.preferredHeight=420`，窗口 **442pt**（物理刘海）/ **444pt**（Dynamic Island）；不再要求宿主放宽上限，页面不做 260 降级。验收几何以 **638×360** 页面视口为准，真机以 442/444pt 窗口截图为准。
- **搜索依赖上游** smartbox：可能慢/失败；已用防抖、单飞、序号、超时、重试、固定错误文案兜底；结果不保证现价。**超时（已落地）**：服务端 `SEARCH_TIMEOUT_MS=3500ms`、客户端 5500ms，无倒挂（backend task-14）。
- **轮询/写竞争与 30 只图表成本（已缓解，余量风险）**：乐观写靠 `epoch`/单飞队列/延后对账保证，实现时必须先写，否则添加后会被旧 `/data` 吞掉新行；backend task-14 已改 quotes-first + 后台补图（并发 ≤3、dedupe、退避）+ gzip，30 只实测 gzip 后 65.4 KiB/响应（高熵数据，原 201.5 KiB），仍略超 60 KiB 目标——属带宽优化余量，不阻塞验收，后续可演进「仅变化/`sparks`/可见子集」（§F.5）。
- **WebKit 焦点差异**：点击 button 不聚焦是 v2 已知坑；`.row-pick` click 内显式 focus；`pointerdown` 不 preventDefault 于 `.row-pick`（只对手柄）。
- **删除/添加失败回滚**是多步 UI 变更，测试需覆盖「事件中途最新意图」：规范要求整链失败回滚到 `committedItems` 并 toast，不留半态。
- **旧文档/测试/README**：v2 `DESIGN.md`、260 几何测试、`preview*.png` 与 README 的 260 描述由 implementer/lead 在合入时替换或标注历史；本任务只写本文件。
- **已收敛 / 无阻塞项**：lead 已定 ① 搜索形态＝全舞台层（§D 按此写）；② 列头排序 v3 不做（v3.1 再议）；③ 后端两项已落地（backend task-14：quotes-first + 后台补图 + gzip；`SEARCH_TIMEOUT_MS=3500ms`），不改 UI/测试契约，`/data` 默认全量 charts、不加 focus/codes 参数。残余唯一项：30 只高熵数据 gzip 后 65.4 KiB 略超 60 KiB 目标的容量优化（后续演进，不阻塞本轮验收）。

**实现顺序建议（最短路径）**：先按 §B 重写布局与 tokens（删旧三卡/媒体查询）→ §F 数据层（快照校验、epoch、单飞 PUT、行 keyed 原位更新）→ §C 选中/键盘/详情 → §D 搜索层 → §E 编辑/拖拽/删除撤销 → §H a11y 收尾 → 按 §I 逐项验收。
