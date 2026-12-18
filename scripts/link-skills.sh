#!/usr/bin/env bash
set -euo pipefail

# 把本仓库 skills/ 下的所有 skill 以 symlink 方式接入本地 agent 目录：
#   - ~/.claude/skills: Claude Code
#   - ~/.agents/skills: Codex / pi 等 Agent Skills 兼容运行时
#   - ~/.gemini/config/skills: Antigravity / Gemini
# 每个条目都是指向本仓库的 symlink。普通目录可能含用户改造，拒绝覆盖。
# 指向本仓 skills/ 但目标已不存在的 symlink（Skill 被删或改名）会被清掉；其他悬空链接不碰。

REPO="$(cd "$(dirname "$0")/.." && pwd)"
# 运行时链接只能指向主工作树；任务工作树会随收尾删除，链接会悬空
if [ "$(git -C "$REPO" rev-parse --absolute-git-dir)" != "$(git -C "$REPO" rev-parse --path-format=absolute --git-common-dir)" ]; then
  echo "error: run link-skills.sh from the main worktree, not a task worktree ($REPO)." >&2
  exit 1
fi
AGENTS_SKILLS_DIR="${AGENTS_SKILLS_DIR:-$HOME/.agents/skills}"
CLAUDE_SKILLS_DIR="${CLAUDE_SKILLS_DIR:-$HOME/.claude/skills}"
GEMINI_SKILLS_DIR="${GEMINI_SKILLS_DIR:-$HOME/.gemini/config/skills}"
DESTS=("$CLAUDE_SKILLS_DIR" "$AGENTS_SKILLS_DIR" "$GEMINI_SKILLS_DIR")

names=()
srcs=()
while IFS= read -r -d '' skill_md; do
  src="$(dirname "$skill_md")"
  name="$(basename "$src")"
  names+=("$name")
  srcs+=("$src")
done < <(find "$REPO/skills" -maxdepth 2 -name SKILL.md -not -path '*/node_modules/*' -print0)

for DEST in "${DESTS[@]}"; do
  # 若 $DEST 本身是指回本仓库的 symlink，继续写会污染工作区，直接报错退出
  if [ -L "$DEST" ]; then
    resolved="$(readlink -f "$DEST")"
    case "$resolved" in
    "$REPO" | "$REPO"/*)
      echo "error: $DEST is a symlink into this repo ($resolved)." >&2
      echo "Remove it (rm \"$DEST\") and re-run." >&2
      exit 1
      ;;
    esac
  fi

  mkdir -p "$DEST"

  for link in "$DEST"/*; do
    [ -L "$link" ] && [ ! -e "$link" ] || continue
    case "$(readlink "$link")" in
    "$REPO/skills/"*)
      rm "$link"
      echo "pruned $(basename "$link") ($DEST)"
      ;;
    esac
  done

  for i in "${!names[@]}"; do
    name="${names[$i]}"
    src="${srcs[$i]}"
    target="$DEST/$name"

    if [ -e "$target" ] && [ ! -L "$target" ]; then
      echo "error: refusing to replace non-symlink: $target" >&2
      exit 1
    fi

    ln -sfn "$src" "$target"
    echo "linked $name -> $src ($DEST)"
  done
done
