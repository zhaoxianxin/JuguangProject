#!/usr/bin/env python3
"""Verify AI submission rejection without changing user revisions or evidence."""
import uuid
from api_client import Client


def main():
    c = Client(); c.admin('editor')
    assets = c.request('/admin/v1/media-assets')
    video = next(a['id'] for a in assets if a['kind'] == 'VIDEO' and a['status'] == 'READY' and not a['aiVerified'])
    asset = lambda kind: next(a['id'] for a in assets if a['kind'] == kind and a['status'] == 'READY')
    work = c.request('/admin/v1/dramas', {'title': '提审检查回归-' + uuid.uuid4().hex[:8], 'description': '内部测试，不发布', 'contentType': 'HYBRID', 'coverAssetId': asset('COVER'), 'licenseAssetId': asset('LICENSE'), 'licenseStart': '2026-01-01T00:00:00Z', 'licenseEnd': '2036-12-31T00:00:00Z', 'aiStatus': 'DECLARED', 'aiDisclosureText': '内部AI声明测试', 'serialStatus': 'ONGOING', 'categoryIds': []})
    path = '/admin/v1/revisions/' + work['revisionId']
    rev = c.request(path + '/episodes', {'episodeNo': 1, 'title': '测试第一集', 'assetId': video})
    failure = c.request(path + '/submit', {'expectedVersion': rev['version']}, status=422)
    assert failure['code'] == 'AI_LABEL_REQUIRED'
    assert '#' + video in failure['message'] and 'reviewer' in failure['message']
    c.request('/admin/v1/media-assets/' + video + '/verify-ai', {'evidence': 'Editor cannot grant verification'}, status=403)
    current = c.request(path)
    assert current['review_status'] == 'DRAFT' and current['version'] == rev['version']
    print('PASS: unverified AI video returns actionable 422; revision remains draft; editor cannot self-verify.')


if __name__ == '__main__':
    main()
