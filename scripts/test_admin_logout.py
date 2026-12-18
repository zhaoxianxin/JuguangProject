#!/usr/bin/env python3
from api_client import Client

def main():
    current, other, replay = Client(), Client(), Client()
    data=current.admin('editor');other.admin('editor');replay.token=current.token
    current.request('/admin/v1/session',method='DELETE',status=204)
    current.request('/admin/v1/me',status=401);replay.request('/admin/v1/me',status=401)
    current.request('/admin/v1/session/refresh',{'refreshToken':data['refreshToken']},status=401)
    other.request('/admin/v1/me');other.request('/admin/v1/session',method='DELETE',status=204)
    print('PASS: Bearer logout revokes access/refresh for only the selected session.')
if __name__=='__main__':main()
