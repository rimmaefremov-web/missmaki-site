import importlib.util, unittest, json, os, base64
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('maintenance',Path(__file__).with_name('run.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
 def snapshot_parts(self,cipher):
  import hashlib
  encoded=base64.b64encode(cipher).decode();parts=[]
  for start in range(0,len(encoded),131072):
   row={'pos':str(start+1),'bytes':str(len(cipher)),'checksum':hashlib.sha256(cipher).hexdigest()}
   row.update({'c'+str(i):encoded[start+i*2048:start+(i+1)*2048] for i in range(64)});parts.append(row)
  return parts
 def test_chunked_snapshot_detects_truncation_and_damage(self):
  cipher=bytes(range(256))*600;parts=self.snapshot_parts(cipher)
  self.assertEqual(m.decode_snapshot(parts),cipher)
  with self.assertRaises(m.Failure):m.decode_snapshot(parts[:-1])
  parts[0]['c0']='B'+parts[0]['c0'][1:]
  with self.assertRaises(m.Failure):m.decode_snapshot(parts)
 def test_transaction(self):
  self.assertEqual(m.migration_body('-- note\nbegin;\nselect 1;\ncommit;').strip(),'-- note\n\nselect 1;')
  for sql in ['select 1','begin;\ncommit;\nselect 1;','begin;\ntruncate orders;\ncommit;']:
   with self.assertRaises(m.Failure):m.migration_body(sql)
 def test_rows(self):
  self.assertEqual(m.rows({'ok':True,'results':[{'columns':['n'],'rows':[['1']]}]}),[{'n':'1'}])
  for r in [{'ok':False,'error':{'message':'PRIVATE DATA'}},{'ok':True,'results':[{'truncated':True}]}]:
   with self.assertRaises(m.Failure) as ctx:m.rows(r)
   self.assertNotIn('PRIVATE DATA',str(ctx.exception))
 def test_http_does_not_retry_or_leak(self):
  with patch.object(m,'urlopen',side_effect=RuntimeError('TOKEN private customer address')) as mock:
   with self.assertRaises(m.Failure) as ctx:m.http('https://api.tatnet.ru/v1/supabase')
   self.assertEqual(mock.call_count,1);self.assertNotIn('TOKEN',str(ctx.exception))
 def test_client_key_rejected(self):
  with patch.dict(os.environ,{'MISSMAKI_STORAGE_KEY':'sb_publishable_x'}):
   with self.assertRaises(m.Failure):m.storage_headers()
 def test_ambiguous_migration_write(self):
  admin=m.Admin.__new__(m.Admin);item=m.CFG['migrations'][0]
  import hashlib
  sha=hashlib.sha256((m.ROOT/item['path']).read_bytes()).hexdigest()
  with patch.object(admin,'sql',side_effect=[m.Failure('timeout'),[{'sha256':sha}]]) as mock:
   self.assertEqual(admin.apply(item)[0]['state'],'confirmed-after-response-loss');self.assertEqual(mock.call_count,2);self.assertFalse(mock.call_args_list[1].args[1:] or ())
 def test_backup_upload_is_cipher_only_and_readback_mismatch_blocks(self):
  admin=m.Admin.__new__(m.Admin);cipher=b'opaque-encrypted-packet'*10
  calls=[]
  def api(url,method='GET',payload=None,headers=None,raw=False):
   calls.append((url,method,payload))
   if url.endswith('/bucket'):return [{'id':m.CFG['bucket'],'public':False}]
   if method=='POST':return b'{}'
   if method=='GET':return b'CORRUPTED'
   raise AssertionError('unexpected request')
  with patch.object(admin,'sql',side_effect=[[],[{'schema':'extensions'}],self.snapshot_parts(cipher)]),patch.object(m,'http',side_effect=api),patch.dict(os.environ,{'MISSMAKI_STORAGE_KEY':'sb_secret_fixture'}):
   with self.assertRaises(m.Failure):m.backup(admin)
   self.assertEqual(calls[1][2],cipher);self.assertFalse(any(c[1]=='DELETE' for c in calls))
 def test_backup_main_without_restore_key(self):
  import sys
  with patch.dict(os.environ,{'TATNET_API_KEY':'fixture','MISSMAKI_STORAGE_KEY':'sb_secret_fixture'},clear=True),patch.dict(m.CFG,{'databaseId':'11111111-1111-4111-8111-111111111111'}),patch.object(m,'Admin'),patch.object(m,'backup') as mock,patch.object(sys,'argv',['run.py','backup']):
   m.main();mock.assert_called_once()
 def test_no_private_key_in_ci(self):
  for file in (m.ROOT/'.github/workflows').glob('*.yml'):
   self.assertNotIn('MISSMAKI_RESTORE_KEY',file.read_text())
  self.assertNotIn('PRIVATE KEY', (m.ROOT/'ops/backup-public.asc').read_text())
if __name__=='__main__':unittest.main()
