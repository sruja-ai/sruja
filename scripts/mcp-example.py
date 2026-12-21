"""A stdio MCP client for the Sruja review server, using only the Python standard library.

Run it from a trusted Sruja checkout with Node 26+ and its dependencies installed:

    python3 scripts/mcp-example.py
    python3 scripts/mcp-example.py /path/to/node_modules/.bin/sruja

The two diagrams are synthetic and live in memory; they are copied into a temporary
folder that is the only directory the server may read. Nothing is ever written back.
"""

from copy import deepcopy
import json
import subprocess
import sys
from itertools import count
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Timer

PROTOCOL_VERSION = "2025-06-18"
REQUIRED_TOOLS = ("review_open", "review_questions", "review_diff", "review_preview")

SINGLE = {
    "version": 1,
    "nodes": [
        {"id": "svc", "type": "service", "name": "Service 1", "props": {"instances": 1, "stateless": True, "autoscaling": False}},
        {"id": "db", "type": "database", "name": "Database 1", "props": {"replicas": 1, "backups": False}},
    ],
    "edges": [{"id": "calls", "from": "svc", "to": "db", "props": {"call": "sync", "interaction": "uses", "timeoutMs": None, "retries": 0}}],
}

# The one authored change: a second instance of the service, everything else identical.
REPLICATED = deepcopy(SINGLE)
REPLICATED["nodes"][0]["props"]["instances"] = 2


class JsonRpcError(Exception):
    """The server answered a JSON-RPC error object: its numeric code and message."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


class ToolRefusal(Exception):
    """A tool ran and refused: its reason, and its error code when the server sent one."""

    def __init__(self, data):
        super().__init__(str(data.get("error", data)))
        self.code = data.get("code")
        self.reason = str(data.get("error", data))

    def is_stale(self):
        # Older servers say a stale revision in prose; newer ones may set a code for it.
        return self.code == "stale_revision" or (self.code is None and self.reason.startswith("stale revision:"))


class Client:
    """Speaks newline-delimited JSON-RPC 2.0 over one server process's stdio."""

    def __init__(self, process):
        self.process = process
        self.ids = count(1)

    def send(self, message):
        self.process.stdin.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
        self.process.stdin.flush()

    def request(self, method, params):
        number = next(self.ids)
        self.send({"id": number, "method": method, "params": params})
        line = self.process.stdout.readline()
        if not line:
            raise RuntimeError("MCP server closed before answering " + method)
        response = json.loads(line)
        if response.get("id") != number:
            raise RuntimeError("Unexpected response ID")
        if "error" in response:
            raise JsonRpcError(response["error"]["code"], response["error"]["message"])
        return response["result"]

    def call(self, name, **arguments):
        reply = self.request("tools/call", {"name": name, "arguments": arguments})
        data = reply.get("structuredContent")
        if data is None:
            data = json.loads(reply["content"][0]["text"])
        if reply.get("isError"):
            raise ToolRefusal(data)
        return data


def run(client):
    hello = client.request("initialize", {
        "protocolVersion": PROTOCOL_VERSION,
        "capabilities": {},
        "clientInfo": {"name": "mcp-example", "version": "1.0"},
    })
    if hello["protocolVersion"] != PROTOCOL_VERSION:
        raise RuntimeError(f"Unsupported protocol: server speaks {hello['protocolVersion']}")
    print("Compatible on protocol", PROTOCOL_VERSION)
    if "tools" not in hello.get("capabilities", {}):
        raise RuntimeError("Server does not support tools")
    client.send({"method": "notifications/initialized"})

    tools = {tool["name"] for tool in client.request("tools/list", {})["tools"]}
    print("Discovered", sorted(tools))
    missing = set(REQUIRED_TOOLS) - tools
    if missing:
        raise RuntimeError(f"Missing tools: {sorted(missing)}")

    try:
        client.request("example/unsupported", {})
    except JsonRpcError as exc:
        if exc.code != -32601:
            raise
        print("JSON-RPC error caught:", exc)
    else:
        raise AssertionError("Expected a JSON-RPC error for an unknown method")

    source = client.call("review_open", path="single.json")
    if "system_context" in tools:
        detail = client.call("system_context", path="single.json", component="svc", revision=source["revision"])
        assert detail["version"] == 1
        assert any(item["kind"] == "dependency" and item["to"] == "db" for item in detail["items"])
        print("Service 1 depends on Database 1")
    questions = client.call("review_questions", path="single.json")
    diff = client.call("review_diff", beforePath="single.json", afterPath="replicated.json")
    assert questions["questions"] == source["questions"]
    assert len(diff["settled"]) == 1 and not diff["added"]
    print("The authored diff settles", len(diff["settled"]), "question")

    preview = client.call("review_preview", path="single.json", baseRevision=source["revision"], proposal=REPLICATED)
    assert any(item["outcome"] == "unverified" and item["targetId"] == "svc" for item in preview["blocking"])
    assert preview["applied"] is False
    print("The preview still carries unverified evidence for svc, and applied nothing")

    try:
        client.call("review_preview", path="single.json", baseRevision="sha256:" + "0" * 64, proposal=REPLICATED)
    except ToolRefusal as refusal:
        if not refusal.is_stale():
            raise
        print("Stale preview refused:", refusal.reason)
    else:
        raise AssertionError("Expected stale revision rejection")

    # Recovery is to open the file again and preview against the revision it has now.
    fresh = client.call("review_open", path="single.json")
    if fresh["revision"] != source["revision"]:
        raise RuntimeError("The diagram changed. Reconcile the proposal before retrying.")
    redone = client.call("review_preview", path="single.json", baseRevision=fresh["revision"], proposal=REPLICATED)
    assert redone["applied"] is False
    print("Preview retried against the unchanged source")


def main():
    entrypoint = sys.argv[1:] or ["node", "cli/src/main.ts"]
    diagrams = {"single.json": SINGLE, "replicated.json": REPLICATED}
    with TemporaryDirectory() as folder:
        root = Path(folder)
        for name, diagram in diagrams.items():
            (root / name).write_text(json.dumps(diagram) + "\n", encoding="utf-8")
        originals = {name: (root / name).read_bytes() for name in diagrams}
        command = [*entrypoint, "mcp", "--allow", folder]
        print("Serving", " ".join(command[:2]), "with access to", folder)
        with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8") as server:
            timeout = Timer(30, server.kill)
            timeout.start()
            try:
                run(Client(server))
                server.stdin.close()
                if server.wait() != 0:
                    raise RuntimeError(f"MCP server exited with status {server.returncode}")
            finally:
                timeout.cancel()
                if server.poll() is None:
                    server.kill()
        assert {file.name: file.read_bytes() for file in root.iterdir()} == originals
        print("Source files unchanged")


if __name__ == "__main__":
    main()
