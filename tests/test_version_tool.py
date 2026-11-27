"""版本号推导工具测试(标准库 unittest,零依赖)。

**为什么有这条测试**(2026-11-27 用户纠正):
版本号曾经被我当成"改动计数器" —— 每改一批就 +1 并推一次,一天发了 14 个版本
(0.5.1 → 0.5.14)。正确规则是:

  · 版本号**只在推送(发版)前敲定一次**,多次改动可以攒在一起
  · 递增基准是 **GitHub 上当前已发布的版本**,不是"我改了几次"

`scripts/next-version.sh` 把这个规则变成可执行的:从 GitHub Release(离线时退回
git tag)取当前版本,再算下一版。这条测试守它的**推导逻辑**(离线可测部分)。

运行:
    python3 -m unittest tests.test_version_tool -v
"""
from __future__ import annotations

import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "scripts" / "next-version.sh"


def _next(args: list) -> str:
    proc = subprocess.run([str(SCRIPT)] + args, capture_output=True, text=True, timeout=30)
    assert proc.returncode == 0, f"脚本失败:\n{proc.stderr}"
    return proc.stdout.strip()


class TestNextVersion(unittest.TestCase):

    def test_exists_and_executable(self) -> None:
        self.assertTrue(SCRIPT.exists(), "scripts/next-version.sh 不存在")
        self.assertTrue(SCRIPT.stat().st_mode & 0o111, "脚本没有可执行权限")

    def test_patch_bump(self) -> None:
        self.assertEqual(_next(["--from", "0.5.14"]), "0.5.15")
        self.assertEqual(_next(["--from", "0.5.9"]), "0.5.10")

    def test_minor_bump_resets_patch(self) -> None:
        self.assertEqual(_next(["--from", "0.5.14", "--minor"]), "0.6.0")

    def test_major_bump_resets_rest(self) -> None:
        self.assertEqual(_next(["--from", "0.5.14", "--major"]), "1.0.0")

    def test_default_source_is_not_local_file(self) -> None:
        """不带 --from 时,基准必须来自 GitHub/git tag,而不是"随便加一"。"""
        src = SCRIPT.read_text(encoding="utf-8")
        self.assertIn("gh release list", src, "没有从 GitHub Release 取当前版本")
        self.assertIn("git -C", src, "缺少 git tag 离线兜底")
        # 本地 VERSION 只能作为最后的兜底,不能作为首选
        gh_at = src.index("gh release list")
        local_at = src.index('$VERSION_FILE"')
        self.assertLess(gh_at, local_at, "本地 VERSION 被当成了首选来源")

    def test_apply_writes_version_file(self) -> None:
        """--apply 只写 VERSION;真正的发版动作仍然是 push(脚本不碰 git)。"""
        raw = SCRIPT.read_text(encoding="utf-8")
        self.assertIn("--apply", raw)
        # 只检查"可执行行",注释/提示文案里提到 git push 是允许的(它就是在教用户下一步)
        code = "\n".join(ln for ln in raw.split("\n") if not ln.lstrip().startswith("#"))
        self.assertNotRegex(code, r"(?m)^\s*git\s+push", "脚本不该自己推送 —— 推送是人的决定")
        self.assertNotIn("gh release create", code, "脚本不该自己发 Release")


class TestRuleIsDocumented(unittest.TestCase):
    """规则必须写在仓库里,而不是只存在于对话中。"""

    def test_agents_md_states_batch_rule(self) -> None:
        text = (REPO / "AGENTS.md").read_text(encoding="utf-8")
        self.assertIn("next-version.sh", text, "AGENTS.md 没指向版本号工具")
        # 允许的几种表述:只要明确"不是按改动次数递增"即可
        self.assertTrue(
            ("不按" in text and "改动次数" in text) or "逐次递增" in text,
            "AGENTS.md 没写清「不按改动次数递增」这条规则")

    def test_contributing_has_release_step(self) -> None:
        text = (REPO / "CONTRIBUTING.md").read_text(encoding="utf-8")
        self.assertIn("next-version.sh", text, "CONTRIBUTING 发布清单里没有版本号推导步骤")


if __name__ == "__main__":
    unittest.main()
