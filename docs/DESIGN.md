# atoll-astock · 260pt 行情终端设计规范

> 状态：**Ready for implementation / TDD** · Owner：designer（task-1）· 唯一交付物：本文件。  
> 目标视口：**638 × 260 CSS px**；宿主口径：`tab.preferredHeight=320`（NotchShape）→ 48pt tab bar + 260pt page + 12pt notch padding；默认物理刘海窗口 = 320 + 18pt shadow + 4pt screen bleed = **342pt**（Dynamic Island 为 344pt，minimalistic shadow 为 12pt）。

## 0. 范围与原则

- 本文定义 `extensions/atoll-astock/dashboard.html` 的 260pt 专用布局、tokens、交互、状态、可访问性与验收口径；取代同文件中 168/200 时代的紧凑布局。
- 数据契约沿用现有 `index.js` `/data`：`phase`、`updatedAt`、`lastSuccessAt`、`online`、`lastError`、`quotes[]`、`candles[]`、`minute[]`；不新增接口、依赖、构建步骤或外部网络请求。
- **不是补丁**：不给 168pt 继续加压缩规则；在宿主提供的 638×260 真实视口里重新排一次版，卡片与详情都按完整屏高设计。
- 设计方向：**暗场专业行情终端「Obsidian Tape」**——墨蓝玻璃底、近白现价与分时线、暖金交互/均价、严格的红涨绿跌。借鉴专业终端的层级与读图效率，不复制同花顺的品牌、配色或图形资产。

### 0.1 参考拆解：借什么，不借什么

| 专业行情终端的原则 | 本设计的落点 | 明确不做 |
|---|---|---|
| 价格是唯一主角 | 卡片 30px 大现价 + 36px 详情现价，永远大于标题、图例、状态 | 把品牌、hero 或装饰图形放在价格之前 |
| 涨跌语义稳定且不靠颜色 | 红涨绿跌沿用 A 股惯例；`▲/▼/—`、`+/-`、单位与 `aria-label` 同时编码方向 | 用红/绿表示在线、按钮或选中状态；靠颜色区分平盘 |
| 分时图提供全天记忆 | 固定 09:30–15:00 交易时间轴；白线=价格、黄线=均价、量柱、昨收虚线；默认全天，可在卡片切自适应 | 把平滑曲线当装饰、裁掉早盘/尾盘、默认只画已发生部分 |
| 密度高但有呼吸 | 198×176 三卡；8px 基准间距；价格与图之间留 5px，图区内部按 48/12/12 分层 | 全屏小字、6.5–9px 标签、五颜六色描边、把 260pt 填满无留白 |
| 图表是工作区，不是弹窗缩略图 | 详情铺满 638×260，主图绘图区 552×86、成交量 552×18，8 项数据独立成带 | 在遮罩中放一个带 12px 边距、660px 上限的居中卡片 |
| 触感与确定性 | 26px 高分段按钮、28px 方形按钮、明确 press 态、focus ring、无布局跳动；轮询只更新值 | 依赖 hover 才出现的信息、轮询时整卡重建/闪烁 |

**旧实现必须解决的问题（依据现有 `dashboard.html`）**：

- `@media (max-height:200px)` 与 `@media (max-height:240px)` 把价格压到 19px、详情图压到 74px、统计标签压到 6.5px；全部删除。
- 详情是居中的 `detail-card`（`width:min(660px,100%)` + 遮罩 padding），真实 638×260 空间被浪费；改为内容区内全屏层。
- `.spark { min-height:42px }`、固定 `detail-chart:154px`、`H=140/120` 交叉线坐标不一致等历史补丁清除；所有高度由本文预算表给出。
- `role=tablist` 配 `aria-pressed` 语义混用；卡片 `section[role=button]` 自写键盘逻辑；详情无 focus trap、无前/后指数切换、焦点恢复不完整；按新契约实现。

## 1. 视口、网格与精确布局

### 1.1 宿主几何（不可在 CSS 中重复扣除）

| 项目 | 数值 | 说明 |
|---|---:|---|
| `tab.preferredHeight`（NotchShape） | 320pt | Atoll tab bar + page + notch padding |
| 宿主 tab bar | ≈48pt | **不属于 web 页面**；页面 y=0 从 tab bar 下方开始 |
| notch 底部 padding | 12pt | **不属于 web 页面** |
| `webContent.preferredHeight` | 260pt | 页面真实高度 |
| 宿主窗口 | 342pt（默认物理刘海） | 320 shape + 18pt shadow + 4pt screen bleed；Dynamic Island 344pt；阴影由宿主绘制 |
| 页面视口 | **638 × 260** | 所有 `getBoundingClientRect` / 验收以此为准 |
| `.stage` 圆角 | 22px | `overflow:hidden`，与宿主 notch 轮廓贴合；外阴影不加在页面内 |

`html, body { width:100%; height:100%; margin:0; overflow:hidden; background:transparent; }`；`.stage { position:absolute; inset:0; }`。不写 `min-height:260px`、不加 48/12/28pt 的 padding 或 margin。

### 1.2 主页面骨架（638×260）

`.shell`：`box-sizing:border-box; width:100%; height:100%; max-width:760px; margin-inline:auto; padding:8px 12px 10px; display:grid; grid-template-rows:32px minmax(0,1fr) 22px; row-gap:6px;`

| 区域 | x | y | 宽 | 高 | 计算 |
|---|---:|---:|---:|---:|---|
| 顶栏 `header` | 12 | 8 | 614 | 32 | 页面内边距 12px |
| 三卡 `main.grid` | 12 / 220 / 428 | 46 | 198 each | 176 | `614 − 2×10 = 594; 594 ÷ 3 = 198`；x 间隔 10 |
| 底栏 `footer` | 12 | 228 | 614 | 22 | 距卡片 6 |
| 底部留白 | — | 250 | — | 10 | 合计 260 |

纵向验算：`8 + 32 + 6 + 176 + 6 + 22 + 10 = 260`。三卡 x 验算：`12 + 198 + 10 + 198 + 10 + 198 + 12 = 638`。

### 1.3 顶栏（614×32）

- 布局：左 brand 组、右侧 controls 组，`align-items:center; justify-content:space-between; gap:8px; min-width:0;`。
- 左组：24×24 内联 SVG 标记（抽象 K 线/折线，暖金+近白，不用第三方 logo）→ 6px → `<h1>A股</h1>` 15px/20px、700 → 8px → `#modeSub`（`12/18 · 分时` 或 `12/18 · 15M`）11px/16px、500、`--text-2`。初始无数据时显示 `--/-- · 分时`。
- 右组从左到右：
  1. `role=group aria-label="图表类型"`：`分时`、`K线` 两按钮；分段容器高 28px、圆角 9px、边框 1px、`padding:0 2px`、`gap:2px`；内部按钮高 26px、圆角 6px、左右 padding 9px、最小宽 40px、字号 12px/16px、600。激活：`--accent-bg` + `--accent-border` + `--accent-ink`，`aria-pressed=true`。
  2. 间隔 6px，同样式组 `aria-label="卡片时间轴"`：`全天`（默认）、`自适应`。
  3. 间隔 8px：状态胶囊（高 24px、左右 padding 9px、圆角 999、11px/16px、600、6px 状态点 + 6px gap）→ 6px → 时钟（11px/16px、`--text-2`、`font-variant-numeric:tabular-nums`、最小宽 36px、右对齐）。
- 以上总宽约 450px，小于 614px；在 560px 宽度仍不换行。所有控件 `white-space:nowrap; flex:0 0 auto`。
- 不把 market 状态写死为红色：`交易中` 用暖金点 + `交易中` 文案；其他阶段用中性点，全部靠文字区分。

### 1.4 指数卡（198×176；三张等宽）

卡片是可点击的整卡按钮（见 §3.2）。`box-sizing:border-box; width:100%; height:176px; border:1px solid var(--stroke-1); border-radius:14px; padding:10px 12px 11px; overflow:hidden; min-width:0;`（638 视口内由 grid 等分为 **198px**；560–760 宽度随列宽缩放）。内框 = **172×153**（198−2−24；176−2−10−11）。

| 行 | 高度 | 内部规格 |
|---|---:|---|
| 标题行 | 18 | 名称 14px/18px、600、`--text-1`；间隔 6px；代码 10px/14px、500、`--text-3`、`letter-spacing:.04em`；右侧模式徽标 16px 高，10px/14px、600、padding 0 6px、圆角 5px、边框 `--stroke-1`、底色 `rgba(255,255,255,.05)` |
| 间隔 | 3 | — |
| 现价 | 33 | 30px/33px、700、`letter-spacing:-.025em`、`tabular-nums`、方向色；左对齐；不换行 |
| 涨跌行 | 18 | 12px/18px、600：`▲ +3.70` + 6px + 百分比 chip（高 18px、padding 0 6px、圆角 5px、14% 方向底、30% 方向边框）；整体 `white-space:nowrap` |
| 间隔 | 5 | — |
| 迷你图 | 76 | 价格绘图 48px → 2px → 量柱 12px → 2px → 时间轴 12px（`48+2+12+2+12=76`） |

高度验算：`18 + 3 + 33 + 18 + 5 + 76 = 153`。三卡文字均为真实文本，禁止用图片替代；标题行示例：`上证` / `SH · 000001` / `分时`；第二张 `科创50` / `SH · 000688`；第三张 `创业板` / `SZ · 399006`。徽标文案：分时模式 `分时`，K 线模式 `15M`。

**方向与颜色**：以 `quote.pct` 判方向。上涨（>0）现价/点数/百分比文字用 `--up`，`▲` + 正号；下跌（<0）用 `--down`，`▼` + 负号；平盘（=0）用 `--flat`，`—` + `0.00` / `0.00%`；缺失用 `--text-3`、`--`。涨跌幅 chip 只加淡底/淡边，不再换一套颜色。卡片顶部可有一条 1px 方向色发丝高光（opacity .55）作为氛围，不作为唯一编码。

### 1.5 底栏（614×22）

`display:flex; align-items:center; gap:6px; font-size:11px/16px; color:var(--text-3); white-space:nowrap;`
- 左起：4px 中性点 → `腾讯财经` → 分隔点 → `#modeHint`（`实时分时` / `15分钟K线`）→ 分隔点 → `#updated`（`更新于 15:15:37` / `等待数据` / `连接中断 · 显示 15:15:37 数据`）。
- 右侧 `margin-left:auto`：快捷键提示 `1/2 切换 · 点卡片看详情`（10px/14px，`--text-3`）→ 分隔点 → `仅供参考`。
- 分隔点 `aria-hidden=true`。底栏不是滚动区，不换行。

### 1.6 详情全屏层（638×260，覆盖整个内容视口）

`#detail` 置于 `.stage` 内（或与 stage 同尺寸），`position:absolute; inset:0; z-index:20; border-radius:inherit; overflow:hidden;`，**无外边距、无背景露出、无居中 660px 卡片**。背景用 `--overlay` 不透明/近不透明深墨蓝 + 轻微顶光，`backdrop-filter: blur(20px) saturate(115%)`（必须有实色 fallback）。标题/按钮/统计全部在这一层内。

`.detail-shell`：`box-sizing:border-box; width:100%; height:100%; max-width:760px; margin-inline:auto; padding:10px 14px 8px; display:grid; grid-template-rows:50px 136px 44px; row-gap:6px;` → 内框 **610×242**。

| 区域 | x | y | 宽 | 高 | 预算 |
|---|---:|---:|---:|---:|---|
| 详情顶栏 | 14 | 10 | 610 | 50 | 标题/大价格 + 前后/模式/关闭 |
| 图表区 | 14 | 66 | 610 | 136 | 图例 14 + 2 + 主图 86 + 2 + 量 18 + 时间轴 14 |
| 8 项数据带 | 14 | 208 | 610 | 44 | 4 列 × 2 行：20 + 4 + 20 |
| 底部留白 | — | 252 | — | 8 | 合计 **260** |

纵向验算：`10 + 50 + 6 + 136 + 6 + 44 + 8 = 260`。水平：`14 + 610 + 14 = 638`。

#### 1.6.1 详情顶栏（610×50）

`display:flex; align-items:center; gap:8px; min-width:0;` 顺序：
1. 上一个按钮：28×28，圆角 8px，ghost 样式，内联 chevron 14×14；`aria-label="上一个指数：{目标名}"`。
2. 标题块：`<h2 id="detailName">上证</h2>` 16px/20px、700、`--text-1`，单行省略；下方代码（`SH · 000001`）10px/14px、`--text-3`；两行共 34px。
3. 下一个按钮：28×28，与上一个对称；`aria-label="下一个指数：{目标名}"`。
4. 分隔线：1×24，`--stroke-1`，左右各 8px。
5. 报价块（`id="detailQuoteSummary"`）：高度 50px，左对齐两行：现价 36px/36px、700、`letter-spacing:-.025em`、方向色、`tabular-nums`；下方涨跌行 12px/14px、600：`▲ +3.70` + 6px + 百分比 chip（高 14px、padding 0 5px、圆角 4px）。两行合计 50px。
6. `flex:1` 弹性空白。
7. 模式分段组：`分时` / `K线`，28px 高，内部按钮 26px 高，规格同顶栏；`aria-label="图表类型"`。
8. 关闭按钮：28×28，ghost 样式，14px `×` 图标，`aria-label="关闭详情"`。

最大内容宽约 555px < 610px；**不换行**。详情内不显示「全天/自适应」（它只作用于卡片）；详情永远使用固定全天时间轴。

#### 1.6.2 主图区（610×136；552×86 绘图区 + 46px 右侧价格轴）

用内层 grid：`grid-template-columns:minmax(0,1fr) 46px; column-gap:12px; grid-template-rows:14px 2px 86px 2px 18px 14px;` → 638 视口下列宽 `552+12+46=610`，行高 `14+2+86+2+18+14=136`。下表页面坐标均按 638 目标视口给出；窄于 638 时主图/量/轴列随 `1fr` 收缩，右侧 46px 价格轴与 12px gap 不变。

| 槽位 | 页面坐标 (x,y,w,h) | 内容 |
|---|---|---|
| 图例 | 14, 66, 552, 14 | 分时：6px 白点 `价格` + 6px 黄点 `均价` + 8px 虚线样本 `昨收`，11px/14px、`--text-2`，项间 12px。K 线：`15分钟K线` + 红方块 `红涨` + 绿方块 `绿跌` + 虚线 `昨收` |
| 主图 | 14, 82, 552, 86 | 白/黄分时线或 15 分钟 K 线；网格、昨收虚线、最后一笔标记 |
| 右侧价格轴 | 578, 82, 46, 86 | 3 个刻度：上=区间上沿、中=昨收、下=区间下沿；10px/14px、`--text-3`、右对齐、`tabular-nums`；不溢出 46px |
| 成交量 | 14, 170, 552, 18 | 量柱；柱高按最大量归一，最小 1px；不画独立网格 |
| 量标签 | 578, 170, 46, 18 | 右对齐 `成交量`，10px/14px、`--text-3` |
| 时间轴 | 14, 188, 552, 14 | 分时/K 线均为 5 刻度：`09:30` `10:30` `11:30 / 13:00` `14:00` `15:00`，分别对齐 0/25/50/75/100%；10px/14px、`--text-3`；两端贴边对齐（左端 left、右端 right、其余居中） |

**分时固定轴映射（卡片与详情共用）**：

- 交易日分钟 `m`（Asia/Shanghai）：早盘 09:30–11:30 为 570–690，午盘 13:00–15:00 为 780–900。
- 交易分钟索引 `t`：`m <= 690` → `clamp(m - 570, 0, 120)`；否则 → `120 + clamp(m - 780, 0, 120)`。09:30→0，10:30→60，11:30/13:00→120，14:00→180，15:00→240。
- `x = t / 240 × W`（卡片 W=172，详情 W=552）；`固定全天` 永不重排 x。午休压缩为零宽度边界，在 x=50% 画午休分隔虚线。
- 交易中允许用 `updatedAt` 的分钟补一个 `now` 点（沿用现有 `liveMinute`），其他阶段不补。

**K 线 16 槽映射**：

- 固定全天使用 16 个等宽 15 分钟槽：0–7 为 09:30–09:45 … 11:15–11:30，8–15 为 13:00–13:15 … 14:45–15:00。柱中心 `x=(slot+0.5)/16×W`；固定轴刻度仍按 0/25/50/75/100% 对应 09:30、10:30、11:30/13:00、14:00、15:00。
- **数据归一（必须处理）**：现有 `index.js buildCandles()` 会产生 0–8 与 9–17 两个边界桶（11:30、15:00 单独成桶）。推荐直接修正服务端分桶为目标 0–15 槽；若本轮只改前端，则渲染前按 `0–7→0–7、8→7、9–16→8–15、17→15` 合并，合并规则：open 取最早、close 取最晚、high=max、low=min、volume=sum，然后按新 slot 排序。不得把 18 根柱子画在 16 槽轴上。
- K 线上涨（close ≥ open）用 `--up`，下跌（close < open）用 `--down`；实体+影线同色，影线 1px、opacity .9；实体宽卡片 `clamp(3px, step×.38, 5px)`，详情 `clamp(5px, step×.36, 12px)`，圆角 1px；十字星实体至少 2px 高。
- 量柱颜色与对应 K 线方向一致（实体红/绿同色），opacity .72。分时量柱按每分钟累计量差分成单分钟量；第一根相对昨收判方向，其余相对前一点；卡片为保持锐利可把同一方向合并为最多 60 根等宽柱，详情用 1 分钟柱，柱宽≥1px。
- 交易中：K 线最后一根 close 跟随现价，high/low 相应扩展；分时补 now 点。非交易阶段不补。

**纵轴与网格**：

- 统一采用「昨收居中」的对称值域：`half = max(|max−prevClose|, |min−prevClose|, prevClose×.005) × 1.08`，上沿 `prevClose+half`、下沿 `prevClose−half`；分时最大值来自价格序列，K 线来自 high/low。`prevClose` 缺失/≤0 时退化为可见数据 min/max 各留 8% padding。
- 主图横网格：上/下 25%、75% 为 `--grid-line`（1px）；50% 是昨收虚线 `--baseline`（1px dashed，不能与普通网格混淆）。竖网格：25%、75% 为 `--grid-line`；50% 午休线为虚线、稍强。卡片仅保留昨收虚线与 50% 午休/基准线，保持通透。
- 线色：分时价格线 `--price-line`（近白 `#f5f7fa`），卡片 1.5px、详情 1.75px；均价线 `--avg`（`#ffd166`），卡片 1px、详情 1.25px；价格线下方面积用 `--area`（浅钢蓝）从 12% 渐变到 0，不参与涨跌语义。分时末点 4px 实心点 + 6px 外晕（方向色或近白，外晕用于定位）。所有 SVG 线使用 `vector-effect="non-scaling-stroke"`。
- 价格轴刻度 top/mid/bottom 均保留两位小数，使用与绘图相同的 `yForPrice()`；不得出现旧代码 `y=120−…` 与 SVG `H=140` 不一致的错位。

#### 1.6.3 十字线与 tooltip（仅详情）

- 指针只在主图或成交量区域内移动时显示，垂直十字线贯穿 `主图 86 + 2 + 量 18 = 106px`，水平线只贯穿主图；交点圆点 5px；线 `rgba(245,247,250,.55)`，dot 用近白 + 1px 深色描边。
- 分时：按 `x` 吸附最近的分钟点，显示 2 行：`10:30  3628.10  +0.12%` / `均价 3626.50  量 12345 手`；价格涨跌用方向色并带符号，时间加粗。
- K 线：按 `x` 吸附最近的已归一 K 线（午休边界取最近一根），显示 3 行：`10:30  收 3630.10  +0.12%` / `开 3625.95  高 3641.24  低 3620.00` / `量 12345 手`。
- Tooltip：`--surface-raised` 96% 背景、1px `--stroke-2`、8px 圆角、`--shadow-raised`、padding 6px 8px、11px/16px、最大宽 240px、`pointer-events:none`、数字 `tabular-nums`。优先放指针右侧 12px、上方 12px；靠右/靠底自动翻到左侧/上方，始终限制在主图+量区域的 552×106 范围内；用 `Math.max/min` 夹紧。
- 十字线、tooltip 不进入 tab 顺序，`aria-hidden=true`；数据刷新时保留当前吸附比例并重算坐标，不闪烁、不跳到旧数据；切换指数/模式、关闭详情、pointerleave、窗口失焦时隐藏。`?crosshair=0.5` 预览参数继续有效，用于显示 50% 处的十字线。

#### 1.6.4 八项数据带（610×44）

- 语义用 `<dl class="detail-stats">`，4 列 × 2 行：`grid-template-columns:repeat(4,minmax(0,1fr)); column-gap:6px; row-gap:4px;`；单元格 148×20px、圆角 6px、1px 边框 `--stroke-1`、底色 `rgba(255,255,255,.035)`、左右 padding 8px，`display:flex; align-items:center; justify-content:space-between; gap:8px;`。
- `dt` 标签左对齐：10px/14px、`--text-3`；`dd` 数值右对齐：12px/16px、600、`--text-1`、`tabular-nums`、`white-space:nowrap`。
- 顺序固定（行优先）：**今开、昨收、最高、最低 / 成交量、成交额、振幅、时间**。格式：价格两位小数；成交量 `亿手/万手/手`，成交额 `亿/万`，振幅两位小数 + `%`，时间 `HH:mm:ss`（来自 `quote.quoteTime`）；缺失 `--`。沿用现有 formatter 规则，避免单位回归。

## 2. 设计 tokens

### 2.1 颜色与表面

| Token | 值 | 用途 |
|---|---|---|
| `--bg-0` | `#05080d` | 最深底、预览背景、对比度基准 |
| `--bg-1` | `#090f18` | stage 基底 |
| `--bg-2` | `#101a28` | 次级表面 |
| `--surface-solid` | `#111b29` | 卡片不透明 fallback |
| `--surface-card` | `radial-gradient(120% 100% at 15% 0%, var(--trend-glow, rgba(255,255,255,.05)), transparent 62%), linear-gradient(180deg, rgba(25,39,58,.86), rgba(12,21,34,.94))` | 卡片玻璃；顶部合成色≈`#162334`，底部≈`#0c1421` |
| `--surface-raised` | `rgba(10,17,28,.96)` | tooltip、浮层 |
| `--overlay` | `radial-gradient(90% 70% at 82% -10%, rgba(74,104,144,.20), transparent 65%), linear-gradient(180deg, rgba(10,17,28,.985), rgba(5,9,15,.995))` | 详情全屏底 |
| `--stage-bg` | `radial-gradient(120% 90% at 50% -25%, rgba(74,104,144,.18), transparent 60%), linear-gradient(180deg, rgba(14,22,34,.96), rgba(5,9,15,.98))` | 主页面玻璃底 |
| `--stroke-1` | `rgba(196,216,242,.13)` | 卡片/控件/单元格描边 |
| `--stroke-2` | `rgba(196,216,242,.26)` | hover/浮层描边 |
| `--stroke-inset` | `rgba(255,255,255,.08)` | 顶部 inset 高光 |
| `--text-1` | `#f5f7fa` | 主文本、价格线、标题 |
| `--text-2` | `#b7c2d2` | 次要文本、图例、按钮未选中、底栏 |
| `--text-3` | `#8d9bb0` | 三级文本：代码、轴刻度、dt、提示（最小字号 10px） |
| `--text-disabled` | `#66758a` | 仅禁用/非信息占位，不承载数据 |
| `--up` / `--up-bg` / `--up-border` / `--up-glow` | `#ff656a` / `rgba(255,101,106,.14)` / `rgba(255,101,106,.30)` / `rgba(255,101,106,.10)` | 上涨文字、实体、量柱、淡底、发丝光 |
| `--down` / `--down-bg` / `--down-border` / `--down-glow` | `#3bd483` / `rgba(59,212,131,.13)` / `rgba(59,212,131,.28)` / `rgba(59,212,131,.08)` | 下跌文字、实体、量柱、淡底、发丝光 |
| `--flat` / `--flat-bg` / `--flat-border` | `#a6b2c3` / `rgba(166,178,195,.12)` / `rgba(166,178,195,.24)` | 平盘 |
| `--avg` | `#ffd166` | 分时均价线（黄） |
| `--price-line` | `#f5f7fa` | 价格线/末点（白） |
| `--area` | `rgba(138,180,232,.12)` → transparent | 价格线下方面积（钢蓝，非方向色） |
| `--accent` / `--accent-bg` / `--accent-border` / `--accent-ink` | `#ffc857` / `rgba(255,200,87,.16)` / `rgba(255,200,87,.36)` / `#fff2d6` | 暖金交互强调：交易中状态点、激活分段、焦点外晕；**不表示涨跌** |
| `--focus` | `#f2f6ff` | 2px focus-visible 描边 |
| `--grid-line` | `rgba(196,216,242,.08)` | 图表网格（装饰） |
| `--baseline` | `rgba(196,216,242,.42)` | 昨收水平虚线/午休竖虚线 |
| `--shadow-card` | `0 6px 18px rgba(0,0,0,.22), inset 0 1px 0 var(--stroke-inset)` | 卡片 |
| `--shadow-raised` | `0 10px 26px rgba(0,0,0,.44), inset 0 1px 0 rgba(255,255,255,.08)` | tooltip/浮层 |

**对比度目标（以合成后的卡片最亮处 `#162334` 与详情 `#0a111c` 计算，WebAIM 公式）**：

| 文本/线条 | 卡片最亮处 | 详情底 | 要求 |
|---|---:|---:|---|
| `--text-1 #f5f7fa` | 14.78:1 | 17.63:1 | 主文本 ≥ 12:1 ✓ |
| `--text-2 #b7c2d2` | 8.81:1 | 10.51:1 | 次要文本 ≥ 4.5:1 ✓ |
| `--text-3 #8d9bb0`（≥10px） | 5.62:1 | 6.71:1 | 三级标签也必须 ≥ 4.5:1 ✓ |
| `--up #ff656a` | 5.53:1 | 6.60:1 | 方向色文字 ≥ 4.5:1 ✓；涨跌 chip 内文字最差 4.61:1 ✓ |
| `--down #3bd483` | 8.26:1 | 9.85:1 | ≥ 4.5:1 ✓ |
| `--flat #a6b2c3` | 7.38:1 | 8.81:1 | ≥ 4.5:1 ✓ |
| `--avg #ffd166` / `--accent #ffc857` | 11.00 / 10.31 | 13.12 / 12.30 | 线条/图形 ≥ 3:1 ✓ |
| `--focus #f2f6ff` | 14.65:1 | 17.48:1 | 焦点指示 ≥ 3:1 ✓ |

不把关键数据放在 `--text-disabled` 或仅装饰性的 grid 线上。半透明玻璃下必须保留以上实色 fallback，确保 `backdrop-filter` 不可用时对比度不下降。

### 2.2 字体与字号阶梯

- 字体栈：`-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", Arial, sans-serif`。**仅系统字体，无外链/webfont**。
- 全局 `font-variant-numeric: tabular-nums lining-nums; font-feature-settings:"tnum" 1; -webkit-font-smoothing:antialiased; text-rendering:optimizeLegibility;`。所有数字、时间、百分比、价格必须继承 tabular-nums，禁止比例数字造成跳动。
- 字号（px/行高 px）：

| Token | 字号/行高 | 字重 | 用途 |
|---|---|---:|---|
| `--fs-card-title` | 14/18 | 600 | 卡片名称 |
| `--fs-card-price` | 30/33 | 700 | 卡片现价，`letter-spacing:-.025em` |
| `--fs-detail-title` | 16/20 | 700 | 详情名称 |
| `--fs-detail-price` | 36/36 | 700 | 详情现价，`letter-spacing:-.025em` |
| `--fs-brand` | 15/20 | 700 | 顶栏 A股 |
| `--fs-body` | 12/16 | 600（数值）/500（标签） | 涨跌、控件、dd 数值 |
| `--fs-meta` | 11/16 | 500–600 | 图例、状态、时钟、底栏、快捷键提示 |
| `--fs-micro` | 10/14 | 500–600 | 代码、徽标、轴刻度、dt、分隔提示；**全站最小字号，不再出现 6.5–9px** |

- 中文标签字距 `0`，代码 `letter-spacing:.04em`；价格负字距仅用于大数字。禁止 `text-transform:uppercase` 破坏交易所代码。

### 2.3 间距、圆角、层级、玻璃

- 间距阶梯：`2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 24`（px）；所有布局数值来自 §1 表格，不引入随机像素。
- 圆角：stage `22px`（与宿主轮廓贴合）、卡片 `14px`、分段外框 `9px`、分段按钮/图标按钮/tooltip `8px`（按钮内 active 圆角 6px）、chip `5px`（卡片）/`4px`（详情）、数据格 `6px`、状态胶囊 `999px`。
- 层级：`z-index` 仅 0（stage 内容）、20（详情层）；tooltip/十字线在图表内部不高于详情层。不要用 z-index 叠出多个浮层。
- 玻璃质感：`.stage` 与 `.detail` 用 `backdrop-filter: blur(18px/20px) saturate(125%/115%)` + `-webkit-backdrop-filter`，只用 1px 冷色描边 + 顶部 inset 高光 + 很淡的左上方向色晕；不加噪点贴图、彩色霓虹外发光、渐变文字。宿主负责底部外阴影（标准 18pt / minimalistic 12pt）；页面只保留 stage 内高光，不再画 `0 12px 32px` 的外阴影。

### 2.4 动效 tokens

| Token | 值 | 用法 |
|---|---|---|
| `--dur-press` | 80ms | 按钮/卡片 `:active` scale |
| `--dur-fast` | 120ms | 分段切换颜色、图表模式淡入、hover 边框 |
| `--dur-base` | 160ms | 卡片 hover 抬升/阴影、按钮 hover |
| `--dur-panel` | 180ms | 详情全屏纯 opacity 淡入；退出同步隐藏以优先保证焦点恢复与无残影 |
| `--dur-pulse` | 2400ms | 交易中状态点 opacity 1→.55→1（仅装饰） |
| `--dur-skeleton` | 1400ms | skeleton 平移 shimmer |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | 入 |

- 只动画 `transform / opacity / background-color / border-color / color / box-shadow`，不动画布局尺寸、字体、图表路径 `d`；**数据轮询与价格刷新永不做过渡或闪烁**（不加 tick flash、不整卡 opacity 闪动）。
- 卡片 hover（仅 `@media (hover:hover)`）：`translateY(-1px)` + 边框 `--stroke-2` + `--shadow-raised`；`:active`：`translateY(0) scale(.995)`，80ms；不产生布局位移。
- 详情进入：纯 opacity 0→1，180ms（不做 translateY，避免打开时几何位移）；退出同步隐藏；`prefers-reduced-motion` 下立即完成（见 §5）。

## 3. 组件交互契约

### 3.1 控件清单

| 位置 | 可见文本/图标 | 语义与 ARIA | 行为 |
|---|---|---|---|
| 顶栏 | `分时` | `<button aria-pressed="true|false" aria-keyshortcuts="1">`，外层 `role=group aria-label="图表类型"` | 切到分时；状态保存到 `atoll-astock-mode` |
| 顶栏 | `K线` | 同上，`aria-keyshortcuts="2"` | 切到 15 分钟 K 线 |
| 顶栏 | `全天` | `<button aria-pressed>`，外层 `role=group aria-label="卡片时间轴"` | 卡片固定全天轴（默认）；保存 `atoll-astock-scale=fixed` |
| 顶栏 | `自适应` | 同上 | 仅卡片把已有数据铺满宽度；保存 `fit` |
| 主区 | 三张指数卡（整卡） | 原生 `<button type="button" class="card" aria-haspopup="dialog" aria-label="查看上证详情，现价 …，上涨 …，涨幅 …">` | 打开对应详情；Enter/Space 原生触发；无数据时 `disabled` |
| 详情顶栏 | `‹` / `›` 图标 | `aria-label="上一个指数：{目标}"` / `"下一个指数：{目标}"`，`aria-keyshortcuts="ArrowLeft"` / `"ArrowRight"` | 循环切换 上证 ↔ 科创50 ↔ 创业板 |
| 详情顶栏 | `分时` / `K线` | 同顶栏模式按钮 | 切换详情与全部卡片的模式 |
| 详情顶栏 | `×` | `aria-label="关闭详情"`，`aria-keyshortcuts="Escape"` | 关闭详情并恢复焦点 |

没有隐藏的 hover-only 操作；所有操作均可 pointer + keyboard 到达。按钮使用 `touch-action:manipulation`；分段内按钮 26px 高、≥40px 宽，方形图标按钮 28×28px（满足 WCAG 2.2 AA 24×24 最小目标）。

### 3.2 卡片状态

- 默认：玻璃卡片 + 方向色 + 1px 描边；整卡可点。
- hover：仅 hover-capable 设备抬升 1px、描边变亮、阴影加深；不改变字号/布局。
- focus-visible：`outline:2px solid var(--focus); outline-offset:2px;`（gap 10px 内不会撞邻卡；左/右留白 12px 足够）。
- active：按下立即 `translateY(0) scale(.995)`，80ms；抬手回位。
- disabled/无行情：`disabled` 属性，不进入 Tab 顺序；保留 `--` 与空状态，不打开空详情。
- 轮询更新不重建卡片按钮本体，不改变焦点/滚动；只更新文本、方向 class/token、SVG 图形。保持 DOM 节点身份（可用 keyed map）。

### 3.3 详情打开、前后切换、关闭与焦点

1. **打开**：点击卡片（或 `?detail=sh000001` 首次数据到达后）→ 记录 `selectedCode` 与 `lastCard`；给 `.shell` 设 `inert` 并 `aria-hidden="true"`；移除 `#detail` 的 `hidden`，设置 `aria-modal="true"`；`document.body` 无需滚动锁定（页面本来不滚）。
2. **初始焦点**：`#detail`（`role=dialog tabindex=-1`）获得焦点，读屏先读 dialog 名称/描述；不自动聚焦第一个按钮以免无视觉上下文。容器自身 `outline:none` 仅限程序化聚焦，按钮仍必须有清晰 focus-visible。
3. **Tab 顺序**：只在详情内循环：`上一个 → 下一个 → 分时 → K线 → 关闭 → 上一个`（Shift+Tab 反向）。详情内没有其它可聚焦元素；tooltip/图表不可 Tab。Tab/Shift+Tab 在边界 wrap，实现 focus trap；若当前 activeElement 不在 trap 列表则拉回第一个。
4. **前后指数**：`←/→`（详情打开时）或点击 `‹/›`；顺序循环 `[sh000001, sh000688, sz399006]`，边界回绕。切换时：更新标题/代码/大价格/涨跌/图/统计、隐藏旧十字线、清理 old slot 状态；焦点保持在当前按钮（键盘切换时保持在当前焦点或 dialog，不跳走）；用 `#liveAnnouncer`（`role=status aria-live=polite aria-atomic=true`，视觉隐藏）播报 `已切换到 科创50，现价 1343.90，上涨 0.28%`。
5. **关闭**：`Esc` 或 `×`。退出同步隐藏（reduced-motion 立即）；移除 inert 与 shell 的 `aria-hidden`；`#detail` 设 `hidden`；`selectedCode=null`；隐藏十字线；焦点恢复到 `lastCard`（若通过 `?detail` 打开且无 lastCard，回退到同 code 的卡片，再回退到顶栏第一个模式按钮），`focus({preventScroll:true})`。
6. **不关闭**：点击图表/数据带/标题不关闭；全屏层没有可点击的“外部背景”，因此不实现 backdrop 点击关闭，避免读图时误触。

### 3.4 键盘契约

| 按键 | 何时生效 | 行为 |
|---|---|---|
| `1` / `2` | 主页面或详情打开，焦点不在可编辑控件，且无 Meta/Ctrl/Alt | 切分时 / K 线；与点击按钮完全一致，保留焦点 |
| `ArrowLeft` / `ArrowRight` | 仅详情打开 | 上一个 / 下一个指数；`preventDefault()`，循环 |
| `Escape` | 仅详情打开 | 关闭并恢复焦点；未打开时无副作用 |
| `Tab` / `Shift+Tab` | 详情打开 | 在详情控件内循环，不逃到背景 |
| `Enter` / `Space` | 聚焦按钮/卡片时 | 浏览器原生激活；卡片/按钮不使用自定义 Space 滚动 |

快捷键忽略 `event.metaKey || event.ctrlKey || event.altKey`，以及 `input/textarea/select/[contenteditable]` 目标。`1/2` 在详情打开时同样更新全部三张卡片模式、详情按钮 aria-pressed、图例、统计；关闭后主页面状态一致。

### 3.5 模式、时间轴与持久化

- 默认：`line`（分时）+ `fixed`（全天）。`localStorage` 键保持 `atoll-astock-mode`（`line|candle`）、`atoll-astock-scale`（`fixed|fit`），读写包 try/catch。URL 参数优先级保持：`?mode=line|candle`、`?scale=fixed|fit`、`?detail=sh000001`、`?crosshair=0.5`、`?preview=1`（测试/预览钩子必须保留）。
- 切换模式：三卡徽标 `分时 ↔ 15M`；`#modeSub` 保持 `MM/DD · 分时` 或 `MM/DD · 15M`；`#modeHint` 更新为 `实时分时` / `15分钟K线`；图例切换；全部卡片和详情（若开）重绘；`aria-pressed` 同步；图表切换用 120ms 只淡入新图（不允许 opacity 中间态闪烁或高度变化），reduced-motion 立即。
- 切换「全天/自适应」：**仅影响卡片**。更新 `aria-pressed`，重排三卡 x 映射与轴标签；原地更新，无重建、无高度变化；详情保持固定全天轴；若详情打开，该控件被 `inert` 不可用，关闭后沿用新状态。
- 卡片自适应轴：分时 `x=(i/(n−1))×W`（n>1，否则 0），量柱同 x；K 线按归一后的 16 根顺序 `x=(i+.5)/n×W`。轴显示 2 个真实时间标签：左=首个可见数据时间、右=最后可见数据时间（K 线取首根开盘时刻/末根收盘时刻，如 09:30 / 15:00）；中间不强行标固定刻度。固定模式仍用 §1 的 3 个标签。

### 3.6 数据更新、格式化与稳定性

- `/data` 每 3s 轮询（现有 `poll`）；`cache:"no-store"`；不重载 WebView、不重新渲染骨架、不卸载/重建卡片或详情。文本用 `textContent` 更新；SVG 只更新路径 `d`/属性或稳定的图形层；不把远端字符串拼进 `innerHTML`。
- 刷新时若值未变则不写 DOM；若变则一帧内只提交一次；保留焦点、十字线比例/位置、当前 mode/scale/selectedCode；详情不闪烁、不滚动、不跳回顶部。旧的 `renderCard`/`renderDetail` 每次整块 `innerHTML=` 的做法不得沿用。
- 数字格式（与现有 formatter 单位一致）：价格/点数/昨收/开高低 `toFixed(2)`；涨跌幅两位小数、>0 加 `+`、平盘 `0.00%`；涨跌点数 >0 加 `+`；成交量 `≥1e8 → 亿手`、`≥1e4 → 万手`、否则 `手`；成交额 `≥1e4 → 亿`（源字段为万元）否则 `万`；振幅两位小数 + `%`；缺失/非有限值统一 `--`，不得显示 `NaN`。
- 时间统一按 **Asia/Shanghai** 理解与格式化：`updatedAt` 毫秒时间戳；`#clock` 显示 `HH:mm`；`#updated` 显示 `更新于 HH:mm:ss`；`quote.quoteTime`（`YYYYMMDDHHmmss`）→ `HH:mm:ss`；`#modeSub` 日期 `MM/DD` 取自 `updatedAt`。行情阶段只信 `data.phase`，不要用浏览器本地时区自行推导。
- 表格数据（tooltip 也用）：`minute[i]` = `[HHmm, price, cumulativeVolume]`；`candles[i]` = `{slot, open, high, low, close, volume}`；`quotes[]` 字段沿用 `code,name,label,price,previousClose,open,high,low,volume,amount,amplitude,change,pct,quoteTime`。

## 4. 状态与反馈

状态由现有 `phase` 与请求状态驱动；状态徽标 `#market` 使用 `role="status" aria-live="polite" aria-atomic="true"`，只在阶段文字/切换发生时播报，不随每次轮询播报。

| 状态 | 触发 / 文案 | 视觉与行为 |
|---|---|---|
| 初始加载 | 启动到首个 `/data` 返回；pill `加载中`；clock `--:--`；footer `等待数据` | 三张卡立即占据最终 198×176 位置，显示静态尺寸 skeleton；`main aria-busy="true"`；卡片 `disabled`；隐藏 live region 写 `正在加载行情`。不显示可点击空卡、不出现布局偏移。 |
| 交易中 | `phase === "交易中"`；pill `交易中` | 暖金 6px 状态点 + 2.4s 脉冲，pill 用 `--accent-bg/--accent-border` + `--text-1`；时钟与 `更新于` 跟随后端刷新；分时补 now、K 线末根跟随现价；不闪价格。 |
| 午间休市 | `phase === "午间休市"`；pill `午间休市` | 中性 pill/点，无脉冲；不补 now 点；固定全天轴仍显示下午空区与午休线；保留上午数据与最后更新时间。 |
| 已收盘 | `phase === "已收盘"`；pill `已收盘` | 中性 pill/点；固定全天完整显示；不补 now；无“交易中”动效。 |
| 未开盘 / 休市 | `phase === "未开盘"` 或 `"休市"`；pill 原文 | 中性；无脉冲；无分时数据时图内提示 `等待 09:30 开盘`（未开盘）或 `休市 · 暂无分时数据`（休市）；已有行情则正常显示，不伪造曲线。 |
| 空数据 | `/data` 正常返回但无有效 quote，或某指数缺字段；pill `暂无数据`（全部为空时）；footer `等待数据` | 单指数：该卡价格/涨跌显示 `--`，图内用 `--text-3` 居中 `暂无数据`/`暂无分时数据`/`暂无K线数据`，该卡 `disabled`；其它卡照常。全部为空：三卡同规格空态 + 顶栏 `暂无数据`，不整页空白。 |
| 断线（有旧数据） | 任一次 `fetch`/JSON 失败或 `!response.ok`；pill `离线` | **不清空旧数据、不回 skeleton**；保留最后一次价格/图/统计；状态点停止脉冲；footer `连接中断 · 显示 {HH:mm:ss} 数据`（时间冻结在最后成功 `updatedAt`）；继续每 3s 重试，恢复后下一帧原位更新、pill 回到 phase，无刷新闪动。 |
| 断线（首次即失败，无旧数据） | 首个请求失败且 state 无数据 | 状态 `离线`；skeleton 换成三卡空态文案 `暂时无法获取行情`，footer `连接中断 · 正在重试`；卡片 disabled；定时重试，成功后原位进入正常状态。 |
| 单指数图形缺失 | quote 有效但 `minute[i]` / `candles[i]` 为空 | 卡片价格/涨跌照常；该迷你图在绘图区显示 `暂无分时数据` / `暂无K线数据`，仍保留固定轴刻度；详情可打开，主图区同样显示空态、量区为空，stats 仍显示 quote 八项（缺失 `--`）。 |

**Skeleton 规格**：卡片内保留真实 172×153 布局；header 位置放 56×12、48×13、30×16 圆角 4 色块；价格 124×28 圆角 6；涨跌 86×14 圆角 4；图区 172×76 圆角 8（内含 1px 40% 高度基线，并保留固定轴小字）。色块用 `linear-gradient(100deg, rgba(255,255,255,.04) 20%, rgba(255,255,255,.09) 40%, rgba(255,255,255,.04) 60%)`、`background-size:200% 100%`、1.4s 线性循环。`prefers-reduced-motion` 下停止 shimmer，只显示静态色块。

## 5. 可访问性

- 文档：`lang="zh-CN"`、`color-scheme: dark`、`<title>A股 · 实时</title>`；顶栏 `A股` 用 `<h1>`，详情指数名用 `<h2>`。
- 键盘可达：所有交互为原生 `<button>`；卡片为整卡 `<button>`（内部仅 `span`/SVG，样式设为块级；无嵌套 interactive）；图标按钮有 `aria-label`；分段用 `role=group` + `aria-pressed`，不再用 `role=tablist`。
- 对话框：`#detail` 自身 `role="dialog" aria-modal="true" aria-labelledby="detailName" aria-describedby="detailQuoteSummary" tabindex="-1"`；关闭时用 `hidden`（并保持 `aria-hidden="true"` 不放在已聚焦祖先上）；打开时背景 `.shell` `inert` + `aria-hidden="true"`；focus trap 与关闭后焦点恢复见 §3.3。
- 播报：`#market` 阶段变化 polite；`#liveAnnouncer` 只播报详情切换指数和关键动作；价格每次 3s 更新不播报。
- 图表：主图 `role="img"`，生成包含指数名、模式、时间范围和现价涨跌的 `aria-label`（例：`上证分时图，09:30 至 15:00，现价 3619.74，上涨 0.10%`）；内部 SVG `aria-hidden="true" focusable="false"`；十字线/tooltip `aria-hidden="true"`；八项数值在 `<dl>` 中可读。
- 颜色不是唯一编码：`▲/▼/—` + 正负号 + `%`/点数 + aria-label 的 `上涨/下跌/平盘` + 状态文字；均价线有 `均价` 图例、量柱有 `成交量` 标签；不给选中态用红绿。
- `prefers-reduced-motion: reduce`：禁用 shimmer、状态点脉冲、卡片 hover 位移/缩放、按钮按压缩放、详情进入淡入；所有 transition/animation 设为 ≤0.01ms 或 `none`，面板直接显隐；不改变信息完整性。实现为显式覆盖，不只依赖 `*`。
- Focus-visible 必须存在：`outline:2px solid var(--focus); outline-offset:2px;` 且不被 `overflow:hidden` 裁掉（卡片 gap≥10、页边距≥12）；禁止 `outline:none` 后没有等价可见 ring。
- 文字可读性：所有可见文字 ≥10px（图表刻度/代码=10px；底栏=11px；正文/按钮=12px）；不将对比度依赖玻璃透明度浮动，保留不透明 fallback。

## 6. 响应式约束与清理清单

### 6.1 尺寸范围

- **高度**：唯一目标 260px；不写任何按高度切换的媒体查询或 JS 分支；不强制 `min-height` 撑开内容。宿主给 260 时预算必须精确成立。
- **宽度**：目标 638px；支持 `560–760px` 的连续宽度：`grid-template-columns:repeat(3,minmax(0,1fr))`，卡片宽度随容器等分（560 时约 172px，760 时约 238.67px），间距固定 10px，左右 padding 固定 12px；详情主图列 `minmax(0,1fr)`，`610→532` 时图区由 552px 缩到 474px（列宽 = 1fr + 46px + 12px gap）。内容 `max-width:760px; margin-inline:auto`。560 以下不承诺可用（宿主不得投递）；任何尺寸不得出现横向滚动条：`document.documentElement.scrollWidth === window.innerWidth`，`body`/`.stage` `overflow:hidden`，字符串不撑破。
- 在 560 和 760 宽度做 smoke：三卡不换行、卡片右侧不溢出、tooltip 仍夹在绘图区内；不增加新的宽度断点去隐藏控件或压缩 6px 字号。
- 字号与高度不随宽度变化；只有列宽/图宽自适应。字体缩放 100%；禁止 `transform:scale()` 缩整页。

### 6.2 从 `dashboard.html` 删除（实现时逐项勾掉）

1. `@media (max-height: 200px) { … }` 与 `@media (max-height: 240px) { … }` 整块删除；不得以换名/等价值回潮。
2. `.spark { min-height:42px }`、任何用 `min-height` 强制页面/卡片/图表撑高的规则；`detail-card` 的 `max-height:100%` 居中弹窗布局；`detail-chart{height:154px}` 与压缩版 `height:74px`。
3. `detail { position:fixed; padding:12px; background:rgba(0,0,0,.48); }` + `detail-card { width:min(660px,100%) }` 的居中卡片结构；改为全屏层（§1.6）。
4. 6.5/7/7.5/8/8.5/9px 的旧字号与 1px 细弱焦点框；按 §2.2/§5 升级。
5. `role=tablist` 与 `aria-pressed` 混用；改用 `role=group` + `aria-pressed`（或完整 tabs 语义，但本规范不采用）。
6. 旧 `renderCard`/`renderDetail` 每次轮询整块 `innerHTML=`；旧交叉线坐标与 viewBox 不一致（`H=140` 与写死 `120`）；按 §1.6.2/§3.6 统一映射与增量更新。
7. README/package/ROADMAP 中旧的 168/200/228 内容几何叙述与预览图属于发布文档更新项，不能带进新的 UI 文案/注释/验收；实现合入时请由负责文档的成员同步更新。

允许保留的 `min-height:0` 只用于 grid/flex 子项（如 `.grid`, `.card`, `.chart` 的 `display:grid` 子项）以允许收缩，不是给页面/卡片设强制最小高度。

## 7. 验收清单（测试 / 评审）

以下均在 **638×260** 的页面视口（宿主默认物理刘海 342pt window：320 shape + 18 shadow + 4 screen bleed；48 tab bar、12 notch padding 已由宿主处理）检查；测试用真实 `/data` 或固定 JSON stub 均可。

### 7.1 静态与卫生（必须全过）

- [ ] 代码中不存在 `@media (max-height: 200px)`、`@media (max-height: 240px)`，也不存在任何按高度切换布局的媒体查询；不存在 `min-height` 强制页面/卡片/图区撑高的规则（`min-height:0` 允许）。
- [ ] 无外链字体、外链脚本、外链样式、远程图片、`@import`、`url(http…)`；页面资源/数据只请求本机 `/data`（及既有本地预览参数处理）；不新增 npm 依赖。
- [ ] `dashboard.html` 中无任何 6.5–9px 字号；最小字号 10px。
- [ ] 所有滚动容器均不产生横向溢出：在 638、560、760 宽度下 `document.documentElement.scrollWidth === innerWidth`、`body.scrollWidth === innerWidth`；`.stage` 内无被裁掉的焦点环/按钮。
- [ ] 初始加载、多次轮询、切换模式/轴、打开/切换/关闭详情、离线重试全过程 **0 console error、0 unhandled rejection**。
- [ ] 无 `innerHTML` 写入行情接口字符串；所有动态文本经 `textContent`（或安全文本节点）。

### 7.2 几何与视觉（`getBoundingClientRect()` 断言，容差 ±0.5px）

- [ ] `.stage` = 638×260，圆角 22px；页面无纵向滚动。
- [ ] 顶栏 = x12,y8,614×32；三卡 = 198×176，分别 x=12/220/428、y=46；底栏 = x12,y228,614×22。
- [ ] 卡片内部存在真实文本与 SVG：名称 14px、现价字号 30px/行高 33px、涨跌行 18px 高、迷你图总高 76px（绘图 48 + 量 12 + 轴 12 + 间距 4）；三卡主题一致、无压缩模式。
- [ ] 详情打开后覆盖整个 638×260，无外部遮罩缝隙；顶栏 610×50 (x14,y10)、图表区 610×136 (x14,y66)、数据带 610×44 (x14,y208)；四边内容均可见，无裁切。
- [ ] 详情绘图区 552×86、成交量 552×18、时间轴 552×14、右侧价格轴 46×86；8 个数据格 148×20，4×2 排布且不换行、不溢出。
- [ ] 固定全天分时：首点 x≈14（左端）、午休在 x≈290（50%）、尾盘/15:00 在 x≈566（右端）；午休处有分隔线/虚线；时间轴包含 `09:30`、`10:30`、`11:30 / 13:00`、`14:00`、`15:00`（卡片固定轴为三项 `09:30`、`11:30/13:00`、`15:00`）。
- [ ] 固定 K 线：16 根归一槽位，午休边界位于 50%，不出现 18 根临时边界柱挤进 16 槽；K 线/价格轴/量柱/时间轴对齐；详情始终全天，不受卡片「自适应」影响。
- [ ] 卡片 hover 不引起布局位移；active/focus 环完整可见；无动画时所有数值也完整可读。

### 7.3 必须存在的可见文本、控件与语义

- [ ] 顶栏可见：`A股`、日期+模式（如 `12/18 · 分时`）、`分时`、`K线`、`全天`、`自适应`、阶段胶囊（`交易中`/`午间休市`/`已收盘` 等）与 `HH:mm` 时钟；4 个顶栏按钮为原生 button，模式/轴各成 `role=group`，均有 `aria-pressed`。
- [ ] 三张卡可见：`上证` + `SH · 000001`、`科创50` + `SH · 000688`、`创业板` + `SZ · 399006`；各自包含大现价（两位小数）、带方向符号的涨跌点数、带 `%` 的涨跌幅、模式徽标（`分时`/`15M`）、迷你白/黄分时图或 K 线、量柱、轴刻度；整卡是带 `aria-haspopup="dialog"` 的 button。
- [ ] 底栏可见：`腾讯财经`、`实时分时` 或 `15分钟K线`、`更新于 HH:mm:ss`（或等待/离线状态文案）、快捷键提示、`仅供参考`。
- [ ] 详情可见：指数名（h2）、代码、36px 大现价、带符号点数与百分比 chip、`分时`/`K线` 两个模式按钮、`×` 关闭、上一个/下一个指数按钮、图例（分时含 `价格`/`均价`/`昨收`；K 线含 `红涨`/`绿跌`/`昨收`）、5 个时间刻度、右侧 3 个价格刻度、成交量区、下方 8 项 `今开 / 昨收 / 最高 / 最低 / 成交量 / 成交额 / 振幅 / 时间`。
- [ ] 上涨显示红色 + `▲` + `+`；下跌显示绿色 + `▼` + `-`；平盘为中性 + `—` + `0.00` / `0.00%`；不得只靠颜色区分（DOM/ARIA 有方向文字或符号）。
- [ ] `role=dialog` 位于真正全屏层上，`aria-modal=true`、`aria-labelledby` 指向 `#detailName`、`aria-describedby` 指向报价摘要；关闭时 `hidden`，打开时背景 `.shell` 为 `inert` 且 `aria-hidden=true`。
- [ ] `#market` 为 `role=status aria-live=polite`；存在 `#liveAnnouncer`（`aria-live=polite`）用于指数切换播报，但轮询价格更新不播报。
- [ ] 主图/详情图有 `role=img` + 动态 `aria-label`；内部装饰 SVG/tooltip/十字线 `aria-hidden=true`；八项数据为 `<dl>/<dt>/<dd>`。
- [ ] 无数据时对应卡片 `disabled`、`aria-label` 含“暂无行情”；有 quote 仅缺图时给出对应 `暂无分时数据` / `暂无K线数据`，绝不画假平线。

### 7.4 交互与键盘（逐项实测）

- [ ] 点击三张卡任一位置打开对应详情；点击 `×` 或按 `Esc` 关闭；关闭后焦点回到刚才的卡片（`?detail=` 且无来源时回到同 code 卡片/首个模式按钮）。
- [ ] 详情打开后 `Tab` 只在 `上一个 → 下一个 → 分时 → K线 → 关闭` 之间循环，`Shift+Tab` 反向，不逃到页面背景；`document.activeElement` 始终在 `[role=dialog]` 内。
- [ ] 详情内 `←/→` 与点击前后按钮按 `上证 → 科创50 → 创业板 → 上证` 循环；标题/价格/涨跌/图/统计同步更新，`#liveAnnouncer` 文案更新，焦点不丢失。
- [ ] `1` / `2` 在主页面与详情内均切分时/K线；按钮 `aria-pressed`、徽标（`分时`/`15M`）、`#modeSub`、`#modeHint`、图例全部同步；刷新后 `localStorage` 保持；带 Meta/Ctrl/Alt 时不触发。
- [ ] 点击「全天/自适应」只重排三张卡的 x 映射与轴标签，卡片高度/文本不变；详情打开时保持固定全天轴，关闭详情后卡片保持所选轴；`aria-pressed` 与 localStorage 同步。
- [ ] `?mode=candle&scale=fit&detail=sh000688&crosshair=0.5&preview=1` 能直接进入对应状态并显示 50% 十字线（原有预览/调试钩子未破坏）。
- [ ] hover/focus/active 态在键盘 Tab 与鼠标下均可复现；focus ring 清晰、未被 overflow 裁掉；没有 hover-only 信息。

### 7.5 图表、十字线与 tooltip

- [ ] 分时白线（近白 #f5f7fa）+ 黄均价线 (#ffd166) 同时可见；K 线红涨绿跌，实体/影线/量柱颜色与方向一致；昨收虚线与午休竖线可辨。
- [ ] 详情 pointermove：显示贯穿主图+量区的竖线、主图横线、交点圆点；分时 tooltip 含时间/价格/涨跌幅（及均价/量），K 线 tooltip 含时间/开高低收/涨跌/量；tooltip 靠边自动翻转并始终在 552×106 区域内，不挡标题与统计。
- [ ] 十字线 y 坐标与主图实际点位一致（使用同一映射函数；无旧版 140/120 错位）；轮询刷新时保持当前 x 比例重算，不丢失、不闪；pointerleave/切换指数/切换模式/关闭详情后隐藏。
- [ ] 固定轴在 09:30 前无数据时左侧留空，在午休时下午区域留空，在盘中只画到当前点而不把已有数据拉伸到全宽；切到自适应才铺满宽度；K 线量柱与分时量柱高度归一正确，零量不画柱。

### 7.6 状态与性能/无障碍回归

- [ ] 首次加载：三卡 skeleton 尺寸与最终卡一致（无 CLS/布局跳动），`main aria-busy=true`，状态 `加载中`；首包返回后原地替换，无整页重载。
- [ ] 模拟 `phase=交易中`：状态点脉冲、时间/更新文案正确、分时补 now、K 线末根随现价更新。模拟 `午间休市`/`已收盘`/`未开盘`/`休市`：无脉冲、无补点、时间轴仍完整，空数据文案符合阶段。
- [ ] 请求失败（含首次失败与已有数据后的失败）：已有数据时保留旧值 + `离线` + footer 冻结时间；首次失败显示 `暂时无法获取行情` + `正在重试`；恢复后不刷新页面即回到正常态。期间 0 console error。
- [ ] 轮询连续 3 次以上：卡片和详情 DOM 身份稳定、无闪烁/跳动、焦点不丢、十字线不消失/不跳位、图表无重复叠加；相同数据不产生无意义动画。
- [ ] 在系统 `prefers-reduced-motion: reduce` 下：无 shimmer 位移、无脉冲、无 hover 位移/缩放、详情无位移动画，所有信息仍完整呈现；键盘 focus-visible 仍清晰。
- [ ] 对比度抽检满足 §2.1 表格：正文/次要 ≥4.5:1，主文本目标 ≥12:1；`--text-1/2/3/up/down/flat` 按合成最亮卡底计算均达标；不把数据放入 disabled 色。
- [ ] axe/人工检查无“按钮无名称”“dialog 无名称/缺 aria-modal”“焦点逃出 modal”“颜色唯一编码”“内容横向溢出”问题；Tab 顺序与 reading order 合理。

## 8. 交付说明（给 implementer / lead）

- **先依据本文件写/补 TDD 验收**（§7 的 638×260 几何、ARIA/键盘、状态、无 168/200 媒体查询、无 console error），再改 `dashboard.html`；`index.js` 的 `tab.preferredHeight=320` / `webContent.preferredHeight=260` 已由宿主改造提供，不要回退成 228/168。
- 涉及 K 线边界桶归一（§1.6.2）时，服务端分桶修正或前端归一选其一，保持最终 16 槽；不要为 UI 改动新增接口字段。
- README、package 描述、ROADMAP/CHANGELOG 的旧 168/200/228 内容几何说明与旧 `preview*.png` 需在实现合入时同步更新；本设计任务只写本文件，未修改任何代码或配置。



