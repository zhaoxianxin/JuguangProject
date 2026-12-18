#!/usr/bin/env python3
"""Local review/delivery integration test. Test runtimes never target real installed apps."""
from pathlib import Path
import hashlib
import io
import json
import tempfile
import time
import uuid
import zipfile
from api_client import Client
from package_mobile import build_archive, ROOT


def run(client_factory=Client):
    runtime = 'test-' + uuid.uuid4().hex
    editor, reviewer, operator, guest = client_factory(), client_factory(), client_factory(), client_factory()
    editor.admin('editor'); reviewer.admin('reviewer'); operator.admin('operator')
    root = '/admin/v1/app-packages'
    headers = {'expo-runtime-version': runtime, 'expo-platform': 'ios'}
    def manifest(status=200, platform='ios', current=None, rt=runtime):
        h = {**headers, 'expo-platform': platform, 'expo-runtime-version': rt}
        if current:h['expo-current-update-id'] = current
        raw = guest.request('/api/v1/mobile-updates', headers=h, status=status, raw=True)
        return json.loads(raw) if raw else None
    def detail(id):return editor.request(root + '/' + id)
    def action(client, id, verb, status=200, note='', expected=None):
        version = detail(id)['version'] if expected is None else expected
        return client.request(root + '/' + id + '/' + verb, {'expectedVersion': version, 'note': note}, status=status)
    def asset(sha, status):
        return guest.request('/api/v1/mobile-update-assets/' + sha, status=status, raw=True)
    with tempfile.TemporaryDirectory() as directory:
        directory = Path(directory)
        export = directory / 'export'; export.mkdir()
        def package(version, platforms=('ios',)):
            data = ('test-only-' + runtime + version).encode()
            (export / 'bundle.hbc').write_bytes(data)
            p = {'bundle': 'bundle.hbc', 'assets': []}
            (export / 'metadata.json').write_text(json.dumps({'fileMetadata': {x: p for x in platforms}}))
            archive = directory / (version + '.zip')
            build_archive(export, archive, {'nativeRuntimeVersion': runtime}, '1.0.'+version, '自动化测试隔离版本', platforms, build_number=int(version))
            return archive.read_bytes(), hashlib.sha256(data).hexdigest()
        def upload(data, client=editor, status=200, key=None):
            return client.request(root, data, headers={'Content-Type': 'application/zip', 'X-Package-SHA256': hashlib.sha256(data).hexdigest(), 'Idempotency-Key': key or str(uuid.uuid4())}, status=status)
        data, sha = package('1')
        upload(data, guest, 401); upload(data, reviewer, 403); upload(data, operator, 403)
        key = str(uuid.uuid4()); first = upload(data, key=key)['id']; assert upload(data, key=key)['id'] == first
        assert upload(data)['id'] == first
        assert detail(first)['versionName']=='1.0.1' and detail(first)['formatVersion']==1 and detail(first)['displayVersion']=='1.0.1(1)'
        editor.request(root + '/' + first, {'expectedVersion': 0, 'versionName': '1.0.2', 'notes': ''}, method='PATCH', status=400)
        assert detail(first)['status'] == 'DRAFT'; manifest(204); asset(sha, 404)
        assert editor.request(root + '/' + first + '/archive', raw=True) == data
        editor.request(root + '/' + first, {'expectedVersion': 0, 'versionName': '1.0.1', 'notes': '修改说明'}, method='PATCH')
        action(editor, first, 'submit', 409, expected=0)
        action(editor, first, 'submit'); manifest(204)
        editor.request(root + '/' + first, {'expectedVersion': detail(first)['version'], 'versionName': 'pending', 'notes': ''}, method='PATCH', status=409)
        action(editor, first, 'approve', 403)
        action(operator, first, 'approve', 403)
        action(reviewer, first, 'reject', 400, note='')
        action(reviewer, first, 'reject', note='请补充说明')
        assert detail(first)['status'] == 'REJECTED'; manifest(204)
        action(editor, first, 'submit')
        approved_version = detail(first)['version']
        action(reviewer, first, 'approve', note='核验通过')
        action(reviewer, first, 'approve', 409, expected=approved_version)
        editor.request(root + '/' + first, {'expectedVersion': detail(first)['version']}, method='DELETE', status=409)
        m1 = manifest(); assert m1['metadata']=={'versionName':'1.0.1','formatVersion':1}; assert m1['runtimeVersion'] == runtime; assert m1['launchAsset']['url'].endswith(sha)
        assert asset(sha, 200).startswith(b'test-only-'); manifest(204, current=m1['id']); manifest(204, 'android'); manifest(204, rt=runtime + '-different')
        assert not isinstance(m1, list)
        time.sleep(.03)
        second_data, second_sha = package('2', ('ios', 'android'))
        second = upload(second_data)['id']; asset(second_sha, 404)
        action(editor, second, 'submit'); action(reviewer, second, 'approve')
        m2 = manifest(); assert m2['id'] != m1['id']; assert manifest(platform='android')['launchAsset']['url'].endswith(second_sha)
        assert m2['launchAsset']['url'].endswith(second_sha)
        action(editor, second, 'offline', 403, note='权限不足')
        action(reviewer, second, 'offline', 400)
        action(reviewer, second, 'offline', note='下架测试')
        assert manifest()['id'] == m1['id']; manifest(204, 'android'); asset(second_sha, 404)
        editor.request(root + '/' + second, {'expectedVersion': detail(second)['version']}, method='DELETE')
        editor.request(root + '/' + second, status=404)
        assert manifest()['id'] == m1['id']; manifest(204, 'android'); asset(second_sha, 404)
        action(reviewer, first, 'offline', note='清理隔离测试版本'); manifest(204); asset(sha, 404)
        # A deleted draft never reaches delivery and cannot be silently restored by an upload replay.
        third_data, third_sha = package('3'); third = upload(third_data)['id']
        editor.request(root + '/' + third, {'expectedVersion': 0}, method='DELETE')
        editor.request(root + '/' + third, status=404); upload(third_data, status=409); asset(third_sha, 404)
        # Pending and rejected packages can be deleted; stale reviewer pages cannot approve them.
        for label, rejected in [('4', False), ('5', True)]:
            candidate_data, candidate_sha = package(label)
            candidate = upload(candidate_data)['id']
            action(editor, candidate, 'submit')
            if rejected:action(reviewer, candidate, 'reject', note='删除驳回包测试')
            current_version = detail(candidate)['version']
            for reader in [reviewer, operator]:
                reader.request(root + '/' + candidate, {'expectedVersion': current_version}, method='DELETE', status=403)
            editor.request(root + '/' + candidate, {'expectedVersion': 0}, method='DELETE', status=409)
            editor.request(root + '/' + candidate, {'expectedVersion': current_version}, method='DELETE')
            reviewer.request(root + '/' + candidate + '/approve', {'expectedVersion': current_version, 'note': ''}, status=404)
            assert not any(x['id'] == candidate for x in editor.request(root))
            asset(candidate_sha, 404)
        # Tamper/traversal/checksum errors remain unpublished.
        editor.request(root, data, headers={'Content-Type': 'application/zip', 'X-Package-SHA256': '0' * 64}, status=422)
        out = io.BytesIO()
        with zipfile.ZipFile(out, 'w') as z:z.writestr('../bad', b'bad')
        upload(out.getvalue(), status=422)
        result = operator.request('/admin/v1/audit-logs')
        assert any(x['action'] == 'app-package.offline' for x in result)
        output = {'runtime': runtime, 'publishedThenOfflined': [first, second], 'deletedDraft': third}
        (ROOT / '.local/app-package-test.json').write_text(json.dumps(output))
        print('PASS: roles, archive integrity, upload idempotency, edit/conflict, reject/resubmit, approve, latest per runtime/platform, authenticated download, offline/fallback, deletion of all unpublished states, review-after-delete rejection and audit.')


if __name__ == '__main__':run()
