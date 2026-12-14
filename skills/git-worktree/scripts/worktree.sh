#!/usr/bin/env bash
# ==========================================================================
# L3
#   COORD: skills/git-worktree/scripts/worktree.sh
#   INPUT: 在目标仓库任一工作树内运行；git、find、lsof
#   OUTPUT: new 从起点建树并打印路径；ls 打印在做清单（TSV）；audit 对主树与子树做 wip/scratch 分桶审计；gc 报告并按 --apply 回收
#   POS: 只管 WT_ROOT 下的树；audit 额外只读检查主树与 prunable 孤儿；不合入、不推送、不碰根目录外的树
#   TEST: node --test test/git-worktree.test.js
#   PROTOCOL: 改子命令或参数时同步 skills/git-worktree/SKILL.md
# L5
#   PARAM: WT_BASE 集成基准；默认 main，main 没有自己的提交且有上游时取上游（PR/MR 流程）
#   PARAM: new 的第二参数 起点，默认 WT_BASE；集成分支下的子任务传集成分支
#   PARAM: WT_ROOT 树根目录，默认 <主工作树>.wt
#   PARAM: WT_SHARE 从主工作树软链复用的只读产物名，默认 "node_modules .env .venv"
#   FAIL: 名称或起点不合法退出 2；分支已存在退出 4
# L6
#   CHAIN: new 先跑 gc --apply 回收可证明安全的树，再建树和软链；不限制树的数量
#   CHAIN: gc 只删同时满足 干净、有过提交、已并入 WT_BASE、无进程占用 的树；
#          已并入 = 是 WT_BASE 的祖先，或补丁已在 WT_BASE（squash / rebase 合入）。
#          其余保留并写明原因。永不 --force。
# ==========================================================================
set -euo pipefail

MAIN="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
# 本地 main 没有自己的提交且有上游时，上游才是集成真相
default_base() {
  local up
  up="$(git -C "$MAIN" rev-parse --abbrev-ref --symbolic-full-name 'main@{upstream}' 2>/dev/null)" || { echo main; return; }
  if git -C "$MAIN" merge-base --is-ancestor main "$up"; then echo "$up"; else echo main; fi
}

BASE="${WT_BASE:-$(default_base)}"
ROOT="${WT_ROOT:-$MAIN.wt}"
SHARE="${WT_SHARE:-node_modules .env .venv}"

die() { echo "error: $2" >&2; exit "$1"; }

# 根目录下的树：每行 "<path>\t<branch>"，跳过目录已消失的 prunable 孤儿
our_trees() {
  git -C "$MAIN" worktree list --porcelain | awk -v root="$ROOT/" '
    /^worktree / { path = substr($0, 10); branch = ""; prunable = 0 }
    /^branch /   { branch = substr($0, 19) }
    /^prunable/  { prunable = 1 }
    /^$/         { if (index(path, root) == 1 && branch != "" && !prunable) print path "\t" branch; path = ""; branch = ""; prunable = 0 }
    END          { if (index(path, root) == 1 && branch != "" && !prunable) print path "\t" branch }'
}

# 根目录下的 prunable 孤儿记录：每行 "<path>\t<branch>"
prunable_trees() {
  git -C "$MAIN" worktree list --porcelain | awk -v root="$ROOT/" '
    /^worktree / { path = substr($0, 10); branch = ""; prunable = 0 }
    /^branch /   { branch = substr($0, 19) }
    /^prunable/  { prunable = 1 }
    /^$/         { if (index(path, root) == 1 && prunable) print path "\t" (branch != "" ? branch : "-"); path = ""; branch = ""; prunable = 0 }
    END          { if (index(path, root) == 1 && prunable) print path "\t" (branch != "" ? branch : "-") }'
}

# 树内指向主工作树的软链（share_into 建的），每行一个相对路径
shared_links() {
  [ -d "$1" ] || return 0
  find "$1" -maxdepth 3 -type l -not -path "$1/.git/*" | while IFS= read -r link; do
    case "$(readlink "$link")" in "$MAIN"/*) echo "${link#"$1"/}" ;; esac
  done
}

# 过滤掉复用软链后的 porcelain 状态行
effective_status() {
  [ -d "$1" ] || return 0
  local links
  links="$(shared_links "$1" | sed 's/^/?? /')"
  if [ -z "$links" ]; then
    git -C "$1" status --porcelain=v1 --untracked-files=all
  else
    git -C "$1" status --porcelain=v1 --untracked-files=all | grep -vxF -f <(printf '%s\n' "$links") || true
  fi
}

# 改动数，不算复用软链
dirty_count() {
  effective_status "$1" | awk 'NF { c++ } END { print c + 0 }'
}

wip_count() {
  effective_status "$1" | awk 'NF && substr($0, 1, 3) != "?? " { c++ } END { print c + 0 }'
}

scratch_count() {
  effective_status "$1" | awk 'substr($0, 1, 3) == "?? " { c++ } END { print c + 0 }'
}

procs_in() {
  command -v lsof >/dev/null || { echo "?"; return; }
  lsof -a -d cwd -Fn 2>/dev/null | awk -v p="n$1" '$0 == p || index($0, p "/") == 1 { c++ } END { print c + 0 }'
}

# 分支 reflog 只有创建一条：从没提交过
never_committed() { [ "$(git -C "$MAIN" reflog show --format=%gs "refs/heads/$1" | wc -l)" -le 1 ]; }

# 祖先 = ff/rebase 合入；逐个补丁都在 = rebase 合入；整体补丁在 = squash 合入
merged() {
  local ref="refs/heads/$1" squash
  git -C "$MAIN" merge-base --is-ancestor "$ref" "$BASE" && return
  [ -z "$(git -C "$MAIN" cherry "$BASE" "$ref" | grep '^+')" ] && return
  squash="$(git -C "$MAIN" commit-tree "$ref^{tree}" -p "$(git -C "$MAIN" merge-base "$BASE" "$ref")" -m squash)"
  [ -z "$(git -C "$MAIN" cherry "$BASE" "$squash" | grep '^+')" ]
}

keep_reason() {
  local path="$1" branch="$2" procs
  [ "$(dirty_count "$path")" -eq 0 ] || { echo "dirty"; return; }
  never_committed "$branch" && { echo "empty"; return; }
  merged "$branch" || { echo "unmerged"; return; }
  procs="$(procs_in "$path")"
  [ "$procs" = "0" ] || { echo "in-use:$procs"; return; }
}

cmd_gc() {
  local apply="${1:-}" path branch reason
  git -C "$MAIN" worktree prune --dry-run -v 2>&1 | sed 's/^/prunable\t/'
  while IFS=$'\t' read -r path branch; do
    reason="$(keep_reason "$path" "$branch")"
    if [ -n "$reason" ]; then printf 'keep\t%s\t%s\n' "$branch" "$reason"; continue; fi
    printf 'remove\t%s\t%s\n' "$branch" "$path"
    [ "$apply" = "--apply" ] || continue
    shared_links "$path" | while IFS= read -r rel; do rm "$path/$rel"; done
    # merged 已证明并入；squash 合入时 -d 认不出，故用 -D
    git -C "$MAIN" worktree remove "$path" && git -C "$MAIN" branch -q -D "$branch"
  done < <(our_trees)
}

cmd_ls() {
  local path branch
  printf 'branch\tahead\tdirty\tprocs\tlast\tpath\n'
  while IFS=$'\t' read -r path branch; do
    [ -d "$path" ] || continue
    printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$branch" \
      "$(git -C "$MAIN" rev-list --count "$BASE..refs/heads/$branch" 2>/dev/null || echo '?')" \
      "$(dirty_count "$path")" "$(procs_in "$path")" \
      "$(git -C "$MAIN" log -1 --format=%s "refs/heads/$branch" 2>/dev/null || echo '?')" "$path"
  done < <(our_trees)
}

audit_bucket() {
  local path="$1" branch="$2" wip="$3" scratch="$4" procs="$5"
  if [ "$wip" -gt 0 ]; then echo "hold-wip"; return; fi
  if [ "$procs" != "0" ] && [ "$procs" != "?" ]; then echo "hold-in-use:$procs"; return; fi
  if [ "$scratch" -gt 0 ]; then echo "scratch-only"; return; fi
  never_committed "$branch" && { echo "empty"; return; }
  merged "$branch" && { echo "safe"; return; }
  echo "unmerged"
}

cmd_audit() {
  local show_files="${1:-}" main_branch main_wip main_scratch main_bucket path branch wip scratch procs ahead bucket
  [ -z "$show_files" ] || [ "$show_files" = "--files" ] || die 2 "usage: worktree.sh audit [--files]"
  printf 'role\tbranch\tahead\twip\tscratch\tprocs\tbucket\tpath\n'

  main_branch="$(git -C "$MAIN" symbolic-ref --quiet --short HEAD 2>/dev/null || echo 'detached')"
  main_wip="$(wip_count "$MAIN")"
  main_scratch="$(scratch_count "$MAIN")"
  if [ "$main_wip" -gt 0 ]; then main_bucket="main-wip"
  elif [ "$main_scratch" -gt 0 ]; then main_bucket="main-scratch"
  else main_bucket="clean"; fi
  printf 'main\t%s\t0\twip:%s\tscratch:%s\t-\t%s\t%s\n' \
    "$main_branch" "$main_wip" "$main_scratch" "$main_bucket" "$MAIN"

  while IFS=$'\t' read -r path branch; do
    [ -d "$path" ] || continue
    wip="$(wip_count "$path")"
    scratch="$(scratch_count "$path")"
    procs="$(procs_in "$path")"
    ahead="$(git -C "$MAIN" rev-list --count "$BASE..refs/heads/$branch" 2>/dev/null || echo '?')"
    bucket="$(audit_bucket "$path" "$branch" "$wip" "$scratch" "$procs")"
    printf 'wt\t%s\t%s\twip:%s\tscratch:%s\t%s\t%s\t%s\n' \
      "$branch" "$ahead" "$wip" "$scratch" "$procs" "$bucket" "$path"
  done < <(our_trees)

  while IFS=$'\t' read -r path branch; do
    printf 'prunable\t%s\t-\twip:0\tscratch:0\t0\tprunable\t%s\n' "$branch" "$path"
  done < <(prunable_trees)

  if [ "$show_files" = "--files" ]; then
    local st
    st="$(effective_status "$MAIN")"
    if [ -n "$st" ]; then
      printf '# files\tmain\t%s\n' "$MAIN"
      printf '%s\n' "$st" | awk '{ kind = (substr($0,1,3)=="?? " ? "scratch" : "wip"); printf "  %s\t%s\n", kind, $0 }'
    fi
    while IFS=$'\t' read -r path branch; do
      [ -d "$path" ] || continue
      st="$(effective_status "$path")"
      [ -n "$st" ] || continue
      printf '# files\t%s\t%s\n' "$branch" "$path"
      printf '%s\n' "$st" | awk '{ kind = (substr($0,1,3)=="?? " ? "scratch" : "wip"); printf "  %s\t%s\n", kind, $0 }'
    done < <(our_trees)
  fi
}

# 主工作树里已生成的只读产物，按相对路径软链进新树
share_into() {
  local tree="$1" name rel
  for name in $SHARE; do
    while IFS= read -r rel; do
      rel="${rel#"$MAIN"/}"
      if [ -d "$tree/$(dirname "$rel")" ] && [ ! -e "$tree/$rel" ]; then ln -s "$MAIN/$rel" "$tree/$rel"; fi
    done < <(find "$MAIN" -maxdepth 3 -name "$name" -not -path "$MAIN/.git/*" -prune)
  done
}

cmd_new() {
  local branch="${1:-}" start="${2:-$BASE}" path
  [[ "$branch" =~ ^(fix|feat|research|chore|docs)/[a-z0-9][a-z0-9-]*$ ]] \
    || die 2 "branch must be <fix|feat|research|chore|docs>/<kebab-scope>"
  cmd_gc --apply >&2
  git -C "$MAIN" rev-parse --verify -q "$start^{commit}" >/dev/null || die 2 "unknown start: $start"
  git -C "$MAIN" show-ref --quiet "refs/heads/$branch" && die 4 "branch exists: $branch"
  path="$ROOT/${branch//\//-}"
  mkdir -p "$ROOT"
  git -C "$MAIN" worktree add -q --no-track -b "$branch" "$path" "$start"
  share_into "$path"
  echo "$path"
}

case "${1:-}" in
  new) cmd_new "${2:-}" "${3:-}" ;;
  ls) cmd_ls ;;
  audit) cmd_audit "${2:-}" ;;
  gc) cmd_gc "${2:-}" ;;
  *) die 2 "usage: worktree.sh new <type>/<scope> [<start>] | ls | audit [--files] | gc [--apply]" ;;
esac
