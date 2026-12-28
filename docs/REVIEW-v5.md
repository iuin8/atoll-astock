# REVIEW-v5 · 独立评审：Fork Kit、移除兼容层、用户最大高度设置与 fork 安装

> 评审者：reviewer-v5（独立评审，非实现者）。日期：2026-12-28 13:31–13:45（Asia/Shanghai）。Task：task-24 / tree-3ecad0c698e352b1。
> 评审对象：`host/Atoll` 未提交 9 文件 diff（分支 `fix/extension-web-content-rounded-corners`，HEAD `0a9610d`，fork remote `iuin8/Atoll`；含评审期间新增的 `DynamicIsland/Localizable.xcstrings` 本地化）、`kit/AtollExtensionKit` fork main `c5958c2`、`extensions/atoll-astock` v4.0.1 文档/测试改动、`/Applications/Atoll.app` 已安装 fork（13:42:45 重新签名，PID 60854）与其真机证据。
> 快照（最终核对 13:43）：README.md md5 `fd697a83b5ec7f9ee94f26c14e5daac1`；docs/LIVE-VALIDATION-v5.md md5 `18a116df75e483c61807237531db6694`；CHANGELOG.md md5 `a99a639df50f32fe9d1602b06c0ee4a0`；docs/DESIGN-v4.md md5 `7c0236603cbadd265b621b91e4038e53`；test/static-contract.test.mjs md5 `e88a6a3ec222cf15115d5b2885bd80f9`；package.json md5 `3a72568d4fcc10d93ea7ae4f33839e65`；13:39:45 起 host diff 为 9 文件。
> 本评审只写本文件；未改生产代码/测试/配置，未 commit/push，未重启/杀进程，未改 `/Applications`，未执行任何 UI 动作。

## 0. 结论

**release-ready = YES**（无未关闭 P0/P1；剩余 P2/P3 均为文档/流程/口味项，不阻塞本机 fork 使用）。

- **P1（评审中已关闭）**：新增的 v5 源码契约 `test/static-contract.test.mjs:461` 初版用 `/extensionTabClampedPreferredHeight\([^)]*userMaxHeight:.../`，因调用参数中 `topInset: max(notchTopScreenBleedAmount, dynamicIslandTopOffset)` 含右括号，`[^)]*` 截断导致 1 fail（11/12）；评审者已消息 lead。lead 改为 `[\s\S]{0,500}?`；评审者复跑 `node --test test/static-contract.test.mjs` → **12/12 pass**；QA 在 13:41:30 全量重跑 `npm test` → **147 tests / 147 pass / 0 fail / 0 skip**（`/private/tmp/qa-v5-host-contract-2.log`，含第 114 项 v5 host/kit contract pass）。此前 13:36 还短暂出现该测试第 389 行被重复转义的 SyntaxError，13:36:58 已修复，最终文件 `node --check` 通过。**P1 关闭。**
- **Kit**：`c5958c2` 实测 `swift test` → **9 tests / 0 failures**；`TabConfiguration.isValid` 只要求 `preferredHeight` 正有限，其余字段校验保留；`AtollWidgetWebContentDescriptor.init` 不再 clamp 420/640（也不再有下限 40），非法尺寸安全回退 140/nil；文档同步更新。
- **Host**：`project.pbxproj:1118` 与 `Package.resolved:5-11` 指向 `iuin8/AtollExtensionKit` pin `c5958c2`；构建 checkout HEAD 核对为 `c5958c2`；`ExtensionDescriptorValidator.validate(notch)` 已彻底删除 v4 归一化绕过，直接 `guard descriptor.isValid`（`ExtensionDescriptorValidator.swift:52-61`）；`NotchTabSize.swift:197-237` 的 `effectiveMax = max(minHeight, min(screenAvailable, userMaxHeight ?? screenAvailable))` 满足 `min(screen, user)` 且 base 保底，off/nil 与 v4 等价；默认值 `false`/`760`；设置 Toggle + Slider 360...1200 step 20；AppDelegate publishers weak self、DispatchQueue.main.async、仅在 `.extensionExperience` 时实时 `updateWindowSizeForTabSwitch()`。
- **安装与真机**：`/Applications` 仅 `Atoll.app`，codesign 为 `Apple Development: 183461750@qq.com (TFXJ66P5N7)`（Team `WF6KJR6KXT`），`codesign --verify --deep --strict` 通过；13:42:45 加入中文本地化后重新签名/替换，当前 **PID 60854（13:42:48 启动）** 在跑（评审初期为 PID 33554，13:42 已被 lead 重启替换）；`Atoll.debug.dylib` 含新设置字符串，bundle 的 `zh-Hans.lproj/Localizable.strings` 含“限制扩展标签页高度/最大标签页高度”；`defaults read` 为 `extensionTabHeightLimitEnabled=0`、`extensionTabHeightLimit=760`；扩展在 13:42:52 重新注册成功。官方 `Developer ID Application: Hariharan Mudaliar (9Y64TRM77N)` 与旧 `Atoll-Fix.app` 均在 `~/.Trash/atoll-official-backup-20261228-130837/`（可恢复）。截图、日志与当前状态支持 552/482/422 真机记录。
- **文档诚实性**：官方版归档到废纸篓（可恢复）、新签名 TCC 重置及 Downloads/Bluetooth/Apple Music 拒绝、Accessibility 未授予、PR #1009 依赖 fork、Swift 单测只编译未执行、Dynamic Island/外接屏未测，均已在 README / LIVE-VALIDATION-v5 / CHANGELOG / DESIGN-v4 §8 披露（核对表见 §5）。
- **剩余建议**：P2-1 README 测试行仍写“147 / 147（2026-12-25，仅 host checkout）”；P2-2 LIVE-VALIDATION-v5:29 的“之后无新错误”未提安装过渡期 err.log 里的旧 app 校验失败与“无法连接”重试（含 13:42:46 重启时 1 条）。新设置中文本地化已在评审期间补齐（`Localizable.xcstrings` + 重装 app 验证），原 P2-3 关闭；仅剩其他语言回退英文与设置搜索/AX 的 P3。均不影响功能与安装结果。
- **流程门禁（P3）**：host 9 文件改动仍未 commit/push，extension 4.0.1 的 README/CHANGELOG/ROADMAP/DESIGN-v4/package.json/test 改动未 commit；PR #1009 的 GitHub 页面（13:10 截图）仍是 Dec 18–23 的 8 个 commit，未含 v4/v5 宿主提交。LIVE §5 已写明“评审后提交到 fork 分支并推送”。

## 1. 评审范围与实际执行的检查

- 阅读：`kit/AtollExtensionKit` `c5958c2` 的完整 diff、源码/测试/API_DOCUMENTATION；`git -C host/Atoll diff` 全部 9 个文件及相关调用链（validator 调用点、`notchTabContentSize` → `updateWindowSizeForTabSwitch` → `resizeWindows`、`ContentView`/`DynamicIslandViewModel` 尺寸计算、contentOnly 布局、`Localizable.xcstrings` 本地化）；extension README/CHANGELOG/ROADMAP/DESIGN-v4 §8/LIVE-VALIDATION-v5/package.json/test 改动；设置页截图与 live-v5 截图；`/tmp` 的构建、测试与扩展日志。
- 自己运行：`cd kit/AtollExtensionKit && swift test` → **Executed 9 tests, with 0 failures**（本地 13:31:56；`/private/tmp/kit-v5-test.log` 也是 9/9）。
- 自己运行：`node --test extensions/atoll-astock/test/static-contract.test.mjs`（只读）→ 最终 **12 tests / 12 pass / 0 fail**（13:39、13:41 两次；中间发现的 1 fail 已由 lead 修复）。
- 查看 QA/lead 证据：`/private/tmp/atoll-v5-host-build.log` → `** BUILD SUCCEEDED **`（EXIT:0）；`/private/tmp/atoll-v5-host-test-build.log` 命令行是 `xcodebuild ... build-for-testing`，第 903 行 `** TEST BUILD SUCCEEDED **`，`/private/tmp/Atoll-Prod-V5/Logs/Test` 为空，无 `.xcresult` → 确证 Swift 单测**只编译未执行**；`/private/tmp/qa-v5-host-contract-2.log` → 147/147 pass、0 fail、0 skip（13:41:30）；`/private/tmp/atoll-v5-host-build2.log` → BUILD SUCCEEDED（本地化后 13:41 重建）；`/private/tmp/atoll-v5-sign-final.log` 记录 13:42 重签名 `/tmp/Atoll-Fork-v5-final.app`。
- 只读系统核对：`codesign -dv --verbose=2` / `codesign --verify --deep --strict`（当前 app 与废纸篓两个 app）；`ps`（最终仅 PID 60854，13:42:48 启动；初期 PID 33554 已在 lead 重装时退出）；`/usr/libexec/PlistBuddy`（bundle id `com.Ebullioscopic.Atoll`，3.1.0）；`defaults read com.Ebullioscopic.Atoll`；`grep`/`plutil` 安装包 `Atoll.debug.dylib` 新设置字符串与 `zh-Hans.lproj/Localizable.strings`（“限制扩展标签页高度”“最大标签页高度”）；`~/Library/Application Support/AtollExtensions/notch_experiences.json`（A股 tab `preferredHeight=530`、`contentOnly`、`webContent.preferredHeight=470`）；`CGWindowListCopyWindowInfo`（最终折叠态 `690×228, {555,-4}`）。
- 评审限制：按任务要求未执行 UI 动作，故 690×552 / 482 / 422 与滑块实时 600/400/760 的真机数字采信 lead/操作记录，并以截图、`defaults`、日志与当前折叠窗口 690×228 交叉核对；未重启/杀 app（13:42 的重启/重装由 lead 执行，评审者仅观察）；未验证 Accessibility 状态与 Apple Music 拒绝提示（TCC.db 不可独立读取）；未运行 `xcodebuild test`（会启动第二个 GUI 测试宿主）。

## 2. Kit fork（iuin8/AtollExtensionKit，main c5958c2）

- **Git 状态**：`HEAD == origin/main == c5958c258fab8285654d94f51e1e59e11f826d28`，工作树干净；commits 为 upstream `23d843e` + 本次 `c5958c2`（4 文件：API_DOCUMENTATION.md、AtollLockScreenWidgetDescriptor.swift、AtollNotchExperienceDescriptor.swift、Tests/.../NotchAdaptiveHeightTests.swift）。
- **Tab 校验**（`Sources/AtollExtensionKit/Models/AtollNotchExperienceDescriptor.swift:180-209`）：标题非空、sections ≤6 且逐节 `isValid`、footnote ≤140、webContent.isValid、badgeIcon.isValid、appearance.isValid 全部保留（L181-208）；高度只在 L187-194 检查 `preferredHeight.isFinite && preferredHeight > 0`，无 160–420 区间。`nil` 仍合法（未请求高度时沿用宿主默认）。`isValid` 为 public（host 直接调用 `descriptor.isValid` 且 host tests 编译通过证实）。
- **Web content**（`AtollLockScreenWidgetDescriptor.swift:472-499`）：`preferredHeight` 仅在非有限/≤0 时回退 140，否则原样保留（L484）；`maximumContentWidth` 非有限/≤0 → nil，否则原样保留（L489-493，不再 clamp 40..640）；`isValid` 仍是 html 非空且 UTF-8 ≤20000 字节（L496-499），未改变。注意下限 40 也随上限一并移除：这是合理的宽松化（高度/宽度是宿主布局提示，非法值有回退），未见宿主路径依赖 ≥40。
- **残留 420/640**：kit Sources 内仅 `AtollLockScreenWidgetDescriptor.swift:87` 仍限制**锁屏 widget** `size.width <= 640 && size.height <= 360`（该描述符的既有尺寸契约，与 notch tab / web content 无关；host validator 对该类型另有 480×280 上限）；其余 420/640 只出现在新测试值里。
- **测试**（`Tests/AtollExtensionKitTests/NotchAdaptiveHeightTests.swift:1-40`）：正有限高度 1/40/159/160/420/421/622/760/2000 全通过；0/负/±Inf/NaN 全拒绝；web init 700/900 不被截断；Inf/NaN 回退 140/nil。评审者实跑 **9/9 pass**（4 项新测试 + 既有 NotchContentLayoutTests 4 项 + 其余 1 项）。
- **文档**：`API_DOCUMENTATION.md:494`（web sizing）、`:554`（tab sizing）、`:759`（限制表）已改为“positive finite hint，无库级上限，宿主按屏幕安全区+用户上限解析”。仅 `AtollNotchExperienceDescriptor.swift:134` 注释仍写 “clamped by Atoll”——宿主确实会 clamp，语义可接受，最多是措辞 nit（P3-4）。

## 3. Host 审查（host/Atoll 未提交 diff，9 文件；含 13:39 本地化补充）

### 3.1 依赖与校验
- `DynamicIsland.xcodeproj/project.pbxproj:1118`：`repositoryURL = "https://github.com/iuin8/AtollExtensionKit"`（branch main）；`Package.resolved:5-11`：location 同上，revision `c5958c258fab8285654d94f51e1e59e11f826d28`。构建产物 `/private/tmp/Atoll-Prod-V5/SourcePackages/checkouts/AtollExtensionKit` HEAD 实测为同一 commit。
- `ExtensionDescriptorValidator.swift:52-61`：notch 分支只剩 `guard descriptor.isValid` + `durationHint ∈ (0, 21600]`；v4 的 42 行归一化副本、`>420` 分支、`validated.isValid` 全部删除。全仓 grep 无 `validated`/`normalizedTab`/`preferredHeight: 420` 残留；notch 经验注册/更新路径（`ExtensionNotchExperienceManager.swift:63,111`、`ExtensionXPCService.swift:86,96,120,130,154,164`、`ExtensionRPCService.swift:184,236,288`）都走同一 validator。
- 由于高度检查已在 kit `isValid` 内（`!isFinite || <=0`），去掉 host 侧单独的 `isFinite` guard 不丢失校验；非法高度/字段由 host 单测文本覆盖。未发现绕过或归一化副本残留。

### 3.2 尺寸策略（NotchTabSize.swift:197-237）
- `extensionTabPreferredHeight`（L198-220）：从 `currentExtensionTabPayload()?.descriptor.tab?.preferredHeight` 取请求值；`screenHeight = NSScreen.screens.map(\.visibleFrame.height).min() ?? main?.frame.height ?? 800`；`userMaxHeight = enabled ? CGFloat(Defaults[.extensionTabHeightLimit]) : nil`；调用 `extensionTabClampedPreferredHeight(..., userMaxHeight:)`。
- 纯函数（L226-237）：`minHeight = baseHeight`；`screenAvailable = screenHeight - notchShadowPaddingStandard - topInset`；`effectiveMax = max(minHeight, min(screenAvailable, userMaxHeight ?? screenAvailable))`；`return min(max(preferred, minHeight), effectiveMax)`。**逐项满足**：屏幕优先（user 1400 vs 可用 976 → 976）；用户上限只能收窄（760/600→600，530<600 保持 530）；base 保底（userMax=100 → base 200；极矮屏 180 → 200）；off/nil 与 v4 公式逐字等价（`max(base, available)`）。
- 极端值安全：`Defaults` key 为 Double，若外部写成负数/0 → `min(screen, negative)` 再被 `max(base, …)` 拉回 base；`NaN` 经 Swift `min` 语义（`nan < x` 为 false）返回 screenAvailable；`+Inf` 被 screen 限制。未发现越界或越窗路径。`resizeWindow`（DynamicIslandApp.swift:716-733）仍以 `screenFrame.height + topBleed` 做最终窗口保护。
- 调用链一致：`notchTabContentSize`（NotchTabSize.swift:75-78）与 `DynamicIslandViewModel.calculateDynamicNotchSize`（:509-525）和 `ContentView`（:194-200）共用同一函数；窗口经 `calculateRequiredNotchSize → standardNotchWindowSize`（DynamicIslandApp.swift:610-637）使用同一尺寸；屏幕参数变化在 `DynamicIslandApp.swift:1714-1722` 对 extension / minimalistic-home 重新 `updateWindowSizeForTabSwitch()`。该策略只作用于 `.extensionExperience`；minimalistic 仍走 `extensionMinimalisticPreferredHeight`（未改）。
- `contentOnly` 填满逻辑保持 v4（`ExtensionLiveActivityViews.swift:214-221,307-334`），且注册的 A股 descriptor 是 `contentOnly`、`tab.preferredHeight=530`、`webContent.preferredHeight=470`；用户在 460 上限时窗口 482（shape 460），截图显示 web 内容随 460 重排、列表内部滚动、footer 可见，说明 web 未按 470 固定，contentOnly 无冲突。

### 3.3 默认值、设置页与实时联动
- `Constants.swift:1515-1517`：`extensionTabHeightLimitEnabled = Key<Bool>("extensionTabHeightLimitEnabled", default: false)`；`extensionTabHeightLimit = Key<Double>("extensionTabHeightLimit", default: 760)`。默认 off/760 与需求一致。
- `ExtensionsSettings.swift:28-29` 新增 `@Default` 绑定（同时把 `enableExtensionNotchExperiences` / `enableExtensionNotchTabs` 换成 `@Default` 读取，修掉切开关后视图不刷新的隐患）；L127-141：在 `enableExtensionNotchTabs` 内嵌套 Toggle `Limit extension tab height`，仅启用时显示 `Slider(value: $extensionTabHeightLimit, in: 360...1200, step: 20)`，label 为 `Maximum tab height` + `Int(extensionTabHeightLimit) pt`；`.settingsHighlight` 已加。截图（zh-Hans 系统）显示 off 行与 on 时的滑杆/读数 `760 pt`，布局无截断。**本地化补充（13:39，评审期间）**：`DynamicIsland/Localizable.xcstrings` 新增两 key 的 zh-Hans/zh-Hant（“限制扩展标签页高度”“最大标签页高度”）；13:41 重新构建（`/private/tmp/atoll-v5-host-build2.log` → BUILD SUCCEEDED）、13:42:45 重新签名安装（`/private/tmp/atoll-v5-sign-final.log`），实测 app bundle 的 `zh-Hans.lproj/Localizable.strings` 已含两条中文，扩展于 13:42:52 重新注册。原 P2-3 关闭；其余语言仍回退英文（既有 key 有多语翻译，建议后续补）。
- `DynamicIslandApp.swift:979-992`：合并两个 `Defaults.publisher`，`[weak self]`，`DispatchQueue.main.async`，`guard self?.coordinator.currentView == .extensionExperience` 才 `updateWindowSizeForTabSwitch()`；与既有 timer/calendar 的 publisher 模式一致，cancellables 生命周期随 AppDelegate；不会在非主线程触碰 AppKit；其他 tab 不触发。实时滑块真机记录（600→552、400→422、760→552）与当前 `defaults read` 0/760 相符。

### 3.4 测试覆盖（NotchSizingTests.swift）
- 已覆盖：>420 通过（`testExtensionTabHasItsOwnTallerHeightCeiling` L88-96：420/600/900 及 100→base；`testExtensionTabPositiveFiniteHeightsPassKitAndHostValidation` L146-153：100/420/460/600/900/2000 通过 kit isValid + host validator 且原 descriptor 高度不被修改）；屏幕优先/屏幕 clamp（L98-105：1200→976、420@400→376、极矮→base）；user limit（L107-113：760/600→600、530 保持、200 保持；L115-119：1400→976、1200/760→760；L121-127：userMax=100→base、nil/省略→screen 976/760）；非法高度与字段（L155-167：0/-1/Inf/NaN 被 kit 与 host 拒绝；600 + 空 title、141 字 footnote 被拒）；默认值（L129-132：false / 760）。
- 未覆盖（P3-1）：`userMaxHeight` 为 NaN/±Inf/负数、极矮屏 + user limit 组合、`webContent.preferredHeight` 非法或解码路径、Settings UI/搜索/AX、Defaults publisher 触发；这些由源码公式与真机记录补足，建议 CI 执行 Swift 测试并补 2–3 个纯函数边界。

## 4. 本机安装、签名与真机证据

| 项目 | 实测证据 | 结果 |
| --- | --- | --- |
| 当前 app | `codesign -dv --verbose=2 /Applications/Atoll.app`；`codesign --verify --deep --strict`；`PlistBuddy` | `com.Ebullioscopic.Atoll` 3.1.0；`Apple Development: 183461750@qq.com (TFXJ66P5N7)`，Team `WF6KJR6KXT`；Signed Time 13:42:45（本地化后重装）；`valid on disk` + `satisfies its Designated Requirement` |
| 运行进程 | `ps -axo pid,lstart,command` | 仅 PID **60854** 自 13:42:48 运行 `/Applications/Atoll.app/Contents/MacOS/Atoll`（评审初期 PID 33554 已于 13:42 被 lead 重启替换；按约束评审者未重启/杀进程） |
| 安装内容含 v5 | `grep` `Atoll.debug.dylib`；`plutil -p zh-Hans.lproj/Localizable.strings` | 含 `Limit extension tab height` / `Maximum tab height` / `extensionTabHeightLimit` 字符串；zh-Hans 两条中文翻译已编入 bundle |
| 官方版与旧版归档 | `ls ~/.Trash/atoll-official-backup-20261228-130837/`；分别 `codesign` | `Atoll.app` 为 `Developer ID Application: Hariharan Mudaliar (9Y64TRM77N)`；`Atoll-Fix.app` 为旧 Apple Development 签名；两者均在废纸篓（可恢复） |
| `/Applications` 唯一性 | `ls -d /Applications/*Atoll*` | 仅 `/Applications/Atoll.app` |
| Defaults | `defaults read com.Ebullioscopic.Atoll` | `extensionTabHeightLimitEnabled=0`、`extensionTabHeightLimit=760`（操作结束状态） |
| 当前窗口 | `CGWindowListCopyWindowInfo` | 折叠态 690×228 @(555,-4)，与 LIVE §3 折叠态一致；展开态 690×552 由记录/截图佐证，评审者按约束未操作 UI 重测 |
| 构建 | `/private/tmp/atoll-v5-host-build.log:1327`；`/private/tmp/atoll-v5-host-test-build.log:903`；`atoll-v5-host-build2.log:933` | `BUILD SUCCEEDED`；`TEST BUILD SUCCEEDED`（`build-for-testing`；`Logs/Test` 为空 → 未执行）；本地化后 13:41 再次 `BUILD SUCCEEDED` 并 13:42 重签名 |
| 扩展注册/运行 | `~/Library/Application Support/AtollExtensions/notch_experiences.json`；`/tmp/atoll-astock.log` | 已注册 A股 530 shape / contentOnly / web 470；`[13:14:19] A股 K线面板已注册`，重装后 `[13:42:52] A股 K线面板已注册`；行情日志持续到 13:43+ |
| 扩展错误日志 | `/tmp/atoll-astock.err.log`（302 行，mtime 13:42:46） | 13:04:51–13:08:34 旧 app 反复 `A股 tab 尺寸更新失败（530）: Descriptor validation failed: Missing mandatory fields.`（L295 为 13:08:34 最后一条）；13:08:35–13:13:40 共 6 条 `无法连接 Atoll`（L296-301，约每 61s）；13:42:46 重装重启时再有 1 条 `无法连接 Atoll`；**每次注册成功后（13:14:19 起、13:42:52 起）无任何新错误**（最后一条 err 为 13:42:46） |
| 截图 | `docs/live-v5-{main,limited-460,settings-off,settings-on}.png`（1440×1310 / 1440×1120 / 1520×1280 / 1520×1280）；与 `/tmp/v5-*` 对应原始截图一致 | 主图 6 行、图/数据带/footer 完整；460 图显示按 482 重排、第 6 行在内部滚动区、footer 完整、无页面级滚动；设置 off/on 显示新 Toggle 与 760pt 滑杆 |

- **日志时间线的诚实解读**：`无法连接` 出现在旧官方 app 退出（13:08:34 前最后一条校验失败）→ 新 app 进程 13:08:37 启动、首次签名触发 Downloads/Bluetooth 等 TCC 弹窗（`/tmp/v5-start-small.png` 13:10 可见下载授权、`/tmp/v5-step2-crop.png` 可见蓝牙授权）期间；13:14:19 扩展重新注册成功后日志干净。旧 app 的 530 校验失败恰好证明旧 420 校验仍在线、新 fork 才接受 530；不是新 app 的错误。13:42:46 又出现 1 条 `无法连接` 是 lead 为本地化重装重启 app 的约 6 秒空窗，13:42:52 注册成功后再无错误（截至 13:43）。上述两次重启空窗均非扩展校验失败。
- **TCC**：Downloads/Bluetooth 弹窗有 `/tmp/v5-start-small.png`、`/tmp/v5-step2-crop.png` 截图佐证；Apple Music 拒绝与 Accessibility 未授予为 lead 操作记录，评审者未独立验证（不操作桌面、TCC 数据库受保护）。README:162 / LIVE:13 已披露。

## 5. 文档与证据诚实性核对

| 应披露项 | 文档位置 | 核对 |
| --- | --- | --- |
| 官方版卸载方式/可恢复 | `README.md:53,161`；`docs/LIVE-VALIDATION-v5.md:8-13`；`CHANGELOG.md:11` | ✅ 写明移入 `~/.Trash/atoll-official-backup-20261228-130837/`（可恢复）；两 app 实际在废纸篓，签名类型与文档一致 |
| TCC 权限因新签名重置 | `README.md:162`；`docs/LIVE-VALIDATION-v5.md:13`；`CHANGELOG.md:11`；`docs/DESIGN-v4.md:120` | ✅ Downloads/Bluetooth/Apple Music 均拒绝、Accessibility 未授予、A股核心可用均写明（评分：操作记录+弹窗截图） |
| PR #1009 现依赖 fork 仓库的影响 | `README.md:7,43,53,161`（要求 fork 与 kit fork）；`docs/LIVE-VALIDATION-v5.md:50`（官方 PR 若继续用我们的分支将依赖 fork AtollExtensionKit）；`CHANGELOG.md:13`（unless retargeted） | ✅ 已写明；README 只在“要求 fork”层表述，影响细节在 LIVE/CHANGELOG，可接受 |
| Swift 单测只 build-for-testing 编译、未执行 | `docs/LIVE-VALIDATION-v5.md:23,51`；`README.md:170`；`docs/DESIGN-v4.md:122` | ✅ 写明并解释会抢占当前 GUI；与构建日志/空 Logs/Test 一致（v4 的 CHANGELOG 段也保留该说明） |
| Dynamic Island / 外接屏未测 | `docs/LIVE-VALIDATION-v5.md:51`；`README.md:170`；`docs/DESIGN-v4.md:122` | ✅ |
| 真机行为与数字 | `README.md:44,49`；`docs/LIVE-VALIDATION-v5.md:25-43`；`CHANGELOG.md:12` | ✅ 记录与截图/默认值/当前状态一致（评审者未重跑 UI） |
| 扩展日志干净 | `docs/LIVE-VALIDATION-v5.md:29` 仅写“扩展日志 13:14:19 注册成功，之后无新错误” | ⚠️ 字面真实，但未提 13:04–13:13 过渡期旧 app 校验失败与 6 条“无法连接”、13:42:46 重启 1 条；见 P2-2 |
| 测试计数/日期 | `README.md:93` 仍为“147 / 147（2026-12-25 …仅 host checkout）”；QA 13:41:30 新跑为 147/147 | ⚠️ 日期与前提过时；见 P2-1 |
| 新设置本地化 | `DynamicIsland/Localizable.xcstrings` 13:39 新增 zh-Hans/zh-Hant；已重装并在 app bundle `zh-Hans.lproj/Localizable.strings` 验证 | ✅ 已补齐中文（其余语言回退英文，建议后续补；P2-3 关闭） |

## 6. 问题清单（P0–P3）

### P0 — 无

### P1 — 无未关闭项
- **P1-1（已关闭，评审中）**：`extensions/atoll-astock/test/static-contract.test.mjs:461` 新增 v5 契约正则 `[^)]*` 无法跨过 `NotchTabSize.swift:217` 中 `topInset: max(...)` 的 `)`，`node --test test/static-contract.test.mjs` 报 `extensionTabPreferredHeight passes userMaxHeight into the clamp`（11/12 pass，1 fail）；另 13:36 第 389 行短暂出现双重转义 SyntaxError。lead 于 13:36:58 / 13:39–13:41 修复；评审者复跑 static-contract **12/12 pass**，QA 13:41:30 全量 **147/147 pass / 0 fail / 0 skip**（`/private/tmp/qa-v5-host-contract-2.log`，第 114 项含 v5 contract）。**关闭。** 教训：v5 源码契约测试依赖精确参数文本，后续改动注意正则容错。

### P2 — 建议发布前顺手修（非功能阻塞）
- **P2-1 README 测试证据过时**（`extensions/atoll-astock/README.md:93`）：仍写“**147 tests / 147 pass / 0 fail / 0 skip**（2026-12-25 …本机存在 host/Atoll checkout…）”，但 `test/static-contract.test.mjs` 于 2026-12-28 13:40 更新为 v5 host/kit 契约，最新全量结果来自 2026-12-28 13:41:30（147/147，`/private/tmp/qa-v5-host-contract-2.log`），且现在同时依赖 `host/Atoll` 与 `kit/AtollExtensionKit` checkout 才执行（否则整项 skip）。请更新日期与“本机存在 host/Atoll / kit/AtollExtensionKit checkout”描述。另 `README.md:98` 仍只链接 REVIEW-v4，`README.md:155` 文件列表未列 v5 文档（REVIEW-v5/LIVE-VALIDATION-v5），发布时补链接。
- **P2-2 过渡期日志需一句说明**（`extensions/atoll-astock/docs/LIVE-VALIDATION-v5.md:29`）：正文“无校验错误/断连（扩展日志 13:14:19 注册成功，之后无新错误）”与 err.log 文件整体对照会让人误以为从未出现“无法连接”。事实：`/tmp/atoll-astock.err.log:295` 13:08:34 前旧 app 拒绝 530（旧 420 校验在线）；L296-301 13:08:35–13:13:40 共 6 条“无法连接 Atoll”（新 app 启动/TCC 弹窗期）；13:14:19 注册成功后无新错误；13:42:46 lead 重装重启时再有 1 条，13:42:52 注册成功后再无错误。建议在 §1 或 §3 加一句“替换/首次签名 TCC 弹窗期间扩展重试了 6 次、本地化重装重启 1 次，注册成功后干净；旧 app 的 530 校验失败是旧上限证据”。顺带在 §3 注明“默认值未写入”是测试前状态、§4 结束时已写入 0/760。
- **P2-3（已关闭，评审期间修复）新设置本地化**（`host/Atoll/DynamicIsland/components/Settings/ExtensionsSettings.swift:128,133-135`；`Localizable.xcstrings` diff）：初评时两 key 不在 `Localizable.xcstrings`，中文界面下新两行为英文；lead 已在 13:39 加入 zh-Hans（“限制扩展标签页高度”“最大标签页高度”）/zh-Hant，13:42 重装 app，评审者用 `plutil` 确认 bundle 的 zh-Hans/zh-Hant `Localizable.strings` 含两条翻译，扩展 13:42:52 重注册成功。**关闭。** 剩余：其他语言（fr/ko/nl/ru/th/tr 等）仍回退英文（既有相邻 key 有多语），以及 P3-2 的搜索/AX 项，不阻塞。

### P3 — 非阻塞改进/已披露边界
- **P3-1 Swift 单测未执行与覆盖缺口**：`xcodebuild ... build-for-testing` 只编译（`/private/tmp/atoll-v5-host-test-build.log:903`，`Logs/Test` 为空）；`NotchSizingTests.swift:88-167` 对 >420、非法高度/字段、user limit、屏幕优先、默认值的文本覆盖充分且已编译，但未运行，且缺 `userMaxHeight` NaN/±Inf/负值、极矮屏+userLimit、`webContent.preferredHeight` 非法、publisher 触发/UI 的用例。已在 LIVE:23,51、README:170 披露；建议 CI 运行 `xcodebuild test` 并补 2–3 个纯函数边界。
- **P3-2 设置搜索与 AX 细节**：新控件未加入 `DynamicIsland/components/Settings/SettingsView.swift:459-464` 的 `SettingsSearchEntry` 扩展列表（搜索 “height”/“高度” 均找不到；既有的 notch 开关也未列入，属既有缺口）；Slider 的数值文本与滑杆是同一 label closure 内的独立 `Text`，无显式 `.accessibilityValue`，VoiceOver 可能读默认滑杆值而非 “760 pt”。zh-Hans 翻译已加入，AX 名称随系统语言为中文；建议补搜索项与 AX value；不影响鼠标/键盘操作（原生 Slider 可用方向键/拖动）。
- **P3-3 README 公式/版本文字**：`README.md:34` 的 Host 公式未含 `userMaxHeight` 项（L44 与 DESIGN §8:117 才补全）；`README.md:3-5` 仍以 v4.0 为标题而 `package.json` 已是 4.0.1；`README.md:42` “只按真实屏幕安全区限制”应限定“开关关闭时”（L44 已解释）。建议顺手对齐。
- **P3-4 Kit 注释与锁屏 640×360**：`AtollNotchExperienceDescriptor.swift:134` 的 “clamped by Atoll” 可改成 “resolved by host”；`AtollLockScreenWidgetDescriptor.swift:87` 的 640×360 是锁屏 widget 尺寸契约，不要被将来 grep “420/640” 误删。
- **P3-5 webContent 解码路径未校验高度**：`AtollWidgetWebContentDescriptor.init` 仅覆盖构造路径；合成的 Codable 解码不经过 init，kit `isValid` 只检查 html，host validator 也未验证 `webContent.preferredHeight`。standard/minimalistic 会用 `.frame(height:)`（`ExtensionLiveActivityViews.swift:332,519`）；异常值来自不可信扩展时可能布局异常。v5 前已存在、contentOnly（A股）忽略该值，不是本次回归；可在 kit `isValid` 或 host validator 增加正有限校验（可选）。
- **P3-6 滑块实时 resize 无节流**：`DynamicIslandApp.swift:979-992` 每次 Defaults 变化异步重算窗口；`resizeWindow`（:731）有 `window.frame != targetFrame` 守卫，真机拖动正常。若未来内容复杂出现拖动卡顿，可加 ~50ms 合并（当前不必）。
- **P3-7 发布流程门禁**：host 9 文件改动未 commit/push；extension v4.0.1 文档/测试/package.json 未 commit；PR #1009 页面仍是旧 8 commits（13:10 截图），未含 v4/v5。LIVE:50 已写“评审后提交到 fork 分支并推送”。需要 lead 在评审后提交并推送 host/kit/extension，并确认 PR #1009 描述说明 fork 依赖；否则他人从 PR 拉取不到 v5。
- **P3-8 评审未独立复现的部分**：真机开合/滑块 UI 数字来自操作记录（未做 UI 动作）；Accessibility 未授予、Apple Music 拒绝未独立验证；Dynamic Island/外接屏/多屏热插拔未测（已披露）；未运行 xcodebuild test。

## 7. 最终判定

**release-ready = YES**。核心理由：Kit fork `c5958c2` 实测 9/9 且校验/裁剪去除干净；Host 无兼容层、直接 `descriptor.isValid`，默认 off 与 v4 等价、用户上限与屏幕/base 组合正确、默认值/Toggle/Slider/publisher 均实测与源码一致；本机 `/Applications/Atoll.app` 是签名 fork、官方版与旧 Atoll-Fix 已归档可恢复、A股 530 shape 在 fork 上正常注册（含本地化重装后 13:42:52 重注册）；扩展测试最终 147/147 pass（含 v5 host/kit 源码契约），Swift 单测 compile-only 已诚实披露。未关闭的只有 P2-1/P2-2（README 测试日期/链接、过渡期日志一句说明）；新设置中文本地化已在评审期间修复并验证；另有 P3 清单（含 commit/push 流程门禁）。建议 lead 发布前顺手修完 P2 并完成 commit/push。

*—— reviewer-v5，2026-12-28 13:45（Asia/Shanghai）；如后续 README/docs/test/host 再有修改，请以新快照复核本报告 §5/§6。*
