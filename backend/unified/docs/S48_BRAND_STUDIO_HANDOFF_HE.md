# GiveMitz S48 — Brand & Studio

## מצב מחייב
- staging: `npzqmbtnmmdonupjpvlz`, 43 מיגרציות.
- מיגרציה `20261124110411_s48_campaign_brand_identity.sql`, SHA256 `c1cb7aa60cc5eee1bc8a789d44bd97264e76c8b43b130fac28f3a4f277625971`.
- `studio-editor v2`, SHA256 מקור `4ea9dccb325b89e3ebeadebe00ccc2dc17b9b8030c46fdc6a6a2a205a2c96ed9`. שירותי הליבה לא השתנו.
- ראיות: `evidence/s48_deployed_readback.txt`, `s48_node.log`, `s48_regression.log`, `s48_browser.log`, `s48_s47_browser.log`.

## חוזה אינטגרציה
הטמע `studio/editor.html` וייבא את המודולים שלו באותו origin. הזרק `GiveMitzStudioHost` לפני טעינת המודול, באמצעות `createStudioEditorHost` מ־`integration/studio-editor-host.mjs` עם `createWorkspaceClient` ומנגנון token מאומת של הפרונט הקיים. אין להכניס service_role לפרונט. ה־host מספק `brand.get()` ו־`brand.save(brand,version)`; בפועל POST ל־studio-editor עם action=`brand-get` או `brand-save`, campaign_id, ובשמירה version ו־brand. התשובה `{brand, version, can_edit}`. ערכה חדשה היא null/0. null בשמירה מאפס תוך העלאת גרסה. 409 במקרה התנגשות — טען מחדש, אל תדרוס. רק בעל קמפיין יכול לשנות; staff עם studio יכול לקרוא ולהחיל; חסומים ומי שאינו מורשה נדחים. ערכה כוללת schema=1, theme, palette, fontId, numberFontId, logo, background. אסור לכלול תוכן/מספרי הישגים. תמונות מוגבלות ל־PNG/JPEG/WebP כפי שב־S47. אין שינוי בפורמט הטיוטות.

## פונטים
`studio/font-registry.mjs` כולל 6 משפחות מומלצות ומקורות OFL. אין קובצי פונט בחבילה. יש להשיג קבצים מורשים שמכילים אותיות עברית וספרות, לבדוק רישיון (גם הטמעה/שימוש בייצוא), ולשמור עותק רישיון אצל המפעיל. הרץ בסביבת הפרונט `python tools/prepare_studio_font.py /path/font.woff2 /path/license.txt --name "שם" --family family-id --approve-redistribution` (דורש fontTools עם Brotli). הכלי מייצר נתיב עם hash ו־payload ל־Control, אינו מפיץ/מעתיק/מעלה את הקובץ. הוסף את הקובץ המורשה לשרת הפרונט בנתיב המודפס `/studio-fonts/...woff2`; רשום את ה־payload דרך Control עם MFA. החלפת קובץ/משקל/משפחה צריכה לקבל ID חדש, לא שינוי רשומה המשמשת טיוטות. לאחר ביטול פונט, העורך רענן את ספריית ההרשאות לפני ייצוא ויחייב בחירה אחרת. הדגמת HTML במצב ללא host עובדת עם Arial; אין לטעון שפונטים מסחריים הותקנו. QA ביצע טעינת WOFF2 אמיתי במנוע Chromium דרך fetch/digest test double בגלל חסימת ניווט רשת; SHA בפועל חושב על הבתים. 192 ייצואים עברו. נדרש HTTPS אמיתי עם הקבצים המורשים.

## מצב סופי
Backend מיתוג פרוס ונבדק בטרנזקציות rollback. עורך S48 וגלריה נבדקו מקומית בדפדפן כולל פעולות עריכה S47, שמירה/טעינה במבחן אחסון מדומה ו־192 PNG. לא בוצע E2E מחובר אמיתי מול הפרונט, לא הופעלו AI בתשלום או חיובים. הפערים: התקנת פונטים מורשים בשרת והפעלת origin/auth, אינטגרציית פרונט, S49 AI+Coach+Messages, S50 MCP ואינטגרציית מערכת. אין GO למסחר.
