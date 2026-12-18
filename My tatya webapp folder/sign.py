"""Checks the storage signing code against the presigned-URL example published in the AWS SigV4 documentation."""
import subprocess, pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent
src = (root/'src/worker.js').read_text(); part = src[src.index('/* ---------- Backblaze'):src.index('/* ---------- Routes')]
js = "const enc=new TextEncoder();\n" + part.replace('export ', '') + """
console.log(await presign({B2_ENDPOINT:'https://examplebucket.s3.amazonaws.com',B2_REGION:'us-east-1',B2_KEY_ID:'AKIAIOSFODNN7EXAMPLE',B2_APPLICATION_KEY:'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'},'GET','test.txt',86400,new Date('2013-05-24T00:00:00Z')))"""
url = subprocess.check_output(['node', '--input-type=module', '-e', js], text=True).strip()
ok = url.endswith('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404')
print(('PASS' if ok else 'FAIL ' + url) + ' AWS signature example'); sys.exit(0 if ok else 1)
