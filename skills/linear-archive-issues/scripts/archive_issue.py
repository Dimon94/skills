"""L3-L6：单次归档请求；MCP 拥有目标核对与 archivedAt 回读，不自动重试。

CLI 接受已授权 UUID 和钥匙串 service/account；凭据仅在进程内使用。
stdout 只输出请求结果与恢复动作，request_accepted 不表示已验证归档。
验证：同目录 test_archive_issue.py，覆盖真实 data:null 失败和只写 Key。
"""

import argparse
import getpass
import json
import subprocess
import uuid
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def failure(code, action, **facts):
    return dict(accepted=False, code=code, needs_readback=True, next_action=action, **facts)


def classify(payload):
    """GraphQL errors 优先于 data；不可把实体不可见推断为某个 Team 限制。"""
    if not isinstance(payload, dict):
        return failure("response_unverified", "read_back_before_retry")
    errors = payload.get("errors") or []
    messages = " ".join(str(e.get("message", "")) for e in errors if isinstance(e, dict)).lower()
    if errors:
        if "read" in messages and "scope" in messages:
            return failure("read_scope_missing", "use_authorized_mcp_reader")
        if "entity not found" in messages:
            return failure("target_unavailable", "verify_target_and_writer_access", team_scope="unknown")
        return failure("graphql_error", "read_back_and_inspect_permissions")
    data = payload.get("data") or {}
    result = data.get("issueArchive") if isinstance(data, dict) else None
    if isinstance(result, dict) and result.get("success") is True:
        return dict(accepted=True, code="request_accepted", needs_readback=True, next_action="verify_archived_at_and_unchanged_status")
    return failure("response_unverified", "read_back_before_retry")


def archive(issue_id, key):
    body = {"query": "mutation ArchiveIssue($id: String!) { issueArchive(id: $id) { success } }", "variables": {"id": issue_id}}
    request = Request("https://api.linear.app/graphql", data=json.dumps(body).encode(), headers={"Authorization": key, "Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=30) as response:
            return classify(json.load(response))
    except HTTPError as error:
        try:
            payload = json.load(error)
        except (ValueError, UnicodeError):
            return failure("http_error", "read_back_before_retry", http_status=error.code)
        result = classify(payload)
        if result["accepted"]:
            return failure("http_error", "read_back_before_retry", http_status=error.code)
        return dict(result, http_status=error.code)
    except (URLError, TimeoutError):
        return failure("outcome_unknown", "read_back_before_retry")
    except (ValueError, UnicodeError):
        return failure("response_unverified", "read_back_before_retry")


def main():
    parser = argparse.ArgumentParser(description="提交一张已授权票的归档请求；必须另用 MCP 回读确认")
    parser.add_argument("issue_id", type=uuid.UUID)
    parser.add_argument("--keychain-service", default="refresh-linear-api-key")
    parser.add_argument("--keychain-account", default=getpass.getuser())
    args = parser.parse_args()
    stored = subprocess.run(["security", "find-generic-password", "-a", args.keychain_account, "-s", args.keychain_service, "-w"], capture_output=True, text=True)
    key = stored.stdout.strip()
    if stored.returncode or not key:
        result = failure("credential_unavailable", "inspect_existing_keychain_configuration")
    else:
        result = archive(str(args.issue_id), key)
    print(json.dumps(dict(uuid=str(args.issue_id), **result)))
    return 0 if result["accepted"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
