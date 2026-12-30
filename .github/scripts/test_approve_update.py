import unittest
from unittest.mock import patch

import approve_update as policy


class ApprovalTest(unittest.TestCase):
    def setUp(self):
        owner = {"id": policy.OWNER}
        self.pr = dict(number=1, state="open", base=dict(ref="main", sha="base"),
                       head=dict(repo=dict(id=9, fork=True), ref="topic", sha="new"))
        self.event = dict(pull_request=self.pr, sender=owner, before="old", after="new")
        self.commit = dict(author=owner, committer=dict(id=19864447),
                           parents=[dict(sha="old"), dict(sha="base")],
                           commit=dict(verification=dict(verified=True)))
        self.run = dict(id=2, head_branch="topic", head_repository=dict(id=9),
                        path=".github/workflows/ci.yml", head_sha="new", actor=owner,
                        triggering_actor=owner, run_attempt=1, conclusion="action_required")
        self.jobs = [dict(name="scope", runner_id=10)]
        self.current = self.pr
        self.requests = []

    def api(self, path, method="GET"):
        if method == "POST":
            self.requests.append(path)
        elif path == "commits/new":
            return self.commit
        elif path.endswith("head_sha=old"):
            return dict(workflow_runs=[dict(self.run, id=1, head_sha="old")])
        elif path == "actions/runs/1/jobs":
            return dict(jobs=self.jobs)
        elif path.endswith("head_sha=new"):
            return dict(workflow_runs=[self.run])
        elif path == "pulls/1":
            return self.current
        else:
            self.fail(path)

    def check(self, approve=False):
        with patch.object(policy, "api", self.api), patch.object(policy.time, "sleep"):
            policy.main(self.event)
        self.assertEqual(self.requests, ["actions/runs/2/approve"] if approve else [])

    def test_merge(self):
        self.check(True)

    def test_signed_fix(self):
        self.commit.update(parents=[dict(sha="old")], committer=self.event["sender"])
        self.check(True)

    def test_external_push(self):
        self.event["sender"] = dict(id=42)
        self.check()

    def test_unapproved_parent(self):
        self.jobs.clear()
        self.check()

    def test_unverified_fix(self):
        self.commit["commit"]["verification"]["verified"] = False
        self.check()

    def test_unrelated_merge(self):
        self.commit["parents"][1]["sha"] = "foreign"
        self.check()

    def test_extra_commit(self):
        self.commit["parents"][0]["sha"] = "intermediate"
        self.check()

    def test_new_push_during_approval(self):
        self.current = dict(self.pr, head=dict(self.pr["head"], sha="later"))
        self.check()

    def test_other_actor(self):
        self.run["actor"] = dict(id=42)
        self.check()

    def test_other_fork(self):
        self.run["head_repository"] = dict(id=42)
        self.check()

    def test_rerun(self):
        self.run["run_attempt"] = 2
        self.check()
