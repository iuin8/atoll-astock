# LIVE-VALIDATION-v5 · Atoll fork、Kit fork 与设置页最大高度

日期：2026-12-28 13:08–13:30（Asia/Shanghai，交易中）
目标：移除 v4 “宿主归一化绕过 Kit 校验”的折中；Kit 本身无硬编码高度上限；设置页提供用户可配置的扩展 tab 最大高度；安装我们的 fork，并将本机官方版移到废纸篓。

## 1. 安装替换

- 官方版原路径：`/Applications/Atoll.app`（`com.Ebullioscopic.Atoll` 3.1.0，签名 `Developer ID Application: Hariharan Mudaliar (9Y64TRM77N)`），进程 PID 6591 已退出。
- 官方版 + 旧 Atoll-Fix 测试版已移入废纸篓（可恢复）：
  `/Users/fa/.Trash/atoll-official-backup-20261228-130837/Atoll.app`
  `/Users/fa/.Trash/atoll-official-backup-20261228-130837/Atoll-Fix.app`
- 新安装：`/Applications/Atoll.app`，来自 `/tmp/Atoll-Fork-v5.app`（`/tmp/Atoll-Prod-V5` Debug 构建），签名 `Apple Development: 183461750@qq.com (TFXJ66P5N7)`，Team `WF6KJR6KXT`，`codesign --verify --deep --strict` 通过；启动 PID 33554。
- 首次启动因签名身份变化，macOS 重新弹出权限询问：Downloads、Bluetooth、Apple Music。三项均选择 **不允许**（未授予额外隐私权限）。Accessibility 尚未为新签名授予；A股扩展与核心 notch 不需要这些权限，工作正常。依赖 Accessibility 的 HUD/计时器等功能需用户在 System Settings 中重新授权。

## 2. 无兼容层验证

- `iuin8/AtollExtensionKit` main `c5958c258fab8285654d94f51e1e59e11f826d28`：
  - `TabConfiguration.isValid`：`preferredHeight` 仅要求正有限数（1/40/159/160/420/421/622/760/2000 有效；0/负/NaN/±Inf 拒绝）。
  - `AtollWidgetWebContentDescriptor.init`：不再 clamp 到 420/640。
  - `swift test` → 9 tests / 0 failures（含新增 NotchAdaptiveHeightTests 4 项）。
- Host 工作区：`project.pbxproj` repositoryURL = `https://github.com/iuin8/AtollExtensionKit`；`Package.resolved` pin 为 `c5958c2…`；`/tmp/Atoll-Prod-V5/SourcePackages/checkouts/AtollExtensionKit` HEAD 确认为 `c5958c2`。
- `ExtensionDescriptorValidator.validate(notch)` 已恢复为直接 `descriptor.isValid`（无归一化副本、无 >420 分支）；`durationHint` 校验保留。
- 构建：`/tmp/atoll-v5-host-build.log` → BUILD SUCCEEDED；`/tmp/atoll-v5-host-test-build.log` → TEST BUILD SUCCEEDED。Swift `NotchSizingTests` 更新并编译，但未启动测试宿主执行（会抢占当前 GUI）。

## 3. 默认设置（开关关闭）：A股 6 项 → 690×552

- 启动后折叠态 690×228，展开 notch，点击 A股 tab 图标（逻辑 765,24）。
- 页面上报 shape 530（n=6 → visibleRows=7 → leftNeed=26+7×46+38=386 → shape=460+(386−316)=530），window=530+18+4=**552**。
- AX 窗口实测：`position {555,-4}, size {690,552}`。截图 `live-v5-main.png`：6 行自选、添加行、实时分时图、4×2 数据带与 footer 完整，注册成功（扩展日志 13:14:19）。**错误历史如实记录**：13:04:51–13:08:34 与旧官方 app 通信时反复出现 `A股 tab 尺寸更新失败（530）: Descriptor validation failed`（官方 host 不接受 >420）；13:08:35–13:13:40 首次启动新签名 fork 时因 TCC 权限弹窗阻塞产生 6 条 `无法连接 Atoll`；13:14:19 注册成功后无新错误。13:42:46（换成含中文本地化的重建版重启）有一次 `无法连接`，13:42:52 重新注册成功，之后无新错误。
- 测试前初始默认值：`extensionTabHeightLimitEnabled` / `extensionTabHeightLimit` 均未写入 defaults（读取为代码默认 false / 760）。操作结束时已显式确认 `enabled=0`、`limit=760`。

## 4. 设置页：Extensions → Limit extension tab height

- 展开 notch，点击右上齿轮打开 Settings（AX 窗口“通用/扩展”，700×600），滚动侧栏点击“扩展”。
- 首轮截图（未本地化版）开关为 `Limit extension tab height`；reviewer 指出新设置两行未在 xcstrings 中，已补 `DynamicIsland/Localizable.xcstrings` 的 zh-Hans/zh-Hant 并重建重装。最终截图 `live-v5-settings-off.png`：中文界面显示 `限制扩展标签页高度` 开关，默认关闭。
- 打开开关：`defaults read com.Ebullioscopic.Atoll extensionTabHeightLimitEnabled` → `1`；最终中文 UI 出现 `最大标签页高度   760 pt` 滑块（360–1200pt，step 20）；截图 `live-v5-settings-on.png`。重建版已再次验证本地化开关 AX 名称为“限制扩展标签页高度”、可正常切换。
- AX 将滑块设为 **460**：`defaults read … extensionTabHeightLimit` → `460`；重新打开 A股 tab → AX size **690×482**（= 460 + 18 + 4）；截图 `live-v5-limited-460.png`：页面按 482 高度重排（自选列表内部滚动，footer 可见，无重叠/页面滚动）。
- **实时联动**（A股 tab 保持打开/悬停）：
  - 滑块 460 → 600：窗口 482 → **552**（请求 530 < 600，按请求值）；
  - 滑块 → 400：窗口 → **422**（请求 530 被用户上限压到 400）；
  - 滑块 → 760：窗口 → **552**；
  - 关闭开关：`extensionTabHeightLimitEnabled` → `0`，窗口保持 **552**（仅屏幕安全区）。
- 操作结束状态：开关关闭，滑块恢复默认 760（`defaults read` 0 / 760），A股 tab 690×552 正常显示。

## 5. 结论与边界

- 官方版已按用户要求移到废纸篓；本机唯一 /Applications 内的 Atoll 是签名 fork；A股扩展无需修改即在新宿主机上以 530 shape 正常工作。
- Kit fork 自身接受任意正有限高度；宿主无归一化绕过；设置页开关与滑块真实可操作，默认关闭时仅受屏幕安全区限制，开启时受用户上限限制并实时重算。
- 用户上限不会突破屏幕安全区：纯函数 `userMaxHeight: 1400` 遇 976 可用高度仍为 976；低于基准高度的上限仍返回基准（滑块最小值 360 > 基准 200）。
- Host 源码/依赖改动在评审后提交到 fork 分支并推送；官方 PR #1009 若继续使用我们的分支，会依赖 fork AtollExtensionKit。
- 未执行/未测量：Swift NotchSizingTests 运行结果（仅编译）、Dynamic Island 与外接屏分支、Accessibility 授权后的 HUD 功能、其他 macOS TCC 权限。
- **本地化重建后复核（13:42–13:53）**：安装含 zh-Hans/zh-Hant 的最终重建版（PID 60854，Apple Development TFXJ66P5N7 同身份签名，无需再次 TCC 授权），13:42:52 A股重新注册；默认开关 off 下打开 A股 tab → AX `size {690,552}`；关闭设置窗口后 A股 690×552 正常显示（最终 `live-v5-main.png`）。设置页最终截图 `live-v5-settings-off.png` / `live-v5-settings-on.png` 显示中文“限制扩展标签页高度 / 最大标签页高度 760 pt”。结束时 `defaults read`：`extensionTabHeightLimitEnabled=0`、`extensionTabHeightLimit=760`，无新扩展错误。
- 扩展测试：`npm test` **147 / 147 pass，0 fail，0 skip**（2026-12-28，Chrome headless；含 v5 host/kit 源码契约，static-contract 12/12；本机有 host+kit checkout，故 0 skip）。
