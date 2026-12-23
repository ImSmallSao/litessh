import subprocess,json,pathlib
from playwright.sync_api import sync_playwright
p=subprocess.Popen(['node','-e',"""require('./tests/fixture')().then(e=>{process.stdout.write(JSON.stringify(e)+'\\n');process.stdin.once('data',()=>{e.close();process.stdin.unref()})})"""],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
try:
 e=json.loads(p.stdout.readline())
 root=pathlib.Path(e['root'])
 (root/'a.txt').write_text('abc')
 with sync_playwright() as w:
  browser=w.chromium.launch(args=['--no-sandbox'])
  page=browser.new_page()
  page.set_default_timeout(6500)
  page.on('pageerror',lambda error: print('ERROR',error))
  page.on('dialog',lambda d:d.accept())
  page.goto(e['url'])
  for key,val in dict(host='127.0.0.1',user='test',port=e['port'],**{'pass':e['password']}).items():page.fill('#'+key,str(val))
  page.click('#btn-connect')
  page.locator('tr[data-name="a.txt"]').click(button='right')
  page.click('[data-action="edit"]')
  page.locator('.cm-content').wait_for()
  page.keyboard.press('Control+End')
  page.keyboard.type('xyz')
  page.click('#btn-editor-save')
  page.get_by_text("文件已保存").wait_for()
  assert (root/'a.txt').read_text()=='abcxyz'
  page.click('#btn-editor-close')
  page.set_input_files('#file-input',dict(name='b.txt',mimeType='text/plain',buffer=b'123'))
  page.locator('tr[data-name="b.txt"]').wait_for()
  page.fill('#filter','b.txt')
  assert page.locator('.row-check').count()==1
  page.check('.row-check')
  with page.expect_download() as d:page.click('#btn-batch-download')
  assert pathlib.Path(d.value.path()).read_bytes()==b'123'
  page.click('#btn-batch-delete')
  page.click('button[value=delete]')
  page.locator('tr[data-name="b.txt"]').wait_for(state='detached')
  assert not (root/'b.txt').exists()
  page.click('#btn-disconnect')
  print('Browser passed')
finally:
 p.communicate(b'end',timeout=5)
