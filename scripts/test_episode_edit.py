#!/usr/bin/env python3
"""Real MySQL-backed episode editing, version checks and revision isolation."""
import secrets, uuid
from api_client import Client


def main():
    editor, reviewer, operator = Client(), Client(), Client()
    editor.admin('editor'); reviewer.admin('reviewer'); operator.admin('operator')
    assets = editor.request('/admin/v1/media-assets')
    asset = lambda kind: next(a['id'] for a in assets if a['kind'] == kind and a['status'] == 'READY')
    video, cover, license_id = asset('VIDEO'), asset('COVER'), asset('LICENSE')
    draft = {'title': '剧集编辑回归-' + uuid.uuid4().hex[:8], 'description': '内部回归草稿，不发布',
             'contentType': 'HYBRID', 'coverAssetId': cover, 'licenseAssetId': license_id,
             'licenseStart': '2026-01-01T00:00:00Z', 'licenseEnd': '2036-12-31T00:00:00Z',
             'aiStatus': 'NON_AI', 'aiDisclosureText': '内部测试非AI素材', 'serialStatus': 'ONGOING', 'categoryIds': []}
    work = editor.request('/admin/v1/dramas', draft); rid = work['revisionId']
    path = '/admin/v1/revisions/' + rid
    rev = editor.request(path + '/episodes', {'episodeNo': 1, 'title': '第一集', 'assetId': video})
    eid = rev['episodes'][0]['id']; ep = path + '/episodes/' + eid
    body = {'expectedVersion': rev['version'], 'episodeNo': 2, 'title': '修改标题', 'assetId': video}
    operator.request(ep, body, method='PATCH', status=403)
    username, password = 'ep_' + uuid.uuid4().hex[:10], secrets.token_urlsafe(24)
    uid = operator.request('/admin/v1/admin-users', {'username': username, 'password': password, 'roleCode': 'editor'})['id']
    other = Client()
    try:
        other.token = other.request('/admin/v1/session', {'username': username, 'password': password})['accessToken']
        other.request(ep, body, method='PATCH', status=403)
        other.request(ep, {'expectedVersion': rev['version']}, method='DELETE', status=403)
    finally:
        operator.request('/admin/v1/admin-users/' + uid, {'status': 'DISABLED', 'roleCode': 'editor'}, method='PATCH')
    editor.request(ep, {**body, 'assetId': cover}, method='PATCH', status=404)
    editor.request(ep, {**body, 'title': ' '}, method='PATCH', status=400)
    rev = editor.request(ep, body, method='PATCH')
    assert rev['episodes'][0]['title'] == '修改标题' and rev['episodes'][0]['episodeNo'] == 2
    editor.request(ep, body, method='PATCH', status=409)
    rev = editor.request(path + '/episodes', {'episodeNo': 1, 'title': '补充第一集', 'assetId': video})
    editor.request(ep, {**body, 'expectedVersion': rev['version'], 'episodeNo': 1}, method='PATCH', status=409)
    second = next(e for e in rev['episodes'] if e['id'] != eid)
    rev = editor.request(ep, {'expectedVersion': rev['version']}, method='DELETE')
    assert len(rev['episodes']) == 1 and rev['episodes'][0]['id'] == second['id']
    rev = editor.request(path + '/submit', {'expectedVersion': rev['version']})
    target = path + '/episodes/' + second['id']
    editor.request(target, {**body, 'expectedVersion': rev['version']}, method='PATCH', status=403)
    rev = reviewer.request(path + '/review', {'expectedVersion': rev['version'], 'decision': 'APPROVE', 'comment': '内部回归验证'})
    editor.request(target, {'expectedVersion': rev['version']}, method='DELETE', status=403)
    cloned = editor.request('/admin/v1/dramas/' + work['id'] + '/revisions', {})
    clone_path = '/admin/v1/revisions/' + cloned['id']
    clone_ep = clone_path + '/episodes/' + cloned['episodes'][0]['id']
    editor.request(clone_path + '/episodes/' + second['id'], {**body, 'expectedVersion': cloned['version']}, method='PATCH', status=404)
    cloned = editor.request(clone_ep, {**body, 'episodeNo': 1, 'expectedVersion': cloned['version']}, method='PATCH')
    assert editor.request(path)['episodes'][0]['title'] == '补充第一集'
    editor.request(clone_path + '/episodes', {'episodeNo': 2, 'title': '追加第二集', 'assetId': video})
    print('PASS: editor add/update/delete, duplicate sequence, stale version, media validation, RBAC/ownership, submitted/approved immutability, cloned revision editing and original isolation.')


if __name__ == '__main__':
    main()
