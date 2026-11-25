"""Exercise the production API contract without a publisher token or a live submission."""

import argparse
import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from webstore import release


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.target = release.validate_target("publisher-123", "a" * 32)
        self.store = release.Store(self.target, "synthetic-token")
        self.store.opener = Mock()

    def responses(self, *values):
        self.store.opener.open.side_effect = [io.BytesIO(json.dumps(v).encode()) for v in values]

    def requests(self):
        return [call.args[0] for call in self.store.opener.open.call_args_list]

    def test_repeatable_runtime_only_package(self):
        with tempfile.TemporaryDirectory() as tmp:
            info, data = release.package(output=Path(tmp))
            self.assertEqual(release.package(output=Path(tmp)), (info, data))
            self.assertEqual(Path(info["path"]).read_bytes(), data)
            with zipfile.ZipFile(io.BytesIO(data)) as bundle:
                self.assertIsNone(bundle.testzip())
                names = bundle.namelist()
                version = json.loads(bundle.read("manifest.json"))["version"]
                self.assertEqual(version, info["version"])
                self.assertTrue({"LICENSE", "jquery-ui/LICENSE", "actions/store.js", "agent-rules.js",
                                 "_locales/zh/messages.json", "zh/blocked.html"} <= set(names))
                self.assertFalse(any(n.startswith(("tests/", "webstore/", "agent-harness/", "skills/", ".git")) for n in names))
        self.assertFalse(release.runtime_path("icons/credentials.json", {"zh"}))

    def test_target_is_one_publisher_and_one_item(self):
        for publisher, item in [("../bad", "a"*32), ("ok", "local-id"), ("ok", "blaaajhemilngeeffpbfkdjjoefldkok")]:
            with self.subTest(publisher=publisher, item=item), self.assertRaises(release.StoreError):
                release.validate_target(publisher, item)
        self.responses({"name": "publishers/different/items/" + "a"*32})
        with self.assertRaises(release.StoreError):
            self.store.status()

    def test_async_upload_and_stage(self):
        self.responses({"uploadState": "IN_PROGRESS"}, {}, {"lastAsyncUploadState": "SUCCEEDED"},
                       {}, {"state": "PENDING_REVIEW"})
        with patch.object(release.time, "sleep"):
            self.assertEqual(self.store.upload(b"zip", "1.8.0.4", 60)["uploadState"], "SUCCEEDED")
        self.assertEqual(self.store.submit("staged")["state"], "PENDING_REVIEW")
        upload, first, second, before, submit = self.requests()
        self.assertEqual(upload.full_url, release.ORIGIN + "/upload/v2/" + self.target + ":upload")
        self.assertEqual((upload.get_method(), upload.data, upload.get_header("Content-type")),
                         ("POST", b"zip", "application/zip"))
        for status in (first, second, before):
            self.assertEqual((status.get_method(), status.full_url), ("GET", release.ORIGIN + "/v2/" + self.target + ":fetchStatus"))
        self.assertEqual(submit.full_url, release.ORIGIN + "/v2/" + self.target + ":publish")
        self.assertEqual(json.loads(submit.data), {"publishType": "STAGED_PUBLISH", "blockOnWarnings": True})

    def test_failed_unknown_or_mismatched_upload_never_publishes(self):
        for result in [{"uploadState":"SUCCEEDED", "crxVersion":"2"}, {"uploadState":"FAILED"},
                       {"uploadState":"IN_PROGRESS"}, {}]:
            with self.subTest(result=result):
                self.store.opener.open.reset_mock()
                self.responses(result)
                with self.assertRaises(release.StoreError):
                    self.store.upload(b"zip", "1", 0)
                self.assertEqual(len(self.requests()), 1)
        self.store.opener.open.side_effect = TimeoutError()
        with self.assertRaisesRegex(release.StoreError, "未确认"):
            self.store.upload(b"zip", "1", 30)

    def test_staged_publication_requires_matching_approved_version(self):
        staged = {"submittedItemRevisionStatus": {"state":"STAGED", "distributionChannels":[{"crxVersion":"1.8.0.4"}]}}
        self.responses(staged, staged, staged, {"state":"PUBLISHED"})
        with self.assertRaises(release.StoreError):
            self.store.submit("staged")
        with self.assertRaises(release.StoreError):
            self.store.submit("auto", staged=True, version="2")
        self.assertEqual(self.store.submit("auto", staged=True, version="1.8.0.4")["state"], "PUBLISHED")
        posts = [r for r in self.requests() if r.get_method() == "POST"]
        self.assertEqual([json.loads(r.data)["publishType"] for r in posts], ["DEFAULT_PUBLISH"])

    def test_partial_success_is_reported_without_reuploading(self):
        self.responses({}, {"uploadState":"SUCCEEDED", "crxVersion":"1"}, {}, {"warningInfo":{"warnings":[{"reason":"test"}]}})
        args = argparse.Namespace(command="upload", ref="HEAD", wait_seconds=30, submit="auto")
        with tempfile.TemporaryDirectory() as tmp, patch.object(release, "private_dir", return_value=Path(tmp)), \
             patch.object(release, "configuration", return_value=(self.target,None)), \
             patch.object(release, "access_token", return_value="synthetic"), \
             patch.object(release, "Store", return_value=self.store), \
             patch.object(release, "package", return_value=({"version":"1"}, b"zip")):
            with self.assertRaises(release.StoreError) as failure:
                release.run(args)
        self.assertEqual(failure.exception.completed["upload"]["uploadState"], "SUCCEEDED")
        self.assertEqual(sum(r.full_url.endswith(":upload") for r in self.requests()), 1)


if __name__ == "__main__":
    unittest.main()
