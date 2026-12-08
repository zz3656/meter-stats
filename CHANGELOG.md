# 更新日志

本项目的所有重要变更都记录在这里。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.5.15] — 2026-12-09

> 这一版把「没做完的优化」一次清完。**两个是页面崩溃级修复**,不是纯清理。

### 修复

- **并发丢更新(lost update)** —— 审计里挂最久的一条。
  `handle_post`/`handle_put`/`handle_delete` 原来是 `_load() → 改 → _save()` 三步,**中间没有锁**:
  load/save 各自只保证单步原子,跨两步的复合操作就会丢数据 ——
  两个并发请求各自读到 10 行、各自追加写回,后写的那次把前一次的改动整个覆盖,
  而**双方都收到 `{"ok": true}`**,数据少一条且事后无法追溯。
  现在统一走 `_mutation()`:在同一把模型锁里完成「读→改→写」,并支持 `commit=False` 放弃写入
  (404/校验失败时不写盘)。`duty` 的两处跨对象复合写(删记录+恢复原报修状态、标记已处理+追加处理记录)同样收进锁内。
  **反向验证过**:把 `handle_post` 退回旧写法,新测试立刻失败(实测只存 1 行)。
- **电表设置页整页抛错**:`meterForm.js` 里 `var icon = m.icon` 遮蔽了全局 `icon()` 助手,
  同函数内 `icon('x')` 变成"把字符串当函数调" → 渲染即崩。
- **弹窗「传图片」按钮不可用**:`modals.js` 里 `const icon = getElementById('modal-icon')` 同样遮蔽,
  弹窗内 `icon('camera')` 直接炸。这一处没有任何测试覆盖,是扫同类隐患时发现的。
  两处变量改名(`iconVal`/`iconEl`),并加静态护栏:声明了 `icon` 变量又调用 `icon(...)` 直接红。

### 改进(UI)

- **界面 emoji 收尾:405 → 0**(只剩 `icons.js` 里 emoji→图标名的兼容映射与源码注释):
  toast/提示前缀 `⚠️✅✓💡` 等 40 处去掉(状态由 toast 类型表达,不需要第二套信号);
  弹窗图标 36 处改用 sprite 名(`alert`/`trash`/`store`/`upload`…),`modals.js` 的 icon 参数
  支持图标名、老 emoji 仍当文字兜底;目录显示/提醒横幅/欢迎语/建议充值 chip/处理记录标记等 17 处改用 `icon()`;
  删掉无人使用却仍被 `admin.js` 引用的 `SETTINGS_ICONS`,新增表的默认图标改从 `METER_ICON_LIB` 取
- **图表配色不再写死**:`utils.js` 新增 `cssVar()`;周报参考柱色与饼图扇区描边改用
  `--chart-muted` / `--chart-border`(canvas 拿不到 CSS 级联,必须显式读变量)
- **清掉 30 个死 CSS class**(3348 → **3143 行**):判据是「CSS 复合/后代选择器要求所有 class
  同时命中,所以只要有一个类零引用,整条选择器永远匹配不到」。删除/裁剪 55 处,
  注释保留 271 条。**用像素对比验证**:暗/亮 × 桌面/移动 四组截图 5/6 完全一致,
  唯一差异(报表页 dark-390 的 0.8%)经 `getBoundingClientRect` 逐元素核对确认**几何完全一致**,
  属渲染会话的文字抗锯齿抖动

### 工程

- **版本号纪律修正**:不再按改动次数递增。平时改动只做本地提交(不 bump、不推送),
  发版时用新增的 `scripts/next-version.sh` 从 **GitHub 已发布版本**推导下一版
  (`--patch/--minor/--major`,`--apply` 写入),只加一节 CHANGELOG,一次推送。
  脚本不自己 push、不自己发 Release。文档写入 `AGENTS.md` 与 `CONTRIBUTING.md` 发布清单
- **文档漂移修正**:`AGENTS.md` 的「全部 33 个脚本」→ 实际 34(并加护栏);
  `docs/ARCHITECTURE.md` 9 张表的「行数」列整列删除(纯漂移、对读者无价值),
  顺手修好 3 处表头/分隔行列数不一致与 1 处 `|| Docker` 畸形行
- **仓库清理**:删除陈旧分支 `refactor/modules`(2026-10-25,已被 main 完全包含,零提交损失)

### 新增测试(+4 项,共 856)

- `tests/test_concurrency.py`(2 项):可控延迟撑大窗口,断言并发两次创建两行都在、
  并发删除+创建互不覆盖
- `test_icon_system.py` 新增「不许用 `icon` 当局部变量名」静态护栏
- `test_docs_consistency.py` 新增「文档里写的脚本数必须等于 `index.html` 实际引入数」

## [0.5.14] — 2026-11-27

### 改进(UI:空态与加载态)

此前**空态就是一行灰字**("还没有物品"/"暂无抄表记录"),**加载时什么提示都没有**:
用户盯着空白表格,既分不清"是空的"还是"没加载出来",也不知道下一步该做什么。
这是体验短板里最明显的一块。

- 新增 `js/shared/states.js`:
  - `emptyStateHtml({icon,title,hint,action})` —— 图标 + 说明 + **下一步做什么**
  - `emptyRowHtml(colspan, …)` —— 表格内空态,自动包 `<tr><td colspan>`
  - `skeletonRowsHtml(rows, cols)` —— 骨架行占位(不是居中转圈),列宽按首列窄/数值列宽
  - `showBootSkeletons()` / `clearSkeletons()` —— 首屏铺骨架 + 渲染后兜底清理
- 首屏:7 张主表(抄表/充值/水电/物品/借还/申购/值班)在**发起请求前**铺骨架,
  数据到达原地替换 → 布局不跳动
- 空态组件化 10 处:抄表 / 充值 / 水电 / 物品 / 申购 / 余量预警 / 月报 / 每日趋势 /
  门店列表 / 借还记录;文案一律带上"下一步"指引
- 骨架呼吸动画在 `prefers-reduced-motion: reduce` 下关闭(只留静态灰条)

### 新增测试

`tests/test_states.py`(**10 项**):
- 三档助手契约:空态结构(图标/标题/提示/可选按钮)、**自由文本必须转义**、
  `emptyRowHtml` 的 colspan、骨架行列数(传 0 也要给出可用最小骨架)
- 渲染函数里**不许再出现裸的空态句子**(`textContent = '还没有…'` 直接红)
- 骨架必须铺在**第一次 await 之前**,且必须有 `clearSkeletons()` 兜底
- `states.js` 必须在消费者之前加载;CSS 里空态/骨架样式齐全,
  且骨架动画在 reduced-motion 下关闭

### 工程

`test_report_store_switch.py` / `test_frontend_refresh.py` 的 node 沙箱补了空态/骨架桩
(它们加载 readings.js,而 readings.js 现在会调这些助手)

## [0.5.13] — 2026-11-27

### 改进(UI:表计图标改为从图标库选择)

这是界面上**最后一个 emoji 来源**。表计图标原来是一个自由文本输入框,用户在里面敲
emoji(🎤🧯🛋️❄️)。四个问题:①emoji 跨系统渲染不一致;②自带颜色、不受主题控制;
③手输容易输错或输成空格;④**canvas 图表图例里只能当文字**,和 DOM 里的图标完全不是一回事。

- sprite 新增 **14 个表计图标**(话筒/灭火器/沙发/制冷/风扇/温度/照明/电源/音响/屏幕/
  冰柜/热水/厨房/网络/门禁/用水/总电/计量),共 57 个
- 设置页的「图标」文本框换成 **18 格图标选择器**(点选高亮,触屏 44px)
- **不做数据迁移**:`store.json` 里旧的 emoji 通过 `LEGACY_EMOJI_ICON` 映射照旧渲染,
  用户下次进设置页选一次就换成图标名。仓库里 4 块表的出厂默认值已改为图标名
- 渲染统一走 `meterIconHtml(value)`:**解析不出图标名时退回"转义后的原文"**,
  所以用户手敲的任意字符不会被吞掉,也不会被当成标签
- **canvas 图例去掉图标**:`render_charts.js` 与复制到剪贴板的纯文本行不再拼图标
  (canvas 画不了 SVG,硬拼只会显示成"mic"这样的字面量)—— 图例改用标签 + 颜色区分
- 设置页每个表计卡片的标题前缀也换成 SVG 图标,和余量预警卡片一致

### 新增测试

`tests/test_meter_icons.py`(**11 项**):
- 图标库/兼容映射里每个名字都能在 sprite 里找到;旧 emoji 映射必须覆盖 4 个出厂默认值
- 设置页**不许**再出现 `data-field="icon"` 的文本输入框;读回必须来自 `.active` 选项
- canvas 图例与纯文本行不许再拼图标
- **直接跑真实的 `icons.js`**(node 沙箱)验证三档契约:图标名 / 旧 emoji / 恶意串
  (`<img onerror>` 必须被转义成纯文本)、空值渲染空串、选择器至少 12 个图标
- 后端 `normalize_tables()` 对 icon:图标名透传、旧 emoji 透传、非字符串归一成空串

### 工程

- `test_meter_settings_ui.py` / `test_alert_refresh.py` 的 node 沙箱补图标桩,且桩**复刻了
  真实实现"未知值转义"的契约**(否则那条 XSS 断言测的是桩而不是真代码)

## [0.5.12] — 2026-11-27

### 改进(UI:emoji → 统一线性图标)

接上一版的「安静化」。用户反馈的第二类噪音是**颜色太杂**,清点后确认:常驻界面上有
**405 处 emoji**(其中 39 种出现在侧栏/标题/按钮/状态栏里)。emoji 有三个硬伤:
不同系统渲染差异大、自带颜色不受主题控制、无法跟随 hover/active 变色。

- 新增内联 SVG sprite(`index.html` 的 `#icon-sprite`,**43 个 symbol**,24×24 / stroke 1.6 /
  `currentColor`),零构建、零网络请求;配套 `js/shared/icons.js` 提供 `icon(name)` 与 `fillIcons()`
- `index.html` 替换 **120 处** chrome emoji;JS 渲染的标题/按钮再替换 10 处
  (`theme.js` 主题按钮、`accessibility.js` 大字按钮、`reports.js` 年报小标题 3 处、
  `stores.js` 门店页标题与全局徽标、`modals.js` 传图片、`admin.js` 下载/删除/权限勾选)
- 常驻界面 emoji 残留 **0**(文案类 `⚠️` 提示前缀保留 —— 那是文字不是图标)
- 顺手改进 3 个在 14–16px 下辨识度不足的图标几何(droplet / coins / scroll)

### 改进(配色 token 化)

清出**「第三套紫」**:12 处 `rgba(113,112,255,α)`(#7170ff)—— 既不是 `--primary` 也不是
`--primary-bg`,而且在暗色主题下不会跟着变(写死了亮色紫)。同一个界面出现三种紫,
正是"颜色太杂"的实物证据。

- 12 处收敛到 `--tint-*(2/3/4/5)` / `--tint-border` / `--focus-ring`,**两主题自动跟随**
- 另 8 处 `rgba(99,102,241,α)`(等于 `#6366f1`)同步收敛;`var(--primary, #6366f1)` 的冗余兜底去掉
- 新增两个语义 token:`--info` / `--info-soft`(.tag-rehearsal、处理记录行此前是裸 `rgba(37,99,235,…)`)

### 新增护栏

- `tests/test_icon_system.py`(5 项):图标名必须存在、不许有死图标、`icons.js` 必须在消费者之前加载、
  常驻界面与 JS 标题里不许有 emoji
- `tests/test_contrast.py` 增 2 项:组件规则里**不许再出现品牌色裸值**(`#6366f1`/`#818cf8`/`#7170ff`/
  `rgba(113,112,255,…)`);两主题必须定义 `--primary`/`--tint-*`/`--info*`
- `test_scope_badges.py` 断言改为「徽标 span 里同时有图标引用 + 文案」,不再锁死 emoji 形态
- `test_stores_frontend.py` 的 node 沙箱补 `icon()` 桩(它只加载 stores.js,没有 sprite)

### 文档

- `DESIGN.md` 新增 Icons 章节(规格、用法、为什么不用 emoji、以及"表计 emoji 有意保留"的理由:
  那是 `store.json` 里的数据,且要出现在 canvas 图表图例里)

## [0.5.11] — 2026-11-27

### 改进(UI:降低长时间观看的视觉疲劳)

用户反馈「看久了容易视觉疲劳」。先量化再改,结论是**四件事叠在一起**:

| 实测问题 | 旧值 | 新值 |
|---|---|---|
| 暗色主文字对比过曝 | `#e8eaf0` on `#0d0f14` = **15.94:1** | `#d5d9e2` on `#14161c` = **12.8:1** |
| 暗色辅助文字不过 AA | `#6b7280` = **3.96:1**(卡片上 3.49) | `#8b93a3` = **5.9:1** |
| 暗色最弱文字基本隐形 | `#4a5058` = **2.35:1** | `#868ea0` = **5.1:1** |
| 亮色最弱文字不过 AA | `#a6adb8` = **3.87:1** | `#67707c` = **5.0:1** |
| 字号偏小 | 11px ×22 处、12px ×34 处 | 表头 11px→12px 并取消大写变换;行距 8px→9px |
| 每行彩色噪音 | 12 行表格 = 24 个彩色「编辑/删除」 | 中性文字,hover 才上语义色 |
| 最响元素是辅助开关 | 「大字」是**实心紫**按钮 | 改幽灵按钮,实心主色独家留给主动作 |
| 无动效降级 | 没有 `prefers-reduced-motion` | 已支持,动效统一 180ms |

- 主色降一档饱和:`#6366f1`→`#5b5fd6`(亮)/ `#818cf8`→`#8f97f2`(暗),长看不发紫光
- 分割线整体再轻一档(`--border` .10→.09,`--border-subtle` .06→.045)
- 4 表卡片色条 3px→2px;侧栏 emoji `saturate(.82)`
- 移动端表格行内操作 30px→40px(触屏误触是"烦躁"的隐性来源)
- `readings.js` 里 3 处删除按钮的**内联样式**移除,统一走 CSS

### 新增

- `PRODUCT.md`:战略层(用户/场景/反例/设计原则/无障碍目标)。关键结论:**四项使用场景全中**——暗光、白天、需要大字、主要用手机
- `DESIGN.md`:视觉系统说明书(主题/token/字体阶梯/组件/动效/改动纪律)
- `tests/test_contrast.py`(4 项):机械校验两套主题的对比度 —— 主文字必须落在 **11–14.5:1**(够清楚又不刺眼),其余 ≥4.5:1,主色块白字 ≥4.5:1;并检查 `prefers-reduced-motion` 存在。**这条会把"以后又改回刺眼"直接挡在 CI 上**

### 验证

- 截图对比(暗/亮 × 1440/390 四种组合):暗色 42.3% 像素变化、平均差 **5.2/255** —— 全局轻微变柔而非重做;近白像素占比 0.2% → **0.0%**(刺眼的纯白没了);亮色 7.3% 变化(集中在表头与行内操作)
- 改动**不动布局与信息架构**:所有卡片、表格列、导航位置像素级保持原位

### 文档

- 项目根新增两份上下文文件,`docs/ARCHITECTURE.md` 与技术文档体系不变

## [0.5.10] — 2026-11-27

### 修复

- **0.5.9 的「迁移按布局分派」在真实启动路径上没生效**(自测抓到的):分派逻辑用
  `stores_root()` → `base_data_dir()` → 读 `app_handler.DATA_PATHS`,而 `server.py` 里
  `run_startup_migration()`(line ~192)早于 `app_handler.DATA_PATHS = data_paths`(line ~246)
  —— 那一刻 `base_data_dir()` 必然抛 `RuntimeError`,被我的 `except` 当成"判不出布局"
  回退单店,于是多门店下**继续去改顶层遗留文件**,问题原样存在。
  实测证据(0.5.9 装好后的启动日志):
  `[MIGRATE] 判定门店布局失败,按单店处理: 数据目录未初始化:app_handler.DATA_PATHS['readings'] 为空 …`
  - 修法:目标目录**直接由传进来的 `data_dir` 推导**(`data_dir/stores/`),不依赖任何全局状态;
    多门店时日志会明说「逐个门店跑水电字段迁移(N 个门店)」
  - 新增回归用例 `test_layout_detected_without_global_data_paths`:显式把 `DATA_PATHS`
    置空(模拟启动那一刻),断言布局仍被识别、顶层遗留文件不被改写
- 教训写在这儿:**0.5.9 的单测是绿的**(它 mock 了 `base_data_dir`),但真实启动顺序没被测到。
  这类"只在装配顺序上才暴露"的问题,只有把真实状态(而不是 mock)放进测试才守得住。

## [0.5.9] — 2026-11-27

### 修复

- **多门店布局下的水电字段迁移从来没生效过**:`run_startup_migration()` 只对**数据根目录**跑,
  而多门店布局下应用读的是 `stores/<id>/`。后果有两层:
  - 门店的 `readings.json` 里若还留着内联的 `main_meter` / `sub_meter` / `water`,
    **永远不会**被搬进该店的 `readings_water.json` → 水电月报空着,而且不报错;
  - 与此同时它还在无谓重写顶层的 `readings.json`(那是"总店的旧位置",没人读),
    容易让人误以为顶层仍是权威来源。
  现在按布局分派:**多门店 → 逐个门店目录;单店 → 数据根目录**。
  新增 `tests/test_startup_migration.py`(5 项):单店迁移、多店逐店迁移、顶层遗留文件不被改写、幂等、
  以及缓存容量护栏

### 清理

- **删掉整条死接口 `/api/admin/dir-listing`**(`admin_tools_handler.py` −101 行):
  前端发 `?dir=`、后端读 `?path=`,本来恒 400;而且前端**零调用点** —— 两端都是死的。
  一并移除:路由表条目、`MIN_ROLE_PREFIXES` 里的 `supervisor` 条目、`api.js` 的 `dirListing` 封装、
  `test_supervisor_scope.py::TestDirListingScope`(3 项)、`AGENTS.md` 鉴权段落里的"目录列表"字样。
  权限面没有放松:等价的门店范围断言仍在 `data-files` / `backup-download` / `backup-delete` 三处
  (`test_data_files_only_own_store` 等)
- **JSON 缓存容量 20 → 64**:每店固定占 7 个文件(6 个模型 + `store.json`),
  20 条只够 2 家店 —— 开到第 3 家店就是永久抖动(每次请求都可能全量重解析,
  再叠加 `/api/health` 每 30s 轮询)。64 = 9 家店余量,内存代价可忽略。
  新增护栏:`_JSON_CACHE_SIZE` 必须 ≥ 3 店 × 7 文件

## [0.5.8] — 2026-11-27

### 安全

- **错误日志会把 `?token=` 明文写进日志**:前端大量用 `?token=` 拼图片/下载链接,
  而错误分支里的 `log(f"… {handler.path}")` 会把完整查询串落盘 ——
  Docker 环境里 `docker logs` 谁都能看,报 issue 时也常整段贴日志。
  实测复现:一次 500 错误(`X-API-Migration` 响应头写中文触发)把
  `GET /api/admin/backup-download?zip_name=…&token=0203b1…` 整行写进了日志。
  现在 `utils.api.mask_secret_query()` 把 `token/password/nas_pass/pass` 的值抹成 `***`,
  三处日志点(`routing` 的 ERROR、`app_handler` 的 404 与 5xx)全部过它。
  新增 `tests/test_log_redaction.py`:4 项函数级用例 + 1 项源码护栏
  (再出现"把 path 直接写日志"会红)

### 清理(僵尸代码)

- **Python**:删 7 个零引用函数 —— `permissions_handler` 里三个随接口鉴权收口而失效的装饰器
  (`check_write/delete/admin_permission`)、`settings_handler` 的 `delete_user_by_username` /
  `migrate_users_to_pbkdf2`、`storage.get_file_count`、`utils.api._write_cors_headers`
- **删掉第二套存储抽象 `modules/_storage.py`**(65 行):6 个 handler 在文件尾部
  `ModuleStorage('xxx')` 实例化了它却**从未调用**;它的 `invalidate()` 还把模型名当缓存键传
  (真实缓存键是绝对路径)→ 谁照着它写新 handler 就会"失效假生效"
- **18 处未使用 import**;顺带解开一处错误耦合:`permissions_handler` / `items` 原先是
  `from modules.system.settings_handler import ROLE_*`(settings_handler 当时只是个中转站),
  改为直接从 `constants` 取
- **JS 删 22 个零引用函数 + 整个 `render_weekly_trend.js`(194 行)**:该模块的入口
  `renderWeeklyMeterTrend` 从来没有调用点(每周汇报走的是 `render_weekly.js`),
  按可达性删到第 3 轮才收敛;文件删空后整份移除,并同步 `index.html` / `test_dynamic_render.py` /
  `ARCHITECTURE.md`
- **CSS 未动,原因写在这里**:扫描出 32 个零引用 class,但它们**全部嵌在复合选择器里**
  (如 `.card h2 .badge`、`.history-table tr.edit-row .cell-input`)。试过更激进的判据
  「选择器里只要有一个死类就整条删」——那会连带删掉 `.ok` / `.up` 这类活状态的**唯一**样式
  (`color:…`),验证脚本当场拦下。判断依据:删除必须能证明"没有任何元素能命中",
  而这些需要逐条人工判断,收益(~30 条规则)不抵风险

### 记录(本次审计认为"不该现在动"的)

- 并发读-改-写丢更新(`_base.handle_delete` 用新 list 整体覆盖):需要把读改写整体放进锁内,
  属于存储层改造,单用户场景下概率极低
- JSON 文件缓存 20 条 < 3 店工作集(每店 7 个文件):开到第 3 家店之前不受影响
- `/api/admin/dir-listing` 参数错配(前端 `?dir=` / 后端读 `?path=`)+ 前端零调用点:
  整条功能是死的,建议下次一并删掉(需要同步 `test_supervisor_scope.py` 的权限断言)

## [0.5.7] — 2026-11-27

### 新增

- **文档一致性护栏 `tests/test_docs_consistency.py`(9 项)**:把「文档必须与现实相符」变成断言,
  不再靠人记得。守七件事:
  - 每个 `modules/*/` 目录、每个顶层 `*.py` 都必须出现在 `AGENTS.md` / `README.md` 的结构树里
  - 文档里写的用例数 / 测试文件数必须等于实际值(本次就靠它把 792→801、43→44 同步过来)
  - `VERSION` 必须等于 CHANGELOG 顶部章节号
  - **已发布能力必须在 README 功能表里有入口**(多门店/抄表/充值/报表/备份)
  - 升级说明必须写清「自动迁移 / 新数据目录 / 回滚」
  - `ServerManager.swift` 必须枚举 `*.py`,不许退回硬编码清单(否则新增模块漏包 → 启动即崩)
  - 单个文档不超过 2000 行(曾经 4 份实施计划占全部文档 70%)
- **`CONTRIBUTING.md` 新增「发布清单」(12 项)**:每一项都注明**用什么验证**——能写成断言的
  都指向具体测试,剩下三条需要人看(口径/权限变更要在 CHANGELOG 写清根因、本地构建启动一次、推送后抽查产物)

### 背景

用户反馈「项目介绍和更新日志里看不到分店功能」。核实结果:CHANGELOG 0.5.0 写得很全,
但**README 一个字都没提**,结构树还缺 `modules/stores/`。功能做完了、门面没跟上,
而且没有任何机制会发现 —— 这版就是补上这个机制。

## [0.5.6] — 2026-11-27

### 改进

- **键盘焦点可见性**:按钮 / 链接 / 可聚焦容器补 `:focus-visible` —— 主题色 2px 描边
  (`outline-offset: 2px`)。此前这些元素完全依赖浏览器默认焦点环,浅色主题下是几乎看不见的
  浅色光晕(截图对比:差异 1082 像素,全部落在按钮的焦点环上)
  - **刻意不含表单控件**(input / select / textarea):规范里文本控件即便鼠标点击也命中
    `:focus-visible`,加上描边会变成「每点一次输入框就多一圈环」;而它们本来就有
    「边框变主色 + 3px 柔光环 + 背景提亮」,深浅两套主题都配好了
  - 只在支持 `:focus-visible` 的浏览器生效(macOS 12+ / Safari 15.4+),老浏览器行为不变
- 验证手法:临时写了一个「焦点探针」页(autofocus 按钮)+ headless 截图对比,确认
  ① 焦点环确实变清晰 ② 输入框区域零变化 ③ 其它像素零变化,然后才提交(探针页已删)

## [0.5.5] — 2026-11-27

### 修复

- **`--warning` 这个 CSS 变量根本不存在**(只有 `--warn`)：充值「待确认」提示用了
  `color:var(--warning)`,而 `var()` 引用了未定义变量时整条声明在计算值阶段失效 →
  那段提示一直是**默认文字色**而不是警示色。改为 `var(--warn)`
- **图标按钮补 `aria-label`**：登录页/主界面的主题切换按钮、余额提醒的关闭按钮
  原来只有 `title`(悬停提示),读屏软件读不到名字。补 3 处(`sidebar-toggle` 本来就有)

### 清理

- 删掉 4 处 `.alert` 死规则 + 1 处 `.compare-table .badge`(共 17 行)。这些规则对应的
  DOM 早在 0.5.x 之前就没了(`.alert*` 在全仓库零引用)——「待确认」提示改用 Toast 后,
  旧 alert 区块的样式一直没人删

### 文档

- `docs/ui-optimization-plan.md` 从「待确认方案」重写为**现状盘点**：逐项对着代码核实,
  分成「已完成/已不成立」「仍待做(带我的建议)」。结论是原方案的 P0 三条现在都不成立,
  剩下的多为口味问题与长期重构;唯一建议优先的是 `:focus-visible`
- 该文件记下了本轮的验证手法(headless 截图像素对比 + CSS 删除的结构化校验),
  以后动样式可以照做

## [0.5.4] — 2026-11-27

### 清理

- **删掉 39 个零引用的 CSS class**(style.css 3500 → 3116 行,`!important` 191 → 183)。
  判据是机械可验的:先把注释等长抹白(注释里带分号,直接解析会把注释尾巴当成选择器、
  连后面的活规则一起吞掉 —— 这是第一版脚本的翻车原因),再按注释抹白后的结构算选择器,
  只删「选择器里所有 class 在全仓库(HTML/JS/Python/Swift)零引用**且**没有任何
  字符串拼接/模板字面量能拼出它」的规则
- 三重验证:① 被删的 72 条选择器逐条确认只含死类;② **199 个被引用的 class 全部保留
  其样式规则**;③ 登录页 headless 截图与改动前**逐像素一致(0/1,296,000)**
- 没动的:191 个 `!important`、6 处 `@media (max-width:768px)` 分散块 —— 这类合并
  没有视觉回归测试兜底,留给有截图对比需求时单独做

## [0.5.3] — 2026-11-27

**「从 NAS 同步」在多门店布局下写进了没人读的位置 —— 界面报成功、数据没变化。**

### 修复

- **NAS 同步不再把数据写进孤儿路径**:本地已是 0.5.x 多门店布局时,应用读的是
  `stores/<id>/`,而 NAS 上多半还跑着 0.4.x 单店布局(`/api/admin/data-files` 回的是
  顶层文件名)。同步接口原来把顶层 `readings.json` 原样写进数据根目录 ——
  文件确实写了,但**没有任何代码读它**,用户看到的是「同步成功,数据一点没变」。
  (实测发生在 2026-11-27 凌晨:同步一次后顶层 readings.json 多了当天的抄表记录,
  而 `stores/main/readings.json` 一个字节没动。)
  现在同步的落盘**直接复用恢复路径**的 `_write_restore_files`:
  顶层文件桥接到 `stores/<main>/`(顶层仍留一份可回滚副本)、`settings.json` 合并
  (保留本机 NAS 凭据与备份目录)、响应里明确写出「已桥接到 stores/main/」
- 缓存失效从「逐个文件」改为整盘 `_cache_clear()` —— 同步是直接写文件、绕过
  `save_json` 的,漏掉一个路径就是读到旧内容;文件缓存命中率本来就不高,清干净最稳

### 新增测试

- `tests/test_nas_sync.py::TestSyncBridgesToStoreDir`(3 项):顶层载荷必须落进
  `stores/main/`、顶层保留回滚副本、显式 `stores/<id>/` 载荷不重复桥接

## [0.5.2] — 2026-11-27

**CI 首次在 GitHub Actions 上跑全量测试后立刻抓到的一个真 bug。**

### 修复

- **同一毫秒内的两次手动备份会互相覆盖**:备份文件名只精确到毫秒
  (`meter-backup-20261127_090909_123.zip`),而收尾用的是 `shutil.move` ——
  POSIX 上 rename **静默覆盖**同名文件,于是「连点两下备份」或脚本连跑时,
  前一个包凭空消失(用户完全看不出)。CI 上实测:连做 12 次手动备份只留下 **9** 个包
  (`test_manual_backup_max_10` 断言 10 失败)。现在撞名就递增毫秒位,
  并额外记住本进程已发出去过的名字(清理删掉旧包后名字会"空出来",光看文件是否存在不够),
  同一毫秒连做 20 次也能拿到 20 个互不相同的包
- 顺带把 `handle_post_backup` 里的 `import datetime` 提到模块顶层(原来写在函数体内,
  导致测试无法用固定时钟验证这个行为)

### 工程

- **CI**:Python 3.9 那条腿固定到 `ubuntu-22.04` —— `ubuntu-latest` 已升到 24.04/26.04,
  `setup-python` 在那里取不到 3.9(首次上线时报 `The version '3.9' … was not found for
  Ubuntu 26.04`),与代码无关。3.11 继续跑在 `ubuntu-24.04`
- 首次 CI 结果:Python 3.11 **788 项全绿**(项目史上第一次在 CI 跑测试)

## [0.5.1] — 2026-11-27

**备份 / 恢复加固轮(A 批止血)。** 全部是「坏了但没人发现」的既存缺陷,
不是新功能;业务口径零改动,全量 **788** 项单测通过(A–E 五批共新增 55 项)。

### 修复

- **「下载备份」按钮 100% 失败**(实测 HTTP 400「缺少 zip_name 参数」):取 `zip_name` 用的是
  `try: read_body() except: 当作 GET`,而 `read_body()` 对**没有 Content-Length 的 GET 返回 `{}`
  且不抛异常**(`utils/api.py`)→ `except` 分支永远执行不到。前端 `downloadBackup()` 用 `<a href>`
  发 GET,于是按钮必坏;POST 路径一直是好的,而原有测试只断言「不是 401/403」,400 照样绿。
  现在 GET 直接按 query 取参(路由已经分好 GET/POST,不需要再靠 Content-Type 猜)
- **下载 GET 修好后立刻暴露的第二个坑:响应头写中文**。`X-API-Migration: 已弃用: …` 会让
  `http.server` 在**已经开始写响应头之后**抛 `UnicodeEncodeError`,客户端拿到「200 + 半截头」+
  断连(0 字节文件,curl 报 `Header without colon`)。改成 ASCII,并新增源码级护栏:
  任何 `send_header(...)` 里出现中文直接失败
- **`/api/admin/data-files` 原样吐出 `settings.json`**:里面是 `users[].password` 的 PBKDF2 哈希
  和 `nas_sync_pass` 明文,而这个接口**主管就能调**(实测返回了哈希)。备份 ZIP 早就写了
  `BACKUP_EXCLUDED_SETTINGS_KEYS` 做剥离,这条旁路把机制绕过去了。现在整份不发
  (不发打码版:`/api/upload` 能写 settings.json,发打码版再上传回去会让全站账号登不进)
- **`/api/upload` 的 multipart ZIP 分支是四处解压入口里唯一不校验的**:几 KB 的递归 ZIP 能
  解出 TB 级内容撑爆 `/data`,解压期间还占满 GIL(那个 100MB body 上限对这种包无效)。
  现在与另外三处一样走 `_validate_zip_safely`
- **四处路径包含判断用手写 `str.startswith`**:同级目录前缀同样命中
  (`/…/MeterStats.bak/x.js` 的前缀就是 `/…/MeterStats`;`/data/backup-x/` 的前缀就是
  `/data/backup`)。静态资源那条**连鉴权都没有**。统一改 `Path.is_relative_to()`

### 权限收口(接口授权矩阵)

- **接口最低角色收敛成一张表**(`routing.MIN_ROLE_PREFIXES`):以前是
  `ADMIN_ONLY_PREFIXES` / `MANAGER_ONLY_PREFIXES` 两个元组 + 两次 `startswith`,
  漂移出三类问题:
  - **重复** 5 条(`backup-config` / `nas-config` / `auto-backup` / `backup-retention` /
    `images` 在两个表里各写一遍,admin 检查在前 → 后一组永远走不到);
  - **漏项**:`backup-status` / `report-cache` / `roles` / `sessions` 两张表里都没有 →
    **任何登录用户(包括只能录入抄表的员工)**都能 `GET /api/admin/backup-status`
    拿到全站备份清单与绝对路径、`GET /api/admin/report-cache` 拿到跨店缓存键;
  - **前缀不按段比**:`startswith("/api/admin/users")` 会把 `/api/admin/users-anything`
    一起放进来。现在按路径段边界匹配。实测:员工访问上述 4 条全部 403,主管访问
    `backup-status`/`audit`/`roles` 200,`report-cache`/`sessions` 仍仅管理员

### 前端正确性

- **5 对同名全局函数互相覆盖,全部清理**(`escapeHtml` 那次事故的同类):
  `submitUtilityAdd`、`refreshDayCopySelect`、`checkDutyReminder`、`calcDayUsage`、
  `copyTextWithFallback` —— **每一对的内容都不一样**,谁生效只取决于 `index.html` 里
  `<script>` 的顺序。其中 `copyTextWithFallback` 最讽刺:带 macOS 原生剪贴板桥的那份
  在 `render_charts.js`,一直静默覆盖 `utils.js` 的旧版,改 utils.js 等于白改。
  现在每个名字只剩一处定义,并新增**源码级护栏**:跨文件同名全局函数直接测试失败
- **`module.exports` 里塞别的文件的标识符**:`reports.js` 导出了 `renderTrendChart` /
  `renderMonthlyPie` / `copyDayUsage` 等 5 个不属于本文件的裸标识符 —— 浏览器里
  `module` 未定义看不出来,Node 下 `require` 直接 ReferenceError(清理同名副本时
  又新增两处)。现在导出只列本文件定义的函数,同样有护栏
- **用户管理表格的存储型 XSS**:`renderUsersTable` 把 `username` / `name` 直接拼进
  `innerHTML`,还把用户名拼进 `onclick="editAdminUser(id,'用户名')"` —— 后端
  `add_user` 不校验字符集,管理员建个 `<img src=x onerror=...>` 当用户名,
  任何打开该页的人(含主管)都会执行;而用户名里**一个单引号**就能把那行按钮打断。
  现在自由文本走 `escapeHtml`、属性值走 `escapeAttr`,按钮改成 `data-*` + tbody 上
  一次事件委托(顺带解决「每次重绘都在累加监听器」)
- **一次刷新把同一块表画 2~3 遍**:`renderReadingTable()` 尾部无条件调
  `renderWaterTable()`,而水电数据是第三个请求才回来的 —— 那次渲染用的是**旧 State**
  (闪一帧旧水表数据),随后又被真正那次覆盖;`renderAll()` 里 `updateStatusBar` 也连调
  两次。现在水电表在数据到齐后显式渲染一次,重复调用已删
- **自定义表/倍率的口径漏洞**:饼图明细行写死 `['hall','fire','private_room','ac']`
  (2 表门店 → 扇区 2 项、明细 4 行,多出来的行读 `undefined` 直接抛错);
  饼图取表值直接 `row[key]`,而自定义表存在 `row.meters` 里 → NaN%;报表与设置页
  还有 6 处 `|| 50` / `|| 40` 字面量兜底(改成 ×100 的门店会看到「总表 ×50」)。
  现在一律跟 `window.METER_KEYS` / `meterValue()` / `MAIN_METER_MULT`·`SUB_METER_MULT` 走,
  并有静态护栏禁止字面量倍率兜底

### 性能(报告引擎)

- **年报 1210ms → 31ms(37×),月报 100ms → 28ms(3.5×)**(合成 1100 行抄表 / 160 笔充值;
  真实数据 97 行:年报 15ms → 5ms)。点一次「年度报表」原来要独占 GIL 两秒。
  四处改动,口径零变化:
  - **日期索引只建一次**:`_attributed_segment` 里每笔充值 × 每块表都重建一次
    `{日期: 下标}`(1100 行 × 160 笔 × 4 表 ≈ 7 万次 O(R) 重建,年报再 ×12)。
    改为 `_prepare()` 统一过滤+排序+建索引,往下传
  - **冲突判定与充值归属合并成一遍扫描**(`_analyze_charges`):这两件事的判据完全相同
    (都是对「充值 × 表」调一次 `_resolve_charge`),以前两个函数各跑一遍最贵的内核。
    两个公开函数保留为薄包装,判据只留一处(避免「冲突规则改了、归属没改」的漂移)
  - **年报不再循环调 12 次月报**:准备一次(排序/冲突/归属),再跑 12 次便宜的部分
  - **区间∩月份天数改成算术**:原来是「区间内每天 `strptime` 一遍再逐条比对」的
    O(天数²) 扫描,区间首尾相接、互不重叠,直接相减即可
- 等价性验证(不是"看着对"):月报/年报/冲突清单在**六类输入**(真实 fixture、
  合成 1100 行、2 表门店、含负数/零额充值、空数据、单条读数)× 10 个月 + 2 个年份下,
  与改造前实现**逐字节一致**;`71226.1 度` 口径回归通过;线上接口实测
  「年报里 2026-06 = 月报 2026-06」
- 新测试 `tests/test_report_perf.py`:年度汇总与逐月自洽、冲突清单两条入口一致、
  **年报耗时不得退化成月报的 12 倍**(阈值 4×,改造前比值 11.9)
- 顺带删掉 `report.py` 里两个长期未使用的 import(`timezone` / `Path`)

### 其他

- **支持 HEAD 请求**:以前没有 `do_HEAD`,`http.server` 直接回 `501 Unsupported method` ——
  `curl -I`、多数监控探针(Uptime Kuma 一类)、部分反向代理的健康检查都走 HEAD,
  会把服务判成"挂了"。现在静态资源与 API 的 HEAD 都返回与 GET 相同的状态码和响应头
  (含 `Content-Length`),只是不发 body
- **文档与实际对齐**:`AGENTS.md` / `README.md` 里"147 个用例、~2s"早已是公开数字,
  实际是 **43 个测试文件 / 788 个用例 / 约 30 秒**;同时补上「CI 门禁到底跑什么」、
  「`ruff` / `mypy` 为什么没进门禁」(基线本就有既存告警,直接加会红)、以及
  「前端两个入口 + 同名全局会被静默覆盖」(Pitfall 6 原来写的是已不存在的 `app.js`)

### 工程卫生

- **删掉 21 个零引用函数**:`js/shared/toast.js` 349 → 113 行(12 个 `datamgmt*` 弹窗/
  base64/自动备份开关死函数 —— 那套弹窗早被独立页面取代,`index.html` 里连对应节点都没有),
  `admin.js` 1715 → 1489 行(9 个死函数 + `#datamgmt-backup-list`/`#datamgmt-backup-retention`
  死分支)。死代码不是按"看着像没用"删的:用**引用可达性**分析(根 = 顶层代码 + 别的文件 +
  `index.html` 的 onclick),传递闭包之外的才动
- **报表缓存失效收敛到写盘层**:以前 11 处 handler 各自写一行 `invalidate_report_cache()`,
  漏一处就是脏读(症状:改完电价/录完抄表报表数字不变,等 5 分钟 TTL 才"自己好"),
  而 `registry` 建店写 `store.json` 那条路根本没接上。现在 `storage.save_json()` 对
  `readings/charges/purchases/store/settings.json` 写盘即失效,handler 里的显式调用保留作双保险
- **CI 终于跑测试了**:新增 `.github/workflows/tests.yml`,push/PR 上跑 Python **3.9 与 3.11**
  双版本的 `compileall` + 全量 `unittest` + `node --check`。在此之前全量测试**从来没在 CI 跑过**
  —— 那三个 workflow 只打包 DMG 和推镜像,"测试绿不绿"全靠本地自觉
- **静态资源真的能缓存了**(首屏 37 个请求 → 第二次起全部命中):
  - 修 `inject_version_to_html`:`utils/api.py` 里那份是对的,但 `app_handler` 里另有一段
    自己实现的注入逻辑(只替换 `<TIMESTAMP>` 占位符、普通路径**不加** `?v=`),实际生效的是它
    —— 所以 30 多个 JS 里只有 `admin.js` 拿到版本号,其余全是无版本 URL + `no-store`,
    每次刷新重下 ~620KB
  - 现在本地资源统一注入 `?v=<内容哈希>`,`index.html` 保持 `no-store`;
    带版本号的静态资源给 `public, max-age=31536000, immutable`(内容一改 URL 就变,
    不会出现「CDN 糊住旧代码」)
- **Chart.js 改 `defer`**,不再阻塞首屏解析(以前 CDN 慢,登录页也要等它);配套:
  - 5 处 `new Chart(...)` 与 `Chart.defaults` 访问都加「Chart 未就绪就跳过」守卫,
    CDN 挂掉只是没图,不会把后续渲染一起掐断
  - 加有限次轮询(100ms × 100),Chart 到位后补画首屏图表 —— 否则 defer 会让
    「首屏第一次渲染时 Chart 还没到」变成「首屏永远没有图」
- **`_yearlyChart` 死变量**:`accessibility.js` 读的是一个**从不赋值**的 `var _yearlyChart`,
  真实例在 `reports.js` 里叫 `window._yearlyBarChart` → 「切换深色/大字模式后年度柱图重排」
  这段保修代码从来没生效过

### 新增

- **值班照片进备份,恢复也认**:以前 `images/` 从来没进过备份包 —— 换机器 / 重建容器即永久丢失。
  现在 `stores/<id>/images/*` 与单店布局的 `images/*` 都进包,恢复时按原路径写回
- **备份/恢复共用一套路径规则**(`MeterStats/backup_paths.py`):以前备份侧 `rglob` 收任意深度、
  恢复侧白名单只认 1 段/3 段,漂移出来的后果是「包里有文件、恢复时静默丢弃」。现在两侧都调
  `classify_rel()`,并确立 round-trip 不变式:**包里的每个文件都恢复得回去,恢复得回去的都在包里**
- 顺带修掉:崩溃残留的 `*.json.tmp` 以前会被打进备份包(它是原子写入的中间产物,不是数据)

### 注意

- 备份包会因照片而变大;自动备份按「份数」保留(默认 5),照片多的部署请留意磁盘占用
- 「图片目录」若被设置指到**数据目录之外**的绝对路径,那份照片不在备份里(遍历不到,
  但恢复侧同样认不回来,不会出现「包里有、恢复丢」)

## [0.5.0] — 2026-11-25

**分店底座(P0)。** 这一版**只换底座、不换行为**：单店部署下,界面上的操作与改造前完全一致,只是底层数据目录换了个位置。门店切换器(P1)、每店自定义表计(P2)、总部总表(P3)分别在后三期。

### 新增

- **门店数据隔离**:单实例,每店一个独立数据目录 `stores/<store_id>/`。门店 ID 规则 `[A-Za-z0-9_-]{1,32}`,大小写敏感,**拒绝大小写不敏感的冲突**(同一个店不会被 `MAIN` 和 `main` 注册两次),所有路径穿越尝试一律挡掉
- **门店鉴权闸**:所有 `/api/*` 请求按「用户 → 门店范围 → 目标门店」三段判定。越权 403、门店不存在 404、**查不到用户记录 403**（fail-closed:账号被删但会话还没过期时,绝不回退成「权限还在」）
- **门店注册表与门店配置**:每店可自定义表数、倍率与电价(`stores/<id>/store.json`),门店名、编码、地址
- **门店管理 HTTP API**:`GET /api/stores`、`GET /api/stores/current`、`POST /api/stores`、`PUT /api/stores/<id>`、`DELETE /api/stores/<id>`(增删改仅管理员;默认店 `main` 不可删)
- **用户门店归属**:分店员工绑定单店,总部账号 `all_stores=true` 可跨店。降级角色时 `all_stores` 自动重算
- **前端「门店管理」页** + 用户门店分配(复选框),门店名走全局 `escapeHtml`
- **备份 / 恢复 / NAS 同步覆盖 `stores/` 子树**,路径保持(备份包里是 `stores/<id>/<file>.json`,不压扁)。**值班照片按门店隔离**(`stores/<id>/images/`)

### 破坏性变更

- **数据目录布局变了**:顶层 `readings.json` 等 6 个数据文件 + `images/` 迁到 `stores/main/`
  - 迁移在**下次启动服务时自动执行**,迁移前自动打一份完整备份
  - **顶层旧文件全部保留原位**,作为可回滚副本
  - **回滚**:停服 → 删 `stores/` → 把备份里的顶层文件拷回 → 启动(退回单店布局)
  - `settings.json` **仍在顶层**,不动
  - 迁移是**幂等**的,用完成标记 `stores/main/.migrated` 判定 —— 中途失败(磁盘满)下次启动会补齐,不会留下「补不上的残缺门店」

### 修复

分店改造把几处既有的洞**放大**了,一并修掉:

- **任意登录用户可跨店覆写任意门店的数据**:`/api/upload`、`/api/restore` 原本不在管理闸里,而门店闸只看**查询参数**上的门店、不看**载荷里**的目标门店路径 —— 最低权限员工能直接把 `stores/别的店/readings.json` 写成自己的内容,分店数据当场被销毁。现在:① 这几个接口提权到主管以上;② 载荷里的目标门店必须落在调用方的门店范围内(总部账号不受限),且门店 ID **大小写敏感**比较
- **备份包可跨店导出**:手动备份会打包全部门店的数据,备份**下载**也会把盘上已有的全量包整个取走(自动备份永远是全量的,不经过「新建时按范围过滤」那条路)。现在两头都按调用方的门店范围过滤:新建的包只含范围内的门店,下载时包里只要有范围外的门店数据就拒
- **员工点「备份」按钮毫无反应**:数据管理(备份/恢复/NAS 同步/图片目录)全在后端的主管闸里,但侧栏入口没按角色隐藏,而且备份按钮没接错误处理 —— 403 被 `api()` 抛出后没人接,用户只看到「正在备份数据…」然后什么也没发生。现在侧栏按角色隐藏进不去的页面(数据管理要主管以上、用户管理仅管理员),备份失败也会给出可读提示
- **旧格式备份恢复总店静默失效**:多店布局下用只含顶层文件的旧备份恢复,界面报「成功」但总店数据纹丝不动(数据落在应用读不到的顶层)。现在恢复时桥接到 `stores/main/`,并在响应与日志里明确说明走了桥接
- **用户的门店归属被静默清空**:`PUT /api/admin/users` 传 `{"store_ids": "s002"}`(字符串)会返回成功,但盘上的 `store_ids` 被清空成 `[]`,用户当场失去门店访问权,管理员收到的却是「成功」。现在类型不对直接报「store_ids 必须是数组」且**不落盘**;空数组仍然合法(先建用户后分配门店 / 取消勾选全部门店都走这条)
- **新建用户接口把密码哈希返回给浏览器**:PBKDF2 哈希 + salt 足以离线爆破。现在 POST / PUT / GET 三条接口统一脱敏
- **「删除用户」按钮一直没用**:前端发的是 `DELETE /api/admin/users/<id>`,后端只认 `?id=` —— 点了没反应。「编辑用户」接口同样不可用。现在都改成后端认的形式
- **迁移每次启动都会推翻管理员的显式配置**:员工 `store_ids: []`(刻意「还没分配门店」)与 admin `all_stores: false`(刻意把某个管理员限定在单店)都会被自动改写,等于每次重启静默提权。现在只补**缺失**的字段,显式值原样保留
- **自动备份包明文含 NAS 凭据**:`nas_sync_pass` / `nas_sync_user` 只在手动备份时被剥掉,自动备份没剥。现在两条路径用同一份剥离清单
- **同一秒内两次备份互相覆盖**:备份目录名是秒级时间戳,`/api/restore` 的「恢复前备份」可能直接覆盖正被恢复的那个包 → 恢复到错误内容。现在目录名带毫秒

### P1 门店切换器(0.5.0 内补齐)

- **侧栏顶部新增门店切换器**:总部账号(`all_stores=true`)与多店用户可见,单店用户自动隐藏。切店只改门店上下文、由 UI 统一重拉数据,避免两处各刷一次
- **所有 `/api/*` 请求贯通 `?store=` 参数**:`api.js` 用白名单拼装,引导端点(`/api/stores`、`/api/stores/current`、登录)按约定不带;历史上「切了店还是上一个店的数据」不再出现
- **切店时清空五类缓存**:`State`、报表缓存、充值归属缓存、离线缓存、裸全局变量 —— 杜绝跨店串数据
- **`GET /api/stores` 与 `GET /api/stores/current` 新增 `all_stores` 标记**,前端据此决定切换器是否可见
- **门店上下文模块 `js/core/storeContext.js`**:前端唯一的门店状态源,内含代次守卫(登出后迟到的引导结果一律丢弃,不写 state、不持久化、不广播)与失效恢复(`403 无权访问门店` / `404 门店不存在` → 清缓存 + 重新引导)

#### 一并补掉的两处 P0 遗留坑

CHANGELOG 0.5.0 的「已知问题」原本把这两条列为 P1,本轮已修复:

- **写盘失败后内存里留下幻影数据**:`storage.load_json()` 命中缓存时返回的是**缓存对象本身**(不是副本),而 `modules/_base.py` 的 `handle_post` / `handle_put` 是**原地改**再存盘。原来「失效缓存」写在 `save_json()` 成功路径的最后一行 —— 写盘失败(磁盘满 / 权限)时根本不会执行,而失败的写入又**没有改变磁盘 mtime**,`load_json()` 的 mtime 校验拦不住 → GET 继续返回多出来的那行,重启才消失。现在失效挪进 `finally`,成功与失败都失效。新增 `tests/test_storage_cache.py` 4 项(含「退回旧实现必须失败」的反向验证)
- **`escapeHtml` 有两份、运行时生效的是弱版**:`admin.js` 顶层的函数声明加载顺序在 `js/helpers/utils.js` 之后,会覆盖 `utils.js` 的强版本,而弱版只转义 `& < >`、**不转义引号** —— 自由文本(门店名 / 物品名)一旦进到属性值位置,就能用引号把属性打断。现在删除 `admin.js` 那份,全局 `escapeHtml` 只剩 `utils.js` 的强版(连引号一起转义);属性值位置仍**一律要求**走 `escapeAttr`,作为纵深防御

### P2 表计自定义(0.5.0 内补齐)

每店**自己的表集合**:几块表、各自的名称 / 图标 / 倍率,以及电价水价与水电表倍率。

- **后端表定义参数化**:`report.py` 不再读模块级 `TABLES`,改由调用方按当前店传入;
  新增 `modules/stores/meters.py` 作为表定义与表值读取的唯一入口(`row_values` /
  `row_has_any_value` / key 规则 / 归一化与校验)
- **三个配置端点改为按店**:`GET /api/meters`、`GET /api/admin/meter`、`PUT /api/admin/meter`
  从全局 `settings.json` 改到 `stores/<id>/store.json`。改造前一家店改表名会污染全部门店
- **抄表 / 充值接受自定义表**:旧 4 表继续写记录**顶层字段**(历史数据零迁移),
  自定义表写 `meters` 字典;门店没有的表 key 一律 400
- **报表按店口径**:电价 / 水价 / 总表倍率 / 分表倍率都从 `store.json` 取
- **前端表集合动态化**:`METER_CONFIG` / `METER_KEYS` / `CHARGE_METERS` 由当前店重建;
  新增 `js/core/meterForm.js` 统一渲染 6 组表单(抄表/充值的 录入·新增·编辑)与两个记录表表头;
  报表、图表、周趋势、告警全部按表集合遍历
- **电表设置页支持增删表**,按当前店保存,标题旁显示「当前门店:xxx」
- **切门店先重载表配置再拉数据**(顺序反了就是「按上一家店的表渲染、填新店的数据」)

#### 一并修掉的坑

- **`r.get("hall")` 硬编码共 6 处**(后端)+ `r.hall != null` 若干处(前端):
  门店没有 hall 表时,整月读数会被当成「只录了水电的行」**全部跳过** →
  月报 0 度、图表空白、告警不触发,而且**不报错**。统一换成按表集合判断
- **报表缓存键要带表集合签名**:表定义变成函数参数后,同店同月换表集合会命中
  同一份缓存 → 2 表门店看到 4 表的数字
- **PUT 的「空值清空」语义**(抄表与充值):传 `{"fire": ""}` 应当清成 null,
  「没传这个字段」才保留旧值。两者合并会静默丢掉「清空某块表」这个操作
- **设置页默认 4 表一保存就 400**:校验里曾禁止表定义复用旧 4 表 key,
  而默认门店的表集合**就是**这 4 个 key。旧 4 表 key 在表定义里是合法的
  (写入时固定走顶层字段,不存在两处存值)

#### 另修掉两处既存遗留(与分店无关,收尾时处理)

- **SIGTERM 死锁**:`server.py` 的 `_shutdown()` 由 `signal.signal` 注册、跑在主线程,
  而 `serve_forever()` 也占着主线程 —— 处理器里调 `server.shutdown()` 会等
  `serve_forever` 退出,两边互等 → 进程卡死,只能 `kill -9`;
  `docker stop` 每次都要等满 10 秒超时才被强杀。现在把 `shutdown()` 丢到辅助线程,
  并在 `finally` 补 `server_close()`(否则端口要等进程退出才释放,紧跟着的重启会撞占用)。
  实测 SIGTERM 后 600ms 内退出、退出码 0
- **CSV 导入按当前店表集合**:改造前 `dataimport` 按写死的 4 表列名解析,
  2 表门店导入 4 表 CSV 时多出来的列被**静默丢掉**(「导入成功 20 条」却少一半数据)。
  现在列校验与 CSV 模板都跟着门店走,未知列**整份拒收**并列出是哪几列


### P3 总部总表(0.5.0 内补齐)

总部账号在一个页面上看清所有门店当月的用电与费用,并能横向对比。

- **新接口 `GET /api/stores/overview?month=YYYY-MM`**:遍历调用方有权限的门店,
  逐店用**它自己的**表集合与电价跑一遍月报后横向合并;返回每店的
  `total_kwh` / `total_cost` / `reading_days` / `by_meter` / 水电用量,外加合计
- **侧栏新增「门店总览」页**:表格 + 合计行 + 柱状图。入口只对
  「总部账号或可见门店 ≥ 2」显示 —— 单店用户看只有一行的总览没有信息量
- **权限按调用方门店范围**:员工看到自己那家,总部账号看到全部。不额外加主管闸 ——
  这些数据本来就在各自的可见范围内

#### 实现要点(两条都是「不报错但数字错」那类坑)

- **逐店算月报必须切换门店上下文**:`report._report_cache_key()` 用的是**当前门店**,
  不切上下文时两家「表集合相同」的店会命中同一份缓存 → 总览上数字一模一样。
  新增 `modules/stores/context.py::store_scope()`,保存/恢复**原始** thread-local 值
  (含「从未设置」),并在 `finally` 里恢复 —— 否则任何一家店抛异常,
  本请求后续的读会全部落到那家店上
- **总览表不按表出列**:各店表 key 不通用(`m1`/`m2` vs `hall`/`fire`…),
  横向比的是「总用电 / 电费 / 抄表天数 / 总表用电 / 用水」这类跨店同构指标。
  要看某家店的分表明细,去「用电报表」页切到那家店
- 单店失败不影响整体:那一行带 `error`,其余照常,接口仍 200

### 已知问题

- ~~**值班照片仍然没有自动备份**~~ → **0.5.1 已修**:照片进备份包,恢复侧同步扩展,有 round-trip 测试锁死(见 `[0.5.1]`)
- ~~**备份侧 `rglob` 任意深度,恢复侧白名单只收 3 段**~~ → **0.5.1 已修**:两侧共用 `backup_paths.classify_rel`,备份只收恢复得回来的东西
- ~~**multipart 上传 ZIP 分支不走 ZIP 校验**~~ → **0.5.1 已修**:四个解压入口统一走 `_validate_zip_safely`
- **macOS / Windows 文件系统大小写不敏感**:`stores/MAIN/readings.json` 与 `stores/main/readings.json` 在盘上是**同一个目录**。门店范围闸的**比较**已经是大小写敏感的(`"MAIN" != "main"`,越权会被拒),但**文件系统层面**的隐患仍在:注册表若同时存在 `MAIN` 与 `main` 两种写法(或有人手工在盘上造目录),总店与「同名分店」仍然指向同一份数据
- **`/api/admin/dir-listing` 前端传的是 `?dir=`、后端读的是 `?path=`** —— 目录列举功能是坏的,而且**前端零调用点**(整条功能是死的)。2026-11-27 复核确认仍在;建议下次连同 `api.js` 的封装一起删掉(需同步 `tests/test_supervisor_scope.py` 的权限断言)

### 文档

- 新增 `tests/test_stores.py`、`test_store_gate.py`、`test_store_api.py`、`test_user_stores.py`、`test_store_backup.py`、`test_store_backup_scope.py`、`test_registry_hardening.py`、`test_stores_frontend.py`、`test_store_switch_frontend.py`、`test_store_switcher_ui.py`、`test_storage_cache.py`
- P2 新增 `tests/test_meter_tables.py`、`test_meter_config_api.py`、`test_meter_config_frontend.py`、`test_dynamic_forms.py`、`test_dynamic_render.py`、`test_meter_settings_ui.py`、`test_graceful_shutdown.py`、`test_import_store_meters.py`,`test_store_overview.py`、`test_overview_frontend.py`,全量 **672 项**(存量 349 + 分店 323)

## [0.4.3] — 2026-11-12

### 修复

- **把抄表读数误填进充值栏，会把所有用电统计顶飞**（实测事故 2026-11-11）：`charges.json` 里多了一条 `date=2026-11-11` 的充值记录，四个数 `205.7 / 1706.5 / 197.6 / 138.9` **正好是当天的抄表读数**。系统照单全收，按「预付费表表底下降=用电、上升=刚到账」的口径把这笔「充值」算进了 11-11 → 11-12 区间 —— 大厅凭空多出 205.7 × 160 = **32912 度**，「每日趋势」页复制出去的单天用电变成 **89588.8 度 / ¥80629.92**（真实 1130.3 度 / ¥1017.27），2026-11 月报被顶到 **102700.7 度**（真实 14242.2 度）。物理上这笔钱不可能到账：205.7 表字若在 11-11 进表，11-12 表底应是 205.7 + 205.7 − 3.4 ≈ 408，实际抄到的是 202.3 —— 表底不升反降，钱根本没进表

  新增三条防线（前后端同一套规则）：

  1. **录入即拦截**：`POST /api/charges` / `PUT /api/charges/{id}` / 确认到账前，先拿当前抄表复核 —— 充值额和当天抄表读数一模一样（八成是抄错了栏），或归属区间的用电量离谱到超过该表历史日均 3 倍，直接 400 拒绝并提示「是不是把抄表读数填进充值栏了」。前端 `submitChargeAdd()` 也先自查，用弹窗给出可读的原因
  2. **统计自动排除**：与抄表对不上的充值不计入用电量，并在月报结果里带出 `conflicts` 供界面提示；「每日趋势」页单天复制出来的文本会追加一行 ⚠️ 提醒去「用电记录 → 充值」核对删除
  3. **余量预警同步排除**：钱没进表的充值不再算进表显余量，建议充值金额不再被顶飞

- **钱晚点才进表的充值被算错区间**（同一轮顺带修掉）：充值申请日当天抄表时钱还没到、到账日又晚于下一次抄表时，旧口径把这笔充值硬塞进「申请日 → 下一次抄表」区间，那一段用电凭空多出几万度、钱真正进表的那天反而算成 0。现在按「表底真正跳升的那一段」重新归属 —— 钱没进表的区间算真值（544 度），钱进表的区间算真值（528 度）

### 调整

- **月度报告结果新增 `conflicts` 字段**：列出与抄表对不上的充值记录（`charge_id` / `date` / `meter` / `amount` / `implied_kwh` / `reason`），界面可据此提示用户去修那条记录

## [0.4.2] — 2026-11-03

前端实时刷新三连修 + NAS 同步鉴权改造。全部是修复类改动，无破坏性变更。

### 新增

- **NAS 同步支持远端鉴权**：远端从 v0.4.1 起所有 `/api/*` 强制会话，原来的代理裸请求 `/api/admin/data-files` 必然 401。现在本机保存远端账号密码，代理先登录换 token、再带 `Authorization: Bearer` 拉取。新增 `GET/PUT /api/admin/nas-config`（主管及以上）读写凭据：GET 只回 `nas_pass_set` 布尔值、绝不回传密码；PUT 的 `nas_pass` 不传＝保持原值、空串＝明确清除。密码明文存于本机 `settings.json`，但已被 `_BACKUP_EXCLUDED_SETTINGS_KEYS` 排除，不会进备份 ZIP
- **Docker 镜像内含版本号**：`Dockerfile` 把 `MeterStats/VERSION` 复制进镜像，`server.py` 启动时读取并经公开接口 `GET /api/version` 暴露（登录页底部与侧栏都会显示）。CI 同时推送 `latest` 与 `0.4.x` 两个标签，二者指向同一 digest
- **Docker 一键升级脚本**：`scripts/docker-update.sh` —— 拉取新镜像、重建容器，并打印更新前后的版本号对比；兼容 `docker compose`（v2）与 `docker-compose`（v1，DSM 6/7.0）

### 修复

- **余量预警卡不实时刷新**：`renderChargeAlert()` 只在 `renderAll()` 里被调用，而录入/修改/删除抄表、确认充值走的都是 `refreshAndRender()` → 数据更新了但卡片没重绘，表现为「已录入今日抄表，『含 N 度已到账未抄表』的绿色提示却不消失」。已在 `refreshAndRenderTables()` 同步 `CURRENT_*` 之后重绘预警卡
- **「每日趋势」页永远显示空态、概况卡全空**：`renderTrendChart()` 的空态分支用 `ctx.canvas.parentElement.innerHTML = …` 渲染空态，把整个 `<canvas id="chart-trend">` 从 DOM 里**永久删掉**；之后每次调用都在下一行 `getContext` 处抛 `TypeError(null.getContext)`，而调用方（`renderAll` / `_afterSectionShown`）都用 `try/catch` 静默吞掉，所以控制台一片干净、页面却是坏的。触发条件正是 App 重启后首屏 snapshot 401 → `renderAll()` 带着空数组调用 → canvas 当场被删，登录后再也回不来。现在 canvas 与空态节点并存、只切换显隐，canvas 缺失时可自愈重建
- **抄表列表月份下拉与表格内容对不上**：`renderAll()` 首屏先渲染表格（第 2 步）、后填月份下拉（第 6 步），表格过滤读到的是空值 → 不过滤 → 渲染出**所有月份**的记录；下拉随后被填成 2026-11，表格却没跟着重绘。现在 `refreshMonthSelectors()` 填完 `#record-month` 立即重绘三张表
- **水电迁移提示整条链路是死的**：`reports.js` 调用 `Api.adminTools.migrateWaterStatus()` / `Api.adminTools.migrateWater()`，而 `Api.adminTools` 对象根本不存在（2026-10-24 模块化重构遗留），每次页面加载抛 TypeError。已改到 `Api.migrate.*`
- **NAS 同步一次就把远端凭据冲掉**：`handle_post_sync_from_nas` 的 `settings.json` 分支原本整份覆盖，而远端并不知道本机的 `nas_sync_*` / `backup_dir` 字段 → 同步一次凭据即失效。改为走 `_merge_settings_after_restore()` 合并
- **NAS 同步后读到旧数据**：同步写入后失效 storage 文件缓存与月报缓存

### 调整

- **Docker 升级方式纠正**：README.Docker.md / README.md 原写 `docker compose down && docker compose up -d`，这**不会拉取新镜像** —— 本地已有镜像时 Docker 不会去查仓库，这就是「镜像没有新版本提示」的根源。正确姿势是 `docker compose pull && docker compose up -d`
- 根 `docker-compose.yml` 的头部注释与实际 image 标签对齐（该文件用的是本地构建标签 `meter-stats:local`，不是 `latest`）

### 文档

- 新增 `tests/test_nas_sync.py`（18）、`tests/test_alert_refresh.py`（3）、`tests/test_frontend_refresh.py`（7），全量 **147 项**

## [0.4.1] — 2026-11-03

一次合并发布：登录从"界面遮罩"改为真正的访问控制，充值统计口径改为按**实际到账时间**归属，余量计入**已到账但还没抄表**的充值。

### 破坏性变更

- 除 `GET /api/health`、`GET /api/version`、`POST /api/auth/login` 三个白名单端点外，**所有 `/api/*` 请求都必须携带有效会话 token**，否则返回 `401 {"error":"未登录或会话已过期,请重新登录"}`。此前抄表、充值、物品、申购、工作记录、报表、快照、导出等读写接口不带 token 也能访问和提交——任何绕过界面直接调接口的脚本/curl 都需要先登录取 token
- token 支持 `?token=` 查询参数、`Authorization: Bearer` 头、`meter_token` Cookie 三种方式；`<img src>` / `<a href>` 这类带不了请求头的访问改用查询参数，图片地址由 `getDutyImageUrl()` 自动拼接
- 升级后需重新登录一次；`ENFORCE_AUTH` 仅作单元测试内部开关，生产不读环境变量，无法从外部关闭

### 新增

- **接口级鉴权 + 角色分层**：统一在 `routing._auth_gate()` 拦截；删除类操作需主管或管理员，`/api/admin/users` 仅管理员（此前任何登录用户都能新建管理员账号自我提权），审计日志、数据文件、目录列表、NAS 同步、备份删除/恢复、电价倍率与图片目录配置需主管及以上；员工保留录入与编辑
- **登录页显示版本号**：底部显示「版本 v0.4.1」（读 `/api/version`，无需登录；取不到时自动隐藏）
- **余量计入已到账未抄表的充值**：预付费表钱打进表后余额立刻生效，却要等下次抄表才进读数；现在余量 = 最新读数 + 已到账但尚未反映进读数的充值，预警卡与充值计算器同时标注来源（如「含 33600 度已到账未抄表（2026-11-02 抄表 27.1 表字）」）
- **抄表后发现表底上升且无充值记录时主动追问**：保存成功后提示「充值数据是否没录入？」，点「去补录充值」自动切到 充值 Tab 并打开新增表单——**日期填成表数异常那天**，各表充值数按「上升量 + 该段日均消耗」估算并取整到十位，备注写明来源；若该区间只有待确认申请，则提示「有充值待确认到账」并跳到充值 Tab 去确认
- 测试：新增 `test_auth_enforcement.py`（17）、`test_login_rate_limit.py`（8），归属规则用例 7 个，全量 **119 项**

### 修复

- **表数上升提醒点确认后不保存**：抄表弹「表数上升提醒」时，点「已充值，继续保存」只处理了取消分支、确认分支没有接续保存流程——弹窗关掉、数据没写进库、仍停在新增抄表界面，再点提交又弹同样提醒，形成死循环
- **任何人可免密码进入系统**：登录失败时后端返回 HTTP 200 + `{ok:false}`，前端 `doLogin` 从不检查 `res.ok`，把 `undefined` 当 token 并隐藏登录页；叠加上面的接口不鉴权，界面数据照常加载。现在只有同时拿到 `token` 和 `user` 才放行
- **密码输错一次就锁定 5 分钟**：限速把"是否在冷却期"写成 `if failed_attempts:`，失败记录时间戳就是刚刚，必然触发冷却，后面 `>= 5 次` 的阈值永远执行不到；且尝试记录只保留 60 秒，真触发锁定后 60 秒也会失效。现在 1 分钟内连续错满 5 次才锁 5 分钟，锁定状态独立记录、按用户名隔离，登录成功即清
- **充值被当成已用电量，日均虚高几十倍**：旧口径 `(上次, 本次]` 无条件把本次抄表当天的充值并进这段用电量——大厅真实 656 度/天被算成 34256 度/天、可用 0.1 天「预计今天断电」、建议充值 ¥1,136,822。改为**按表底实际跳变 + confirmed_at 归属每一笔充值**（前后端同一套规则）：到账日当天抄表且表底上升→归上一段；当天没上升→归下一段；落在两段中间→归该区间；之后没抄表→暂不归属。该口径精确复现 2026 年 6 月 Excel 核对过的 **71,226.1 度**
- **余量漏掉已到账的充值**：11-02 那笔 210 表字（33600 度）充完，预警仍显示只剩 4336 度、6.6 天；修正后大厅 37,936 度、约 58 天。与归属引擎同源，补录抄表后不会重复累加
- **手动录入充值只要填包厢就静默失败**：`charges.js` 字段 id 写成 `charge-private-room`，页面实际是 `charge-private_room`，`getElementById` 取 null 后读 `.value` 抛异常；侧栏表单与新增弹窗两条路径都提交不了
- **`build-app.sh release --install` 每次在收尾阶段无声中断**：`INSTALL_PARENT` 与 `BUNDLE_PARENT` 同为 `/Applications`，那段"同步到 /Applications"实为把文件复制给自己，`cp` 报 "are the same file" 被 `set -e` 掐断，后面的 runtime 覆盖从未执行；现在跳过自拷贝并把复制失败改为显式告警（该脚本在 `.gitignore` 内，只对本机生效）

### 调整

- 充值归属判断依据从记录日期改为**实际到账日**（`confirmed_at`；11-02 提申请、11-03 打款到账按 11-03），无该字段的历史记录退回记录日期
- 充值记录列表的月份筛选、「本月充值次数 / 充值度数 / 充值金额」统一按到账日归月（`chargeEffectiveDate()`）；表格日期列仍显示申请日，作为记录标识

### 文档

- `AGENTS.md` 补接口鉴权架构、充值与用电归属口径（含 71226.1 度回归基准），Pitfalls 增加 `build-app.sh` 会清空 Application Support 的警示

## [0.3.5] — 2026-11-02

小幅更新：充值计算器扣减表显余量，余量足够的表不再多充。

### 新增

- 充值计算器把每块表最新抄表读数当作表显余量（表字）参与计算：需充值 = 预充天数 × 日均 − 余量×倍率；余量足够时该表建议 0 并标记「✓ 余量足够，本次无需充值」，不再越充余量越多
- 卡片显示余量来源（表字数、折算度数、抄表日期）；「可用天数」改为真实值——余量足够时显示纯余量可用天数，需充值时显示充后可用天数；手动改表读数同样把余量计入
- 四表建议均为 0 时提交申请给出明确提示「无需提交充值申请」

## [0.3.4] — 2026-11-02

小幅更新：Release 说明统一为 GitHub 自动生成的更新日志格式。

### 调整

- release notes 末尾改为 GitHub「自动生成更新日志」同款 `**Full Changelog**` 版本对版本对比链接（替换原先指向提交 SHA 的「完整代码改动」链接）；补发旧版本时自动取版本号小于当前的最大 tag，避免生成倒序对比
- 已有 v0.1.1 – v0.3.3 六个 release 的说明同步补齐该链接

## [0.3.3] — 2026-11-02

小幅更新：每日趋势页数据实时刷新 + 发布版本号源头统一。

### 修复

- 录入抄表/充值后，每日趋势页（趋势图、统计卡、单天下拉、单天复制）立即反映最新数据，无需刷新网页或重新登入
- CI 发布版本号统一读 `MeterStats/VERSION`（与 Docker 构建同源），删除过期的根目录 `VERSION`，修复 GitHub Release 版本倒退为 v0.3.0、v0.3.1/v0.3.2 发布记录缺失的问题

## [0.3.2] — 2026-11-02

小幅更新：抄表表数上升提醒。

### 新增

- 抄表提交时自动比对上一条记录：若有表读数不降反升，弹窗提醒确认「本次充值是否已录入」以及「是否录入了错误的字段（如把 A 表的数填到 B 表）」，可选择「已充值，继续保存」或「修正」返回表单重新填写；表数下降或持平不打扰

## [0.3.1] — 2026-11-02

物品管理体验迭代：批量录入、备注图片、借还记录删除与列表图片悬停预览。

### 新增

**物品管理**

- 新增弹窗底部新增「批量」勾选框：勾选后点「新增」弹窗不关闭、只清空输入字段，适合连续录入多个物品
- 备注支持上传图片（最多 3 张，与申购页同一套上传/预览组件），文件名前缀 `item-note-`
- 物品列表备注列显示图片缩略图；借出/归还历史的借出人、归还人、借出照片、归还照片缩略图同样支持
- 借出/归还记录可删除：`DELETE /api/items/{id}/lend/{record_id}`，仅管理员/主管；删除未归还完的记录时，未归还部分自动从 `lent_qty` 扣回，可借数量保持正确

**图片预览**

- PC 端鼠标悬停缩略图即浮动显示大图（跟随鼠标、靠近屏幕边缘自动翻转）；移动端（无 hover 能力）自动禁用，保留点击开灯箱

### 修复

- 借出弹窗「借出数量」预填全部可借数量并自动聚焦全选（此前打开为空，数量输入框在 Safari/WKWebView 不显示步进箭头，观感如同不可编辑）；借出/归还数量输入框加 `step="any"` 支持任意数值
- 补上 `.del-btn` 按钮样式（此前全项目 4 处删除按钮均无样式定义，依赖浏览器默认外观）
- 移动端：表格内小按钮（删除/借出）加大触控区；弹窗按钮区允许换行

## [0.3.0] — 2026-10-25

模块化重构完成后的第一个稳定版本。侧栏、报表、设置、图片上传、备份系统全面重做，并修复了十几处重构过程中丢失的绑定与调用。

### 新增

**界面**

- 侧栏固定 12 项、四字命名：用电记录 / 物品记录 / 申购记录 / 工作记录 / 每日趋势 / 每周汇报 / 月度报告 / 年度汇总 / 用户管理 / 电表设置 / 数据管理 / 权限管理
- 用电记录合并为三 Tab：📝 抄表 / ⚡ 充值 / 💧 水电
- 四张报表页统一为「概况卡 + 图表 + 明细表」结构
- 系统设置拆成四页：用户管理 / 电表设置 / 数据管理 / 权限管理
- 顶部状态条只在「用电记录」页显示，其他页面隐藏
- 侧栏底部显示版本号 `v0.3.0`

**图片上传**

- 图片入口下沉到具体字段：借出人 / 归还人 / 申购物品名称 / 工作记录故障信息 / 处理方案
- 必填校验放宽为「文字或图片满足其一」，只传照片也能提交
- 工作记录新增「故障信息」必填字段（textarea），支持文字 + 图片同时填写，表格同步新增该列
- 申购新增弹窗只保留物品名称后一个图片入口，备注恢复纯文本
- 上传前自动压缩：最长边 1600px、JPEG 质量 0.82；小于 200KB 的原图跳过
- 文件名带来源前缀，便于在图片目录里区分：`lend-` / `return-` / `purchase-name-` / `purchase-note-` / `duty-note-` / `duty-handle-`，格式 `{scope}-{毫秒时间戳}{ext}`
- 表格对应列显示缩略图，点击可放大

**备份**

- 「备份与恢复」卡片合并为单一「保存」按钮，一次提交备份目录 + 保留个数
- 自动备份保留策略从「保留天数」改为「保留个数」，默认保留最新 5 个
- 修改保留个数后立即清理超出的旧备份，不用等下次备份
- 备份列表每项支持「⬇️ 下载」

**Docker**

- `docker/entrypoint.sh` 自动注入 `METER_DOCKER` / `METER_BACKUP_DIR` / `METER_IMAGE_DIR`
- Docker 环境下备份目录、图片目录由环境变量控制，UI 自动锁定并显示 `🔒` 提示

### 修复

**macOS 应用内图片选择完全无反应**

三层问题叠加，逐一修复：

1. `wv.uiDelegate = WebViewUIDelegate()` —— `uiDelegate` 和 `navigationDelegate` 都是 **weak** 引用，对象创建完当场释放变 nil。改用静态容器持有。
2. `PickFileHandler` 存了 `weak var webView`，注册时传 `nil`，`evaluateJavaScript` 从来没执行过（备份恢复桥也从没工作过）。改用 `message.webView`。
3. `<input type="file">` 在 WKWebView 里即便 delegate 接上也不可靠。

最终方案：**完全绕开 web 文件选择器**，所有 📷 走原生桥 `macOSPickImage` —— Swift 弹 `NSOpenPanel`、原生压缩、base64 回传，JS 转 File 上传。浏览器无此 handler 时自动回退到 `input.click()`，网页行为不变。

**备份与恢复**

- 自动备份开关 `settings.auto_backup` 没有任何代码读取，关掉也照样备份 → 现在两处备份线程都尊重该开关
- 「今天已备份就跳过」的判断看的是临时目录，而该目录打包完即删，导致每次启动都重做一遍 → 改判最终 ZIP
- 前端 `setBackupRetention` 传的参数名是 `retention_days`，后端读 `retention_count`，静默失败、永不生效 → 参数名对齐
- 「选择目录」按钮实际只把一个输入框 `display:block`，根本不弹面板；且 `BackupDirHandler` 同样中了 `weak var webView` 的坑 → 改走桥 `pickBackupDir`

**图片目录**

- `pickImageDirInput()` 往 `#image-dir-raw` 写值，而 HTML 里没有这个元素 → 一点就抛 `Cannot set properties of null`，按钮完全没反应
- 与备份卡片共用 `window.__backupDirChosen` 回调，互相覆盖 → 拆成独立的 `__imageDirChosen`，Swift 端用 `kind` 参数区分标题与回调
- 显示格式和按钮文案与备份卡片不一致 → 统一为 `📁 路径` + `📂 选择目录` / `保存`
- placeholder 原写「留空 = 默认」，但后端要求图片目录必须在数据目录内 → 文案修正

**其他重构回归**

- 弹窗取消/提交整段绑定丢失 → 新建 `js/modules/modal_bindings.js` 集中管理
- 模型名 `renderAll()` / `refreshAndRender()` 缺失
- 借还历史不显示 —— 记录挂在 `item.lend_records`，`refreshItems()` 漏调 `renderLendHistory()`
- 申购删除后不刷新表格
- 工作记录字段名与后端不符（`type` vs `duty_type`、`time` vs `record_time` 等）
- 物品列表 `limit=0` 被 `max(1, ...)` 强制成 1，导致「新增后看不到」
- 充值汇总恒为 0 —— 硬算当前自然月，改为按所选月份
- 每周汇报图表静默不渲染 —— `#chart-weekly-bar` 容器不存在
- 单个天数复制按钮未绑定事件
- 月度水电区块被误移出月报，已移回

### 变更

- 申购「购买」后同时保留两条记录：原申购记录置为 `purchased`（留档「申请过什么」），另新增 `kind='purchase'` 记录带 `ref_id`，仅勾选「同时添加到物品记录」才累加库存
- Docker 镜像基础环境不变，无需重建；`docker compose pull && docker compose up -d` 即可升级

### 已知限制

- macOS `.app` 为 ad-hoc 签名，未签名应用首次打开可能被 Gatekeeper 拦截，需 `xattr -dr com.apple.quarantine` 或右键 → 打开
- 单窗口截图 `screencapture -l <id>` 在部分 macOS 版本被拒，自动化测试只能用全屏截图 + 裁剪

---

## [0.2.0] — 2026-10-20

- 前端 JS 按功能拆分到 `js/` 目录
- 后端 handler 按业务域拆分到 `modules/`
- 修复模块化重构后登录空白、数据目录错乱等问题

## [0.1.0] — 2026-08-27

首个可用版本：抄表 / 充值 / 报表 / 物品 / 申购 / 工作记录，macOS `.app` 与 Docker 双端部署。
