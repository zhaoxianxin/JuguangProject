from pathlib import Path
import hashlib
import importlib.util
import io
import json
import tempfile
import unittest
import urllib.error
import zipfile
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
spec = importlib.util.spec_from_file_location('publisher', ROOT / 'scripts/package_mobile.py')
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


class Reply(io.BytesIO):
    pass


class Publishing(unittest.TestCase):
    def fixture(self, root):
        export = root / 'export'
        export.mkdir()
        (export / 'bundle.hbc').write_bytes(b'example bytecode')
        (export / 'cover.png').write_bytes(b'png content')
        p = {'bundle': 'bundle.hbc', 'assets': [{'path': 'cover.png', 'ext': 'png'}, {'path': 'cover.png', 'ext': 'png'}]}
        (export / 'metadata.json').write_text(json.dumps({'fileMetadata': {'ios': p, 'android': p}}))
        return export

    def test_archive_has_deduplicated_assets_both_digests_and_no_server_urls(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive = root / 'package.zip'
            manifest = publisher.build_archive(self.fixture(root), archive, {'nativeRuntimeVersion': 'test-v1'}, '1.0.1', '修复问题', build_number=7)
            self.assertEqual(manifest['schemaVersion'],1)
            self.assertEqual(manifest['versionName'],'1.0.1')
            self.assertEqual(manifest['formatVersion'],7)
            self.assertEqual(manifest['expoConfig']['ios']['buildNumber'],'7')
            self.assertEqual(manifest['expoConfig']['android']['versionCode'],7)
            with zipfile.ZipFile(archive) as z:
                self.assertEqual(set(z.namelist()), {'package.json', *['files/' + x['sha256'] for x in [manifest['platforms']['ios']['launchAsset'], *manifest['platforms']['ios']['assets']]]})
                self.assertEqual(json.loads(z.read('package.json')), manifest)
                for platform in manifest['platforms'].values():
                    self.assertEqual(len(platform['assets']), 1)
                    for asset in [platform['launchAsset'], *platform['assets']]:
                        data = z.read('files/' + asset['sha256'])
                        self.assertEqual(hashlib.sha256(data).hexdigest(), asset['sha256'])
                        self.assertEqual(hashlib.md5(data).hexdigest(), asset['key'])
                        self.assertNotIn('url', asset)

    def test_failed_build_keeps_previous_archive_and_disallows_escape(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            export = self.fixture(root)
            archive = root / 'package.zip'
            publisher.build_archive(export, archive, {'nativeRuntimeVersion': 'test'}, '1.0.1')
            before = archive.read_bytes()
            metadata = json.loads((export / 'metadata.json').read_text())
            metadata['fileMetadata']['ios']['bundle'] = '../secret'
            (root / 'secret').write_text('should never be archived')
            (export / 'metadata.json').write_text(json.dumps(metadata))
            with self.assertRaises(ValueError):
                publisher.build_archive(export, archive, {'nativeRuntimeVersion': 'test'}, '1.0.2')
            self.assertEqual(before, archive.read_bytes())

    def test_refresh_retries_same_upload_and_idempotency_key(self):
        requests = []
        class Opener:
            def open(self, req, timeout):
                requests.append(req)
                if len(requests) == 1:
                    raise urllib.error.HTTPError(req.full_url, 401, '', {}, Reply(b'{"message":"expired"}'))
                data = {'accessToken': 'new-access', 'refreshToken': 'new-refresh'} if req.full_url.endswith('/refresh') else {'id': '7'}
                return Reply(json.dumps({'data': data}).encode())
        client = publisher.AdminClient('http://127.0.0.1:8080', 'old-access', 'refresh')
        client.opener = Opener()
        self.assertEqual(client.request('/app-packages', b'archive', headers={'Idempotency-Key': 'same-key', 'Content-Type': 'application/zip'}), {'id': '7'})
        self.assertEqual(len(requests), 3)
        self.assertEqual(requests[0].data, requests[2].data)
        self.assertEqual(requests[2].get_header('Idempotency-key'), 'same-key')
        self.assertEqual(requests[2].get_header('Authorization'), 'Bearer new-access')
        self.assertIsNone(requests[1].get_header('Authorization'))

    def test_refresh_401_stops_and_clears_credentials(self):
        client = publisher.AdminClient('http://127.0.0.1:8080', 'expired', 'invalid')
        class Opener:
            count = 0
            def open(self, req, timeout):
                self.count += 1
                raise urllib.error.HTTPError(req.full_url, 401, '', {}, Reply(b'{"message":"expired"}'))
        client.opener = Opener()
        with self.assertRaisesRegex(RuntimeError, 'HTTP 401'):
            client.request('/app-packages')
        self.assertEqual(client.opener.count, 2)
        self.assertIsNone(client.access)
        self.assertIsNone(client.refresh)

    def test_disallows_credentials_and_paths_in_server_url(self):
        for url in ['http://user:secret@example.com', 'file:///tmp/server', 'http://example.com/path']:
            with self.assertRaises(ValueError):
                publisher.AdminClient(url)


if __name__ == '__main__':
    unittest.main()
