#!/usr/bin/env bash
set -euo pipefail

# 把本仓库 skills/ 下的所有 skill 以 symlink 方式接入本地 agent 目录：
#   - ~/.claude/skills: Claude Code
#   - ~/.codex/skills: Codex
#   - ~/.agents/skills: Codex / pi 等 Agent Skills 兼容运行时
#   - ~/.gemini/config/skills: Antigravity / Gemini
# 保留 Claude 和 Codex 的 KitMesh 投影，拒绝覆盖其他普通目录。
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
CODEX_SKILLS_DIR="${CODEX_SKILLS_DIR:-$HOME/.codex/skills}"

check_projections() {
  node - "$@" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const [host, ...targets] = process.argv.slice(2);

function isProjection(target) {
  if (host !== "claude" && host !== "codex") return false;
  const marker = path.join(target, ".kitmesh-managed.json");
  try {
    if (!fs.lstatSync(marker).isFile() || !fs.lstatSync(path.join(target, "SKILL.md")).isFile()) return false;
    const data = JSON.parse(fs.readFileSync(marker, "utf8"));
    return data?.schemaVersion === 1 && data.kind === "skill-projection" && data.host === host;
  } catch {
    return false;
  }
}

for (const target of targets) {
  if (!isProjection(target)) {
    console.error(`error: refusing to replace non-symlink: ${target}`);
    process.exit(1);
  }
  console.log(`skipped KitMesh: ${target}`);
}
NODE
}

names=()
srcs=()
while IFS= read -r -d '' skill_md; do
  src="$(dirname "$skill_md")"
  name="$(basename "$src")"
  names+=("$name")
  srcs+=("$src")
done < <(find "$REPO/skills" -maxdepth 2 -name SKILL.md -not -path '*/node_modules/*' -print0)

link_destination() {
  local host="$1" DEST="$2" target name src i link resolved
  local -a conflicts=() pending=()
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

  for i in "${!names[@]}"; do
    target="$DEST/${names[$i]}"
    if [ -e "$target" ] && [ ! -L "$target" ]; then
      conflicts+=("$target")
    else
      pending+=("$i")
    fi
  done
  if [ "${#conflicts[@]}" -gt 0 ]; then
    check_projections "$host" "${conflicts[@]}"
  fi

  for link in "$DEST"/*; do
    [ -L "$link" ] && [ ! -e "$link" ] || continue
    case "$(readlink "$link")" in
    "$REPO/skills/"*)
      rm "$link"
      echo "pruned $(basename "$link") ($DEST)"
      ;;
    esac
  done

  if [ "${#pending[@]}" -eq 0 ]; then return 0; fi
  for i in "${pending[@]}"; do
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
}

link_destination claude "$CLAUDE_SKILLS_DIR"
link_destination codex "$CODEX_SKILLS_DIR"
link_destination agents "$AGENTS_SKILLS_DIR"
link_destination gemini "$GEMINI_SKILLS_DIR"
