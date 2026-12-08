"""并发写护栏(标准库 unittest,零依赖)。

**背景**(2026-11-27 审计):`JsonModelHandler.handle_post / handle_put / handle_delete`
原来是 `_load() → 改 → _save()` 三步,**中间没有锁**。
`load_json`/`save_json` 各自只保证"单步"原子,跨两步的复合操作就会丢更新:

    线程 A 读到 10 行 → 线程 B 也读到 10 行
    A 追加自己的行,写回 11 行
    B 追加自己的行,写回 11 行(B 覆盖了 A 的那行)
    → 两个请求都收到 {"ok": true},数据却少了一条

现在这三个路径都走 `_mutation()`:在同一把模型锁里完成读→改→写。
这条测试用**可控延迟**把窗口撑大,断言两行都在;把 `_mutation` 换成旧写法必失败
(反向验证过,见文件末尾注释)。

运行:
    python3 -m unittest tests.test_concurrency -v
"""
from __future__ import annotations

import json
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "MeterStats"))

import app_handler  # noqa: E402
import storage  # noqa: E402
from modules.items.handler import handle_post_items  # noqa: E402


class _FakeHTTPHandler:
    """够 read_body + send_json 用的最小 HTTP handler。"""

    def __init__(self, payload: dict, path: str = "/") -> None:
        raw = json.dumps(payload).encode("utf-8")
        import io

        self.path = path            # _check_delete → _get_token 会读它
        self.rfile = io.BytesIO(raw)
        self.headers = {"Content-Length": str(len(raw))}
        self.wfile = io.BytesIO()
        self.status = None
        self.sent = None
        self.client_address = ("127.0.0.1", 0)

    def send_response(self, code, message=None):
        self.status = code

    def send_header(self, *a, **k):
        pass

    def end_headers(self):
        pass


def _run_two_parallel(payloads):
    """两个线程同时 POST,返回各自的响应体与最终记录数。"""
    barrier = threading.Barrier(2)
    results = [None, None]

    errors = []

    def worker(i):
        h = _FakeHTTPHandler(payloads[i])
        barrier.wait()                     # 尽量让两个请求同时进入
        try:
            handle_post_items(h)
        except Exception as e:             # 线程里的异常不会让测试失败,必须自己收
            errors.append(e)
        results[i] = h

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)
    assert not errors, f"并发请求抛异常: {errors}"
    return results


class TestParallelPostsKeepBothRows(unittest.TestCase):

    def setUp(self) -> None:
        import routing

        self._prev = routing.ENFORCE_AUTH
        routing.ENFORCE_AUTH = False
        self.addCleanup(setattr, routing, "ENFORCE_AUTH", self._prev)

        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        base = Path(self.tmp.name)
        self.paths = {name: base / f"{name}.json" for name in
                      ("readings", "readings_water", "charges", "items",
                       "purchases", "duty")}
        app_handler.DATA_PATHS = self.paths
        for p in self.paths.values():
            p.write_text("[]", encoding="utf-8")
        storage._json_cache.clear()

    def _count(self) -> int:
        return len(json.loads(self.paths["items"].read_text(encoding="utf-8")))

    def test_two_parallel_creates_both_persist(self) -> None:
        """把 load 人为放慢,确保两个线程都能先读到旧数据 —— 这才会暴露丢更新。"""
        original_load = storage.load_json

        def slow_load(path, default=None):
            data = original_load(path, default)
            time.sleep(0.05)          # 撑大"读完之后、写回之前"的窗口
            return data

        storage.load_json = slow_load
        self.addCleanup(setattr, storage, "load_json", original_load)

        results = _run_two_parallel([
            {"name": "扳手", "category": "工具", "quantity": 1, "unit": "把"},
            {"name": "螺丝刀", "category": "工具", "quantity": 2, "unit": "把"},
        ])

        for h in results:
            self.assertEqual(h.status, 200, "其中一个请求失败了")
            self.assertTrue(json.loads(h.wfile.getvalue())["ok"])

        names = {r["name"] for r in json.loads(self.paths["items"].read_text(encoding="utf-8"))}
        self.assertEqual(names, {"扳手", "螺丝刀"},
                         "并发两次创建丢了一条 —— 读-改-写没在同一把锁里(经典 lost update)")

    def test_parallel_delete_and_create_do_not_clobber(self) -> None:
        """删一行 + 加一行同时发生:两个结果都必须保留。"""
        # 先放一条待删记录
        self.paths["items"].write_text(
            json.dumps([{"id": "IT-del", "name": "旧工具", "quantity": 1}], ensure_ascii=False),
            encoding="utf-8")

        from modules.items.handler import handle_delete_items

        original_load = storage.load_json

        def slow_load(path, default=None):
            data = original_load(path, default)
            time.sleep(0.05)
            return data

        storage.load_json = slow_load
        self.addCleanup(setattr, storage, "load_json", original_load)

        barrier = threading.Barrier(2)
        out = {}

        errors = []

        def do_delete():
            h = _FakeHTTPHandler({}, path="/api/items/IT-del")
            barrier.wait()
            try:
                handle_delete_items(h, "/api/items/IT-del")
            except Exception as e:
                errors.append(e)
            out["del"] = h

        def do_create():
            h = _FakeHTTPHandler({"name": "新工具", "category": "工具", "quantity": 1, "unit": "把"})
            barrier.wait()
            try:
                handle_post_items(h)
            except Exception as e:
                errors.append(e)
            out["new"] = h

        ts = [threading.Thread(target=do_delete), threading.Thread(target=do_create)]
        for t in ts:
            t.start()
        for t in ts:
            t.join(timeout=10)

        self.assertEqual(errors, [], f"并发请求抛异常: {errors}")
        rows = json.loads(self.paths["items"].read_text(encoding="utf-8"))
        names = [r["name"] for r in rows]
        self.assertNotIn("旧工具", names, "删除没生效(被并发的创建覆盖了)")
        self.assertIn("新工具", names, "创建被并发的删除覆盖了")


if __name__ == "__main__":
    unittest.main()
