"""Approve only the Check run for a trusted update to an already tested fork head."""
import json
import os
import subprocess
import time

REPO = "repos/sruja-ai/sruja"
OWNER = 33080863  # koladilip
WORKFLOW = "450737098"  # ci.yml


def api(path, method="GET"):
    result = subprocess.check_output(
        ["gh", "api", "--method", method, f"{REPO}/{path}"], timeout=20
    )
    return json.loads(result or b"null")


def runs(head, sha):
    data = api(f"actions/workflows/{WORKFLOW}/runs?event=pull_request&head_sha={sha}")
    return [r for r in data["workflow_runs"]
            if r["head_sha"] == sha and r["head_branch"] == head["ref"]
            and (r["head_repository"] or {}).get("id") == head["repo"]["id"]
            and r["path"] == ".github/workflows/ci.yml"]


def eligible(event):
    pr = event["pull_request"]
    head = pr["head"]
    before, after = event["before"], event["after"]
    if (event["sender"]["id"] != OWNER or head["sha"] != after
            or pr["base"]["ref"] != "main" or not head["repo"]["fork"]):
        return False

    # One verified fix or a merge of exactly the event's main into the old head.
    commit = api(f"commits/{after}")
    parents = [p["sha"] for p in commit["parents"]]
    if (parents not in ([before], [before, pr["base"]["sha"]])
            or not commit["commit"]["verification"]["verified"]
            or (commit["author"] or {}).get("id") != OWNER
            or (commit["committer"] or {}).get("id") not in (OWNER, 19864447)):  # web-flow
        return False

    # A cancelled run can still have been approved. Require a real runner.
    for prior in runs(head, before):
        jobs = api(f"actions/runs/{prior['id']}/jobs")["jobs"]
        if any(j["name"] == "scope" and j.get("runner_id") for j in jobs):
            return True
    return False


def main(event):
    if not eligible(event):
        print("Manual approval required.")
        return
    pr = event["pull_request"]
    # The two workflows are created independently. Fork runs can lack PR links.
    for attempt in range(12):
        if attempt:
            time.sleep(5)
        matches = [r for r in runs(pr["head"], event["after"])
                   if r["actor"]["id"] == r["triggering_actor"]["id"] == OWNER
                   and r["run_attempt"] == 1 and r["conclusion"] == "action_required"]
        if len(matches) != 1:
            continue
        current = api(f"pulls/{pr['number']}")
        if (current["state"] != "open" or current["head"]["sha"] != event["after"]
                or current["base"]["ref"] != "main"
                or current["head"]["repo"]["id"] != pr["head"]["repo"]["id"]
                or current["head"]["ref"] != pr["head"]["ref"]):
            return
        run_id = matches[0]["id"]
        api(f"actions/runs/{run_id}/approve", "POST")
        print(f"Approved Check run {run_id}")
        return
    print("No unique pending Check run found. Check the PR manually.")


if __name__ == "__main__":
    with open(os.environ["GITHUB_EVENT_PATH"]) as source:
        main(json.load(source))
