from pathlib import Path
from contextlib import redirect_stdout
import io,json,plistlib,shutil,sys,tempfile,unittest
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import mobile_version as versions
import package_mobile as publisher

class Versions(unittest.TestCase):
    def setUp(self):
        self.temporary=tempfile.TemporaryDirectory();self.root=Path(self.temporary.name)
        for source in versions.SOURCE_FILES:
            target=self.root/source;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(ROOT/source,target)
        versions.sync_version({'versionName':'1.0.1','formatVersion':1,'lastPackaged':None},self.root)
        config=self.root/'apps/mobile/config/runtime.json';config.write_text(json.dumps({'apiOrigin':'http://127.0.0.1:8080','nativeRuntimeVersion':'test-v1'}))
    def tearDown(self):self.temporary.cleanup()
    def assert_native(self,name,build):
        app=json.loads((self.root/'apps/mobile/app.json').read_text())['expo']
        self.assertEqual((app['version'],app['ios']['buildNumber'],app['android']['versionCode']),(name,str(build),build))
        info=plistlib.loads((self.root/'apps/mobile/ios/app/Info.plist').read_bytes())
        self.assertEqual((info['CFBundleShortVersionString'],info['CFBundleVersion']),(name,str(build)))
        project=(self.root/'apps/mobile/ios/app.xcodeproj/project.pbxproj').read_text()
        self.assertEqual(project.count('MARKETING_VERSION = '+name+';'),2)
        self.assertEqual(project.count('CURRENT_PROJECT_VERSION = '+str(build)+';'),2)
        gradle=(self.root/'apps/mobile/android/app/build.gradle').read_text()
        self.assertIn('versionCode '+str(build),gradle);self.assertIn('versionName "'+name+'"',gradle)
    def test_first_and_subsequent_packages_share_one_version_across_both_platforms(self):
        for name,build in [('1.0.1',1),('1.0.2',2),('1.0.3',3)]:
            with versions.package_version(self.root) as value:
                self.assertEqual((value['versionName'],value['formatVersion']),(name,build));self.assert_native(name,build)
            self.assertEqual(versions.read_version(self.root)['lastPackaged'],{'versionName':name,'formatVersion':build})
    def test_failed_package_restores_every_source_byte_and_retries_same_number(self):
        with versions.package_version(self.root):pass
        before={p:(self.root/p).read_bytes() for p in versions.SOURCE_FILES}
        with self.assertRaisesRegex(RuntimeError,'export failed'):
            with versions.package_version(self.root):
                self.assert_native('1.0.2',2);raise RuntimeError('export failed')
        self.assertEqual(before,{p:(self.root/p).read_bytes() for p in versions.SOURCE_FILES})
        with versions.package_version(self.root) as retry:self.assertEqual(retry['formatVersion'],2)
    def test_manual_version_and_build_are_synchronized_and_cannot_downgrade(self):
        with versions.package_version(self.root,'1.2.0',7):self.assert_native('1.2.0',7)
        with versions.package_version(self.root) as value:self.assertEqual((value['versionName'],value['formatVersion']),('1.2.1',8))
        with self.assertRaises(ValueError):
            with versions.package_version(self.root,'1.2.1',7):pass
    def test_concurrent_packaging_cannot_consume_a_second_build_number(self):
        with versions.package_version(self.root):
            with self.assertRaisesRegex(RuntimeError,'已有打包任务'):
                with versions.package_version(self.root):pass
        self.assertEqual(versions.read_version(self.root)['formatVersion'],1)
    def test_invalid_native_version_and_build_values(self):
        for name,build in [('1.0',1),('1.0.1+timestamp',1),('01.0.1',1),('1.0.1',0),('1.0.1',True),('1.0.1',1.5),('1.0.1',2100000001)]:
            with self.assertRaises(ValueError):versions.validate(name,build)
    def test_cli_increments_once_per_complete_double_platform_package(self):
        def export(command,**kwargs):
            directory=Path(command[command.index('--output-dir')+1]);directory.mkdir(parents=True)
            value=versions.read_version(self.root);(directory/'bundle.hbc').write_bytes(json.dumps(value).encode())
            (directory/'metadata.json').write_text(json.dumps({'fileMetadata':{p:{'bundle':'bundle.hbc','assets':[]} for p in ['ios','android']}}))
        def public():
            value=versions.read_version(self.root);return {'version':value['versionName'],'ios':{'buildNumber':str(value['formatVersion'])},'android':{'versionCode':value['formatVersion']}}
        with patch.object(publisher,'ROOT',self.root),patch.object(publisher.subprocess,'run',side_effect=export),patch.object(publisher,'public_expo_config',side_effect=public),patch.object(sys,'argv',['package_mobile.py','--build-only']),redirect_stdout(io.StringIO()):
            publisher.main();publisher.main()
        import zipfile
        for number in [1,2]:
            with zipfile.ZipFile(self.root/f'.local/app-packages/1.0.{number}-build{number}.zip') as z:
                value=json.loads(z.read('package.json'));self.assertEqual(value['formatVersion'],number);self.assertEqual(value['versionName'],f'1.0.{number}');self.assertEqual(set(value['platforms']),{'ios','android'})
    def test_export_snapshot_disallows_relabeling_existing_bytecode(self):
        export=self.root/'export';export.mkdir();(export/'bundle.hbc').write_bytes(b'bytecode')
        (export/'metadata.json').write_text(json.dumps({'fileMetadata':{'ios':{'bundle':'bundle.hbc','assets':[]}}}))
        (export/'app-version.json').write_text(json.dumps({'versionName':'1.0.1','formatVersion':1,'runtimeVersion':'test-v1'}))
        with self.assertRaisesRegex(ValueError,'版本快照不匹配'):publisher.build_archive(export,self.root/'bad.zip',{'nativeRuntimeVersion':'test-v1'},'1.0.2',platforms=('ios',),build_number=2)
        self.assertFalse((self.root/'bad.zip').exists())

if __name__=='__main__':unittest.main()
