import importlib.util
import io
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

SPEC = importlib.util.spec_from_file_location(
    "archive_issue", Path(__file__).with_name("archive_issue.py")
)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


class ArchiveContract(unittest.TestCase):
    def test_write_only_key_sends_one_mutation_without_read_query_or_trash(self):
        response = io.BytesIO(b'{"data":{"issueArchive":{"success":true}}}')
        with patch.object(module, "urlopen", return_value=response) as send:
            result = module.archive("3528b36c-aeb1-445e-ac5f-91b245c07a12", "test-key")
        request = send.call_args.args[0]
        body = json.loads(request.data)
        self.assertTrue(body["query"].startswith("mutation "))
        self.assertNotIn("trash", body["query"])
        self.assertEqual(send.call_count, 1)
        self.assertEqual(request.get_header("Authorization"), "test-key")
        self.assertEqual(result["code"], "request_accepted")
        self.assertTrue(result["needs_readback"])
        self.assertNotIn("archivedAt", result)

    def test_real_null_data_error_is_not_a_crash_or_team_scope_claim(self):
        result = module.classify({"data": None, "errors": [{
            "message": "Entity not found: Issue",
            "extensions": {"code": "INPUT_ERROR"},
        }]})
        self.assertEqual(result["code"], "target_unavailable")
        self.assertEqual(result["team_scope"], "unknown")
        self.assertFalse(result["accepted"])

    def test_missing_read_routes_to_reader_instead_of_requiring_a_new_key(self):
        result = module.classify({"errors": [{
            "message": "Invalid scope: `read` required",
            "extensions": {"code": "FORBIDDEN"},
        }]})
        self.assertEqual(result["code"], "read_scope_missing")
        self.assertEqual(result["next_action"], "use_authorized_mcp_reader")

    def test_errors_override_success_and_non_boolean_success_is_rejected(self):
        data = {"issueArchive": {"success": True}}
        self.assertFalse(module.classify({"data": data, "errors": [{"message": "error"}]})["accepted"])
        for value in [1, "true", False, None]:
            self.assertFalse(module.classify({"data": {"issueArchive": {"success": value}}})["accepted"])

    def test_timeout_has_no_automatic_replay(self):
        with patch.object(module, "urlopen", side_effect=TimeoutError) as send:
            result = module.archive("3528b36c-aeb1-445e-ac5f-91b245c07a12", "test-key")
        self.assertEqual(send.call_count, 1)
        self.assertEqual(result["code"], "outcome_unknown")
        self.assertTrue(result["needs_readback"])

    def test_http_error_cannot_be_promoted_to_success_by_its_body(self):
        body = io.BytesIO(b'{"data":{"issueArchive":{"success":true}}}')
        error = HTTPError("https://api.linear.app/graphql", 500, "error", {}, body)
        with patch.object(module, "urlopen", side_effect=error):
            result = module.archive("3528b36c-aeb1-445e-ac5f-91b245c07a12", "test-key")
        self.assertFalse(result["accepted"])
        self.assertEqual(result["http_status"], 500)


if __name__ == "__main__":
    unittest.main()
