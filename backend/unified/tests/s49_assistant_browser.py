from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':1000});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content((root/'studio/assistant_demo.html').read_text());page.wait_for_function("document.querySelector('select').options.length>0")
    assert page.get_by_label('הצעת ניסוח בעזרת AI').is_disabled()
    page.get_by_role('button',name='צור הודעה',exact=True).click();page.wait_for_function("document.querySelector('textarea').value.length>10")
    assert 'קמפיין דוגמה' in page.locator('textarea').input_value()
    page.get_by_label('סוג הודעה').select_option('daily-summary');page.get_by_role('button',name='צור הודעה',exact=True).click();page.wait_for_function("document.querySelector('textarea').value.includes('500')")
    text=page.locator('textarea').input_value();assert '21,300' not in text and '500' in text
    page.get_by_label('סגנון').select_option('formal');page.get_by_label('אורך').select_option('long');page.get_by_role('button',name='צור הודעה',exact=True).click();page.wait_for_function("document.querySelector('textarea').value.includes('שלום רב')")
    page.get_by_label('בכל יום · שתפו סיכום המבוסס על הישגים מאושרים בלבד (יומי)').check();page.wait_for_function("document.querySelector('.gm-checklist input:checked')!==null")
    assert page.get_by_label('בכל יום · שתפו סיכום המבוסס על הישגים מאושרים בלבד (יומי)').is_checked()
    page.get_by_role('button',name='הזמן שנותר לקמפיין קצר — הכינו תזכורת').click();assert page.get_by_label('סוג הודעה').input_value()=='countdown'
    page.get_by_role('button',name='צור הודעה',exact=True).click();page.wait_for_function("document.querySelector('textarea').value.includes('לסיום (בקירוב)')")
    page.locator('textarea').fill('הודעה ערוכה');assert page.get_by_role('button',name='העתק הודעה').is_enabled()
    page.screenshot(path=str(root/'evidence/s49_assistant_desktop.png'),full_page=True)
    page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(root/'evidence/s49_assistant_mobile.png'),full_page=True)
    assert not errors,errors;b.close();print('S49 PASS: assistant draft, approved daily facts, tone and length, checklist, recommendation navigation, editable output, mobile width; client double, no live auth.')
