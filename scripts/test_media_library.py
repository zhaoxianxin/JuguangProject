#!/usr/bin/env python3
"""Real upload/name/preview/association/deletion tests against local API/MySQL."""
from api_client import Client, ROOT
import json, shutil, uuid


def main():
    editor, reviewer, public = Client(), Client(), Client()
    editor.admin('editor'); reviewer.admin('reviewer')
    directory = ROOT / '.local' / ('media-library-' + uuid.uuid4().hex[:8]); directory.mkdir()
    cover_file = directory / '测试封面.png'; shutil.copy(ROOT / '.local/demo/cover-0.png', cover_file)
    license_file = directory / '版权证明.txt'; license_file.write_text('内部测试版权说明。<script>alert(1)</script>', encoding='utf8')
    cover = editor.upload(cover_file, 'COVER'); license_id = editor.upload(license_file, 'LICENSE')
    video = editor.upload(ROOT / '.local/demo/original-demo.mp4', 'VIDEO')
    listed = lambda: {a['id']: a for a in editor.request('/admin/v1/media-assets')}
    assets = listed(); assert assets[cover]['name'] == cover_file.name and assets[cover]['originalFilename'] == cover_file.name
    assert assets[license_id]['mimeType'] == 'text/plain'
    base = '/admin/v1/media-assets/'
    editor.request(base + cover, {'name': '山海封面 · 修改', 'expectedVersion': 0}, method='PATCH')
    editor.request(base + cover, {'name': '覆盖旧名称', 'expectedVersion': 0}, method='PATCH', status=409)
    editor.request(base + cover, {'name': ' ', 'expectedVersion': 1}, method='PATCH', status=400)
    reviewer.request(base + cover, {'name': '无权限修改', 'expectedVersion': 1}, method='PATCH', status=403)
    reviewer.request(base + cover, {'expectedVersion': 1}, method='DELETE', status=403)
    assert listed()[cover]['originalFilename'] == cover_file.name
    public.request(base + cover + '/preview', raw=True, status=401)
    assert reviewer.request(base + cover + '/preview', raw=True).startswith(b'\x89PNG')
    assert '内部测试版权说明' in reviewer.request(base + license_id + '/preview', raw=True).decode()
    assert b'#EXTM3U' in reviewer.request(base + video + '/preview/index.m3u8', raw=True)
    draft = {'title': '素材关联回归-' + uuid.uuid4().hex[:8], 'description': '内部测试，不发布', 'contentType': 'HYBRID', 'coverAssetId': cover, 'licenseAssetId': license_id, 'licenseStart': '2026-01-01T00:00:00Z', 'licenseEnd': '2036-12-31T00:00:00Z', 'aiStatus': 'NON_AI', 'aiDisclosureText': '非AI内部素材', 'serialStatus': 'ONGOING', 'categoryIds': []}
    work = editor.request('/admin/v1/dramas', draft); path = '/admin/v1/revisions/' + work['revisionId']
    revision = editor.request(path + '/episodes', {'episodeNo': 1, 'title': '第一集', 'assetId': video})
    for aid, version in [(cover, 1), (license_id, 0), (video, 0)]:
        error = editor.request(base + aid, {'expectedVersion': version}, method='DELETE', status=409)
        assert error['code'] == 'ASSET_IN_USE'
    revision = editor.request(path + '/episodes/' + revision['episodes'][0]['id'], {'expectedVersion': revision['version']}, method='DELETE')
    editor.request(base + video, {'expectedVersion': 0}, method='DELETE', status=204)
    editor.request(base + video + '/preview/index.m3u8', raw=True, status=404)
    editor.request(path + '/episodes', {'episodeNo': 1, 'title': '不能使用已删除视频', 'assetId': video}, status=404)
    draft.update(coverAssetId=None, licenseAssetId=None)
    revision = editor.request(path, {'expectedVersion': revision['version'], 'content': draft}, method='PATCH')
    editor.request(base + cover, {'expectedVersion': 1}, method='DELETE', status=204)
    editor.request(base + license_id, {'expectedVersion': 0}, method='DELETE', status=204)
    for aid in [cover, license_id, video]:
        assert aid not in listed()
        editor.request(base + aid + '/file', raw=True, status=404)
    editor.request('/admin/v1/dramas', {**draft, 'coverAssetId': cover}, status=404)
    print('PASS: filename default/backfill, rename/version/RBAC, image/text/HLS preview, all content references block deletion, unlink/delete, hidden files and no deleted-asset reuse.')


if __name__ == '__main__':
    main()
