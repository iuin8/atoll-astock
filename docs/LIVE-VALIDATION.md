# 真机验证 · Atoll 自适应 260pt 页面

- 时间：2026-12-18 18:22 CST
- 宿主：`/Applications/Atoll-Fix.app`，PID 37892，HEAD `75b8312`（PR #1009）
- 扩展：`atoll-astock` v2.0.0，HEAD `7fe9cb2`
- 桌面输入：用户明确授权后，通过 agent-desktop 物理点击 notch 与 A股 tab 图标

## 实测结果

| 项目 | 实测 | 预期 |
|---|---|---|
| CGWindow bounds（展开 A股 tab） | `X=555, Y=-4, Width=690, Height=342` | 默认物理刘海 320 shape + 18 shadow + 4 bleed = 342 |
| 页面视口 `/viewport` 日志 | `?h=260&w=638&vh=260&dpr=2` | 638×260 |
| 收起态 CGWindow | Height 228 | base 收起高度 |
| 真实点击卡片 | 打开全屏详情，窗口保持 342 | 可交互 web view |
| 真实点击详情 × | 回到三卡主界面 | 关闭并恢复 |
| 圆角 | 底部 22pt continuous mask 完整，无方形溢出 | AppKit container mask |
| 底部阴影与 footer | 18pt 阴影完整，底栏 1/2 切换等文案完整 | 无裁剪 |

## 证据

![真机主界面](live-atoll-260.png)

![真机全屏详情](live-atoll-detail-260.png)

说明：本次显示为默认物理刘海屏，实测 342pt；Dynamic Island 模式的 344pt 是宿主 `adjustedSizeForScreen` 的 +6pt 分支，未在本机切换显示模式验证。
