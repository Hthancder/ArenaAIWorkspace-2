import importlib.util
import json
from pathlib import Path
import unittest


SCRIPT = Path(__file__).parents[1] / "ai-dj-provider-diagnostic.py"
SPEC = importlib.util.spec_from_file_location("ai_dj_provider_diagnostic", SCRIPT)
DIAGNOSTIC = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(DIAGNOSTIC)


def chat_call(name=None, arguments=None):
    return json.dumps({"choices": [{"message": {"tool_calls": [{"function": {
        "name": name or DIAGNOSTIC.TOOL_NAME,
        "arguments": json.dumps(arguments if arguments is not None else DIAGNOSTIC.TOOL_ARGUMENTS),
    }}]}}]})


def responses_call(name=None, arguments=None):
    return json.dumps({"output": [{
        "type": "function_call",
        "name": name or DIAGNOSTIC.TOOL_NAME,
        "arguments": json.dumps(arguments if arguments is not None else DIAGNOSTIC.TOOL_ARGUMENTS),
    }]})


class ProviderToolCallDiagnosticTests(unittest.TestCase):
    def test_accepts_exact_single_chat_tool_call(self):
        self.assertEqual(DIAGNOSTIC.parse_provider_tool_call(chat_call(), "chat_completions")[0], "tool_call_completed")

    def test_accepts_exact_single_responses_tool_call(self):
        self.assertEqual(DIAGNOSTIC.parse_provider_tool_call(responses_call(), "responses")[0], "tool_call_completed")

    def test_rejects_changed_confirmed_arguments_without_echoing_them(self):
        changed = {**DIAGNOSTIC.TOOL_ARGUMENTS, "queries": ["different private query"]}
        result, facts = DIAGNOSTIC.parse_provider_tool_call(chat_call(arguments=changed), "chat_completions")
        self.assertEqual(result, "tool_arguments_mismatch")
        self.assertNotIn("different private query", json.dumps(facts))

    def test_rejects_wrong_tool_and_parallel_calls(self):
        self.assertEqual(DIAGNOSTIC.parse_provider_tool_call(chat_call(name="other"), "chat_completions")[0], "wrong_tool_name")
        body = json.loads(chat_call())
        body["choices"][0]["message"]["tool_calls"].append(body["choices"][0]["message"]["tool_calls"][0])
        result, facts = DIAGNOSTIC.parse_provider_tool_call(json.dumps(body), "chat_completions")
        self.assertEqual(result, "tool_call_count_mismatch")
        self.assertEqual(facts["tool_call_count"], 2)


if __name__ == "__main__":
    unittest.main()
