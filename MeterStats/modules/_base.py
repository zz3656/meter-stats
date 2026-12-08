"""handler 基类 — 消除各 model handler 重复的 _get / _save / _get_data_paths。

用法:
    from modules._base import JsonModelHandler

    class ItemsHandler(JsonModelHandler):
        model = "items"

    handle_get_items = ItemsHandler.handle_get  # /api/items 列表
    handle_post_items = ItemsHandler.handle_post

如需自定义校验/转换，复写 _validate_post / _to_row 即可。

额外工具:
    get_data_paths()  — 全局获取 DATA_PATHS
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from urllib.parse import parse_qs

from storage import load_json, save_json, get_lock, log
from utils import send_json, read_body
from contextlib import contextmanager


def get_data_paths() -> dict:
    """全局获取当前门店的 DATA_PATHS 映射。

    多门店布局下按当前门店解析;单店布局下原样返回 app_handler.DATA_PATHS。
    """
    from modules.stores.context import current_store_paths
    return current_store_paths()


def _parse_pagination(path: str) -> tuple[int, int]:
    """从查询参数解析分页: ?page=1&limit=50 → (page, limit)。默认 page=1, limit=0(无限制)。"""
    qs = parse_qs(path.split("?", 1)[-1] if "?" in path else "")
    try:
        page = max(1, int(qs.get("page", ["1"])[0]))
    except (ValueError, IndexError):
        page = 1
    try:
        # ⚠️ 必须是 max(0, ...)：0 表示「无限制」。原来写成 max(1, ...)，
        # 导致不带 limit 参数的请求被强制成 limit=1 —— 只返回第一条数据。
        # 症状：新增物品/工作记录后列表永远只显示 1 条，看起来像"没保存上"。
        limit = max(0, int(qs.get("limit", ["0"])[0]))
    except (ValueError, IndexError):
        limit = 0  # 0 = 无限制
    return page, limit


def _paginate(data: list, page: int, limit: int) -> tuple[list, int]:
    """分页数据。返回 (page_data, total_count)。"""
    total = len(data)
    if limit <= 0:
        return data, total
    start = (page - 1) * limit
    end = start + limit
    return data[start:end], total


class _Mutation:
    """_mutation() 的载体:`.data` 是当前数据,`.commit = False` 可放弃写入。"""

    __slots__ = ("data", "commit")

    def __init__(self, data: list) -> None:
        self.data = data
        self.commit = True


class JsonModelHandler:
    """JSON 模型 CRUD 基类，子类只需声明 model 名称。

    安全说明:子类必须声明 `updatable_fields` 白名单,未在白名单中的字段在 PUT 中
    会被忽略。这样可避免"默认开放"的 bug——以前基类默认接收任意 body 字段,
    攻击者可注入未预期的字段(如 `role: admin` 之类)。

    定制途径(优先级从高到低):
    1. 复写 `_update_fields(existing, body)`:完全自定义字段处理逻辑。
    2. 仅声明 `updatable_fields = {...}`:基类只接受白名单中的字段。
    3. 什么都不写:将拒绝所有 PUT 更新(返回 500 + 提示错误)。这避免了
       "默认接收任意字段"的安全隐患。
    """

    model: str = ""  # 子类必须覆盖, e.g. "items" / "readings" / "duty"
    updatable_fields: frozenset = frozenset()  # 白名单

    # ------- 数据路径 -------
    @staticmethod
    def _get_data_paths() -> dict:
        """从 context 模块读取当前门店的数据路径映射。"""
        return get_data_paths()

    def _path(self) -> Any:
        return self._get_data_paths().get(self.model)

    def _load(self) -> list:
        return load_json(self._path(), [])

    def _save(self, data: list) -> None:
        lock = get_lock(self.model)
        with lock:
            save_json(self._path(), data)

    def _save_unlocked(self, data: list) -> None:
        """写盘但**不加锁** —— 只能由已经持有本模型锁的代码调用(_mutation 内部)。"""
        save_json(self._path(), data)

    @contextmanager
    def _mutation(self) -> "object":
        """在模型锁内完成「读 → 改 → 写」的原子操作。

        为什么需要:`load` / `save` 各自只保证**单步**原子性。跨两步的复合操作
        (追加一行、删一行、改字段)如果不在同一把锁里,两个并发请求会各自读到
        N 行、各自写回 —— 后写的那次把前一次的改动整个覆盖掉,而**双方都收到
        `ok: true`**。这就是经典的 lost update:数据静默少一条,事后无法追溯。

        用法(默认提交;要放弃写入就把 commit 置 False):
            with self._mutation() as m:
                m.data.append(row)
                if 条件不满足:
                    m.commit = False
        """
        lock = get_lock(self.model)
        with lock:
            mut = _Mutation(self._load())
            yield mut
            if mut.commit:
                self._save_unlocked(mut.data)

    # ------- 通用 CRUD -------
    def handle_get(self, handler, path_clean: str = "") -> None:
        """GET 列表接口，支持可选分页: ?page=1&limit=50。
        无分页参数时返回全部数据(向后兼容)。
        有分页时返回 { data: [...], total: N, page: M, limit: L }。
        """
        data = self._load()
        page, limit = _parse_pagination(path_clean)
        if limit <= 0:
            # 无分页: 向后兼容，直接返回列表
            send_json(handler, 200, data)
        else:
            page_data, total = _paginate(data, page, limit)
            send_json(handler, 200, {
                "data": page_data,
                "total": total,
                "page": page,
                "limit": limit,
            })

    def handle_post(self, handler, path_clean: str = "") -> None:
        body = read_body(handler)
        row, err = self._create_row(body)
        if err:
            send_json(handler, 400, {"error": err})
            return
        # 读-改-写必须在同一把锁里:否则并发两写会互相覆盖(lost update)
        with self._mutation() as mut:
            mut.data.append(row)
        log(f"  ++ 新增{self.model} {row.get('id', '')}")
        send_json(handler, 200, {"ok": True, "row": row})

    def handle_put(self, handler, path_clean: str = "") -> None:
        """PUT /api/<model> 或 /api/<model>/{id}。

        - 无 id 段 → 走 create（兼容旧 PUT-as-add 语义）
        - 有 id 段 → 走 update
        """
        rid = self._extract_id(path_clean)
        body = read_body(handler)

        if not rid:
            row, err = self._create_row(body)
            if err:
                send_json(handler, 400, {"error": err})
                return
            with self._mutation() as mut:
                mut.data.append(row)
            log(f"  ++ 新增{self.model} {row.get('id', '')}")
            send_json(handler, 200, {"ok": True, "row": row})
            return

        # 更新也必须在锁内完成「查找 → 改字段 → 写回」
        with self._mutation() as mut:
            existing, idx = self._find_by_id(mut.data, rid)
            if existing is None:
                mut.commit = False
                send_json(handler, 404, {"error": f"未找到 {rid}"})
                return

            # 优先级 1:子类提供 _update_fields(existing, body) → 完全自定义
            updater = getattr(self, "_update_fields", None)
            if updater:
                updater(existing, body)
            elif self.updatable_fields:
                # 优先级 2:子类仅提供白名单 → 只接受白名单中的字段
                # id 始终不允许通过 PUT 修改(避免主键冲突)
                for k in self.updatable_fields:
                    if k in body:
                        existing[k] = body[k]
            else:
                # 优先级 3:子类既无 _update_fields 又无 updatable_fields
                # → 拒绝所有更新,避免默认接收任意 body 字段的安全隐患。
                mut.commit = False
                log(f"  [WARN] {self.model} handler 未声明 updatable_fields,拒绝更新 {rid}")
                send_json(handler, 500, {
                    "error": f"{self.model} handler 未声明 updatable_fields 白名单,拒绝更新以保证安全",
                })
                return

            mut.data[idx] = existing
        log(f"  OK 更新{self.model} {rid}")
        send_json(handler, 200, {"ok": True, "row": existing})

    def handle_delete(self, handler, path_clean: str = "") -> None:
        rid = self._extract_id(path_clean)
        with self._mutation() as mut:
            kept = [r for r in mut.data if str(r.get("id")) != rid]
            if len(kept) == len(mut.data):
                mut.commit = False
                send_json(handler, 404, {"error": f"未找到 {rid}"})
                return
            mut.data[:] = kept
        log(f"  -- 删除{self.model} {rid}")
        send_json(handler, 200, {"ok": True})

    # ------- 子类可复写 -------
    def _create_row(self, body: dict) -> tuple[Optional[dict], Optional[str]]:
        """子类复写以做校验 + 构造 row。返回 (row, None) 或 (None, err_msg)。"""
        return None, "子类必须实现 _create_row"

    # ------- 工具 -------
    @staticmethod
    def _extract_id(path_clean: str) -> str:
        """/api/items/abc123 → abc123；无 id 段返回空串。"""
        if not path_clean:
            return ""
        parts = path_clean.split("/")
        # 期望: ["", "api", "<model>", "<id>?", ...]
        return parts[3] if len(parts) >= 4 else ""

    @staticmethod
    def _find_by_id(data: list, rid: str) -> tuple[Optional[dict], Optional[int]]:
        for i, r in enumerate(data):
            if str(r.get("id")) == rid:
                return r, i
        return None, None

    @staticmethod
    def _gen_id(prefix: str = "") -> str:
        ts = datetime.now().strftime("%Y%m%d%H%M%S")
        return f"{prefix}-{ts}" if prefix else ts
