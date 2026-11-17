import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location('sync',Path(__file__).parents[1]/'scripts/sync-frigate-cameras.py')
sync=importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)
id='12345678-1234-4234-8234-123456789abc'
camera={'id':id,'tenantId':id,'contextId':id,'condominiumId':id,'tunnelId':id,'key':'nd_'+id.replace('-',''),'available':True,'rtsp':'rtsp://10.0.0.119:8554/vision_cam_'+id.replace('-','')}

class SyncTests(unittest.TestCase):
    def test_only_managed_cameras_change(self):
        value={'version':1,'cameras':[camera]}
        sync.validate_manifest(value)
        original={'mqtt':{'enabled':False},'cameras':{'manual':{'keep':True}}}
        config,state=sync.merge_config(original,{'managed':[]},value,lambda _: (1920,1080))
        self.assertEqual(config['cameras']['manual'],{'keep':True})
        self.assertEqual(config['cameras'][camera['key']]['detect']['fps'],5)
        removed,_=sync.merge_config(config,state,{'version':1,'cameras':[]},lambda _:None)
        self.assertEqual(removed,original)

    def test_bad_source_and_duplicates_are_rejected(self):
        for changes in [{'rtsp':'rtsp://other:8554/wrong'},{'rtsp':'rtsp://user:pass@10.0.0.119:8554/x'},{'key':'../../bad'}]:
            with self.assertRaises(ValueError):sync.validate_manifest({'version':1,'cameras':[{**camera,**changes}]})
        with self.assertRaises(ValueError):sync.validate_manifest({'version':1,'cameras':[camera,camera]})

    def test_offline_camera_does_not_remove_last_good_config(self):
        feed={'version':1,'cameras':[camera]}
        config,state=sync.merge_config({'cameras':{}},{'managed':[]},feed,lambda _:(1920,1080))
        offline={'version':1,'cameras':[{**camera,'available':False}]}
        unchanged,_=sync.merge_config(config,state,offline,lambda _:self.fail('must not reprobe existing camera'))
        self.assertEqual(unchanged,config)
        pending,next_state=sync.merge_config({'cameras':{}},{'managed':[]},offline,lambda _:None)
        self.assertEqual(pending['cameras'],{})
        self.assertEqual(next_state['pending'][0]['reason'],'OFFLINE')

    def test_namespace_conflict_does_not_overwrite_manual_configuration(self):
        with self.assertRaises(ValueError):sync.merge_config({'cameras':{camera['key']:{'manual':True}}},{'managed':[]},{'version':1,'cameras':[camera]},lambda _:(1,1))

if __name__=='__main__':unittest.main()
