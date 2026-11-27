#!/usr/bin/env bash
# 版本号推导工具 —— 版本号的唯一权威来源是 **GitHub 上已发布的版本**
# ─────────────────────────────────────────────────────────────────────────
# 规则(见 AGENTS.md § 版本号):
#   · 不按"改动次数"递增。多次改动可以攒在一起,推送前**统一敲定一次**版本号
#   · 递增的基准是 **GitHub 上当前最新版本**,不是本地 VERSION
#     (本地和远端分叉时,以远端为准才不会再造出"跳号/回退"的版本)
#   · 推送 main 会触发 DMG workflow 建 Release(同 tag 已存在会先删后重建),
#     所以"推送"本身就是一个发版动作 —— 不要为单个改动随手推
#
# 用法:
#   scripts/next-version.sh                # 打印下一版本(默认 patch +1)
#   scripts/next-version.sh --minor        # 中间位 +1
#   scripts/next-version.sh --major        # 首位 +1
#   scripts/next-version.sh --from 0.5.14  # 指定基准(离线/测试用)
#   scripts/next-version.sh --apply        # 写入 MeterStats/VERSION
#
# 输出:stdout 只有版本号一行(便于 $(...) 取用);诊断信息走 stderr。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="$ROOT/MeterStats/VERSION"
BUMP="patch"
BASE=""
APPLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --major) BUMP="major" ;;
    --minor) BUMP="minor" ;;
    --patch) BUMP="patch" ;;
    --from)  shift; BASE="${1:-}" ;;
    --apply) APPLY=1 ;;
    -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
  shift
done

# ── 当前版本:GitHub Release → git tag → 本地 VERSION ──────────────────────
current=""
source=""

if [ -z "$BASE" ]; then
  if command -v gh >/dev/null 2>&1; then
    current=$(gh release list --limit 30 --json tagName --jq '.[].tagName' 2>/dev/null \
              | sed 's/^v//' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1 || true)
    [ -n "$current" ] && source="GitHub Release"
  fi
  if [ -z "$current" ]; then
    current=$(git -C "$ROOT" tag -l 'v*' 2>/dev/null \
              | sed 's/^v//' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1 || true)
    [ -n "$current" ] && source="git tag(离线兜底)"
  fi
  if [ -z "$current" ] && [ -f "$VERSION_FILE" ]; then
    current=$(tr -d ' \n\r' < "$VERSION_FILE")
    source="本地 VERSION(兜底,远端不可用时)"
  fi
else
  current="$BASE"
  source="--from 指定"
fi

if ! printf '%s' "$current" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "无法确定当前版本(取到: '$current')" >&2
  exit 1
fi

IFS='.' read -r MAJ MIN PAT <<< "$current"
case "$BUMP" in
  major) MAJ=$((MAJ + 1)); MIN=0; PAT=0 ;;
  minor) MIN=$((MIN + 1)); PAT=0 ;;
  *)     PAT=$((PAT + 1)) ;;
esac
next="${MAJ}.${MIN}.${PAT}"

echo "当前 $current(来源:$source)→ 下一版本 $next($BUMP)" >&2

if [ "$APPLY" = "1" ]; then
  printf '%s\n' "$next" > "$VERSION_FILE"
  echo "已写入 $VERSION_FILE" >&2
  echo "" >&2
  echo "下一步(手动确认,别漏):" >&2
  echo "  1) CHANGELOG.md 顶部加一节:## [$next] — $(date +%Y-%m-%d)" >&2
  echo "  2) 本地全量测试:python3 -m unittest discover -s tests" >&2
  echo "  3) 一次推送:git push origin main   ← 这一步才会真正发版" >&2
fi

printf '%s\n' "$next"
