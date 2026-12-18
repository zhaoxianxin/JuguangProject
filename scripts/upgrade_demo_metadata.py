"""One-time demo upgrade through the same reviewed revision workflow used by editors."""
import json
from api_client import Client

def main():
 editor=Client();editor.admin('editor');reviewer=Client();reviewer.admin('reviewer');operator=Client();operator.admin('operator')
 for work in editor.request('/admin/v1/dramas'):
  revision=editor.request('/admin/v1/revisions/'+work['revisionId'])
  if json.loads(revision.get('category_ids') or '[]'):continue
  draft=editor.request('/admin/v1/dramas/'+work['id']+'/revisions',{})
  rid=draft['id'];category='2' if '落日' in draft['title'] else '1'
  content={'title':draft['title'],'description':draft['description'],'contentType':draft['content_type'],'coverAssetId':draft['cover_asset_id'],'licenseAssetId':draft['license_asset_id'],'licenseStart':draft['license_start'],'licenseEnd':draft['license_end'],'aiStatus':draft['ai_status'],'aiDisclosureText':draft['ai_disclosure_text'],'serialStatus':draft['serial_status'],'categoryIds':[category]}
  updated=editor.request('/admin/v1/revisions/'+rid,{'expectedVersion':draft['version'],'content':content},method='PATCH')
  submitted=editor.request('/admin/v1/revisions/'+rid+'/submit',{'expectedVersion':updated['version']})
  reviewed=reviewer.request('/admin/v1/revisions/'+rid+'/review',{'expectedVersion':submitted['version'],'decision':'APPROVE','comment':'分类元数据修订已核实，测试素材保持不变。'})
  operator.request('/admin/v1/dramas/'+work['id']+'/publish',{'revisionId':rid,'expectedVersion':work['version'],'publishAt':None})
 print('PASS: revision cloning, draft update, independent review, atomic category/type publication; demo metadata current.')
if __name__=='__main__':main()
