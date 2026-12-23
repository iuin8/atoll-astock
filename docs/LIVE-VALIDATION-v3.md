# 真机验证 v3 · Atoll 自适应 442pt / 638×360 自选终端

- 时间：2026-12-23 13:16 – 13:25 CST
- 宿主：`/Applications/Atoll-Fix.app`，commit `513b9b6`（PR #1009：AppKit mask + 自适应窗口 + `extensionTabMaxPreferredHeight=420` 与最短屏 clamp），由 Atoll ExtensionKit `TabConfiguration.isValid` 的 `preferredHeight ≤ 420` 约束最终采用 **420 shape / 360 page**。
- 扩展：`atoll-astock` v3（工作树），LaunchAgent `com.fa.atoll-astock`，面板随机端口。
- 输入：用户已明确授权桌面自动化；通过 `agent-desktop` 物理点击/拖拽与 System Events 键入在真实 WKWebView 内操作。

## 实测结果

| 项目 | 实测 | 说明 |
|---|---|---|
| 收起态 CGWindow | 690×228，X=555，Y=−4 | 点 notch 展开后显示日历默认页 |
| 选中 A股 tab 后 CGWindow | **690×442，X=555，Y=−4** | 420 shape + 18pt 标准阴影 + 4pt 物理刘海 bleed = 442（公式吻合）；Dynamic Island 的 444 分支未在本机切换显示模式实测 |
| 页面布局 | 638×360（1280/1440 截图可见完整顶栏、4 行自选、底栏、底部圆角与阴影） | v3 页面不请求 `/viewport`；实际窗口 442 与 638×360 CSS 固定骨架一致，无裁切 |
| 添加自选 | 点「＋ 添加自选」→ 输入 `600519` → 搜到「贵州茅台 SH·600519 股票」→ Enter | 新行追加末尾、右栏切到贵州茅台、29px 分时图出现；本地文件 `~/.atoll-astock/watchlist.json` 原子写入 4 项（0600 文件 / 0700 目录） |
| 编辑/拖拽 | 点「编辑」→ 出现 6 点手柄与删除按钮 → 物理拖拽第 4 行手柄到第 1 行 | 文件顺序变为 `sh600519, sh000001, sh000688, sz399006`；列表显示一致、右栏聚焦保持贵州茅台 |
| 重启持久化 | `launchctl kickstart -k com.fa.atoll-astock` 后重新选择 A股 tab | 窗口仍为 442；列表顺序仍为 贵州茅台 / 上证指数 / 科创50 / 创业板指；`/data` 恢复实时行情与图表 |
| 全屏详情 | 点右栏展开按钮 | 638×360 详情层：贵州茅台名称/代码完整、42px 价、552×136 分时主图、价轴、成交量、4×2 数据带、底部提示；点 × 正常返回 |

## 证据截图

![真机主界面](live-v3-main.png)

![真机搜索添加](live-v3-search.png)

![真机编辑态](live-v3-edit.png)

![真机拖拽排序后](live-v3-dragged.png)

![真机全屏详情](live-v3-detail.png)

说明：以上为 3600×2338 全屏截图的 Atoll notch 区域裁切（1440×940 px = 720×470 pt），未修改内容；`preview*.png` 为同版本 headless 638×360@2x 的纯页面截图（1276×720）。真机验证后自选文件保留为 4 项（含贵州茅台，位于第一位）。
