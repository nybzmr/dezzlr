"""Exercise the exact inline Lambda with offline substitutes for AWS and TLS."""
import http.client
import io
import os
import sys
import textwrap
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch


class Monitor(unittest.TestCase):
    def setUp(self):
        template = Path("deploy/pilot.yml").read_text()
        source = template.split("        ZipFile: |\n", 1)[1].split("\n  Schedule:", 1)[0]
        self.aws = MagicMock()
        self.web = MagicMock()
        self.metrics = {}
        self.web.return_value.getresponse.return_value.status = 200
        self.web.return_value.getresponse.return_value.read.return_value = b'{"status":"ok"}'
        self.rotation(300)
        self.aws.client.return_value.put_metric_data.side_effect = self.collect
        scope = {}
        with patch.dict(sys.modules, {"boto3": self.aws}):
            exec(compile(textwrap.dedent(source), "pilot.yml", "exec"), scope)
        self.handler = scope["handler"]

    def rotation(self, seconds):
        time = datetime.now(timezone.utc) - timedelta(seconds=seconds)
        self.aws.client.return_value.get_object.return_value = {
            "Body": io.BytesIO(time.strftime("%Y-%m-%d %H:%M:%S").encode())}

    def collect(self, Namespace, MetricData):
        self.assertEqual(Namespace, "Dezzlr/staging")
        for datum in MetricData:
            self.metrics[datum["MetricName"]] = datum["Value"]

    def invoke(self):
        with patch.dict(os.environ, STAGE="staging", BUCKET="synthetic"), \
                patch.object(http.client, "HTTPSConnection", self.web), \
                patch("socket.getaddrinfo", side_effect=AssertionError("Unexpected network access")):
            self.handler({}, None)

    def test_healthy(self):
        self.invoke()
        self.assertEqual(self.metrics, {"RecoveryChain": 1, "Uptime": 1})
        self.assertEqual([call.args[0] for call in self.web.call_args_list],
                         [name + ".dezzlr.com" for name in
                          ("staging", "staging-merchant", "staging-admin", "staging-api")])

    def test_stale(self):
        self.rotation(601)
        self.invoke()
        self.assertEqual(self.metrics["RecoveryChain"], 0)

    def test_missing(self):
        self.aws.client.return_value.get_object.side_effect = OSError()
        self.invoke()
        self.assertEqual(self.metrics["RecoveryChain"], 0)

    def test_down(self):
        self.web.return_value.getresponse.return_value.status = 503
        with self.assertRaises(RuntimeError):
            self.invoke()
        self.assertEqual(self.metrics, {"RecoveryChain": 1})


if __name__ == "__main__":
    unittest.main()
