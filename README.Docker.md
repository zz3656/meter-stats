# 📊 工程部管理系统 — Meter Stats

> 面向酒吧工程部的电表数据管理工具。**支持多门店**(每店一套表集合与电价、员工按门店授权、门店总览),另含抄表、充值、月度/年度报表、物品借还、申购、值班工作记录,字段级图片上传,三级权限。Docker 一键部署,浏览器直接访问。

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Python](https://img.shields.io/badge/Python-3.11-blue.svg)](https://www.python.org/)
[![Image Size](https://img.shields.io/docker/image-size/zz3656/meter-stats/latest?label=image%20size)](https://hub.docker.com/r/zz3656/meter-stats)
[![Platforms](https://img.shields.io/badge/platforms-linux%2Famd64%20%7C%20linux%2Farm64-brightgreen.svg)](https://hub.docker.com/r/zz3656/meter-stats)

---

## 🚀 快速开始

### Docker Compose(推荐)

```yaml
services:
  meter-stats:
    image: zz3656/meter-stats:latest
    container_name: meter-stats
    restart: unless-stopped
    ports:
      - "8765:8765"
    volumes:
      - ./data:/data
    environment:
      - TZ=Asia/Shanghai
      - METER_PORT=8765
      - METER_DATA_DIR=/data
      - METER_DOCKER=1
      - METER_BIND=0.0.0.0
      - METER_INITIAL_PASS=admin123
```

```bash
docker compose up -d
```

访问 **http://localhost:8765**,默认账号 `admin` / `admin123`。

### Docker Run

```bash
docker run -d --name meter-stats -p 8765:8765 \
  -v $(pwd)/data:/data \
  -e TZ=Asia/Shanghai -e METER_INITIAL_PASS=your-password \
  --restart unless-stopped \
  zz3656/meter-stats:latest
```

---

## ✨ 核心功能

- 🏪 **多门店** — 单实例跑多家店:每店独立数据目录、**可自定义表集合与电价**,侧栏一键切店;总部账号跨店、分店员工绑定本店;门店总览横向对比各店用电与费用
- ⚡ **抄表管理** — 每店可自定义表集合(默认 4 块:大厅/消防/包厢/空调),月底水电录入(总表/分表/水表)
- 💰 **充值记录** — 按当前门店的表集合分别充值,实时余量预警 + 建议充值金额
- 🧮 **充值计算器** — 按预充天数自动计算需充值表读数 + 金额
- 📊 **报表分析** — 每日趋势 / 月度报告 / 水电月报 / 年度汇总
- 📦 **物品借还** — 借出/归还流水,支持部分归还;借出人可填名字或直接传照片
- 🛒 **申购管理** — 申购 → 确认购买 → 自动入库(可选是否同时入库)
- 🔧 **值班工作记录** — 故障信息必填,支持文字 + 照片同时填写
- 🖼️ **图片上传** — 图片归到具体字段(借出人/归还人/申购名称/故障信息/处理方案),上传自动压缩,表格显示缩略图
- 🔐 **三级权限** — 员工 / 主管 / 管理员;**账号可绑定门店,越权一律 403**
- 💾 **自动备份** — 启动时 + 每日 0 点备份,按**保留个数**清理(默认最新 5 个),支持手动备份/恢复/下载;**含全部门店与值班照片**

---

## 📋 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `TZ` | `Asia/Shanghai` | 时区 |
| `METER_PORT` | `8765` | 服务端口 |
| `METER_BIND` | `0.0.0.0` | 监听地址 |
| `METER_DATA_DIR` | `/data` | 数据持久化目录 |
| `METER_DOCKER` | 自动检测 | 标记 Docker 环境(锁定备份/图片目录编辑) |
| `METER_INITIAL_ADMIN` | `admin` | 初始管理员用户名 |
| `METER_INITIAL_PASS` | `admin123` | 初始管理员密码(**首次生效**) |
| `METER_BACKUP_DIR` | `backup` | 备份目录(相对 `METER_DATA_DIR`) |
| `METER_IMAGE_DIR` | `images` | 图片目录(相对 `METER_DATA_DIR`) |

---

## 🔄 升级

```bash
docker compose pull && docker compose up -d
```

> **为什么不能只写 `docker compose up -d`？**
> Docker **从不会主动检查远端仓库有没有新镜像**。只要本地已经存在 `zz3656/meter-stats:latest`
> 这份镜像,`up -d` 就会直接拿本地这份用,既不提示、也不拉取——所以你看不到"有新版本"的提示。
> 只有显式 `pull` 才会去比对仓库里的 digest 并下载新镜像,`up -d` 随后发现镜像 ID 变了会自动重建容器。
> 过去常见的"先 `docker rmi` 删掉本地镜像再 `up`" 之所以有效,是因为删掉之后本地没有了,
> `up` 才会被动去拉——但那不是必要步骤,直接 `pull` 就行。
>
> 数据存放在挂载卷里,升级不会丢失。升级后需重新登录一次(会话在服务端内存,重启即失效)。

### 从 0.4.x 升级到 0.5.x:数据布局会自动迁移

0.5.0 起数据从「数据根目录」搬到「每店一个目录 `stores/<id>/`」,首次启动自动完成:

- 顶层 6 个数据文件 + `images/` **复制**到 `stores/main/`;**顶层原文件保留**作回滚副本;迁移前自动打完整备份
- 幂等(完成标记 `stores/main/.migrated`),中途失败下次启动补做;备份失败则放弃迁移、继续以单店模式运行
- 回滚:停服 → 删 `stores/` → 从备份恢复顶层文件 → 用 0.4.x 镜像启动
- **升级前请先备份数据卷**:
  ```bash
  docker run --rm -v "$PWD/data":/data -v "$PWD":/backup alpine \
    tar czf /backup/meterstats-data-$(date +%Y%m%d).tgz -C /data .
  ```
- 若「图片目录」设置里还是老的 `/data/images`,建议清空(全局覆盖项,留着会让所有门店照片混在同一目录)
>
> 想确认当前跑的是哪个版本:
> ```bash
> curl -s http://localhost:8765/api/version    # → {"version":"0.4.2"}
> ```
> 镜像同时推送了 `latest` 与 `0.4.x` 两个标签(同一 digest),需要锁定版本时把 compose 里的
> `image:` 改成 `zz3656/meter-stats:0.4.2` 即可。

一键升级(含更新前后版本对比,兼容 `docker compose` v2 与 `docker-compose` v1):

```bash
bash scripts/docker-update.sh          # 在仓库根目录执行
bash scripts/docker-update.sh docker/docker-compose.yml   # 指定 compose 文件
```

---

## 📄 许可证

[MIT License](https://opensource.org/licenses/MIT)

## 更新历史

## 📦 工程部管理系统 v0.5.15

提交 `dc4bff7`

**升级 Docker 容器**:
```bash
docker compose pull
docker compose up -d
```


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

### ⬆️ 升级

⚠️ **建议升级**:本次包含问题修复
- 🍎 macOS:下载下方 DMG 覆盖安装
- 🐳 Docker:`docker compose pull && docker compose up -d`
- 🌐 Web:浏览器强制刷新 (`Ctrl/Cmd+Shift+R`)

---

**Full Changelog**: https://github.com/zz3656/meter-stats/compare/v0.5.14...v0.5.15

