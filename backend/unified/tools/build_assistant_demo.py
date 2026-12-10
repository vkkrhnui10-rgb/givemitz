from pathlib import Path
root=Path(__file__).resolve().parents[1]
core=(root/'supabase/functions/campaign-workspace/messages.mjs').read_text().replace('export ','')
ui=(root/'integration/campaign-assistant.mjs').read_text().replace('export ','')
css=(root/'integration/campaign-assistant.css').read_text()
fixture='''const d={org_kind:'youth',name:'קמפיין דוגמה — מעשים טובים',status:'LIVE',starts_at:new Date(Date.now()-86400000).toISOString(),ends_at:new Date(Date.now()+4*3600000).toISOString(),impact:{'פרקי תהילים':21300,'מעשים טובים':311},today_impact:{'פרקי תהילים':500,'מעשים טובים':21},goal:25000,goal_unit:'פרקי תהילים',participants:75,pending:20,approved_today:32,completed:{team:true}};
const client={messageOptions:async()=>({types:availableTypes(d),org_kind:d.org_kind,group_scoped:false,ai_configured:false}),coach:async()=>({context:d,...coachPlan(d)}),coachComplete:async(c,k,v)=>{d.completed[k]=v;return {context:d,...coachPlan(d)}},studioMessage:async(c,t,o)=>({...composeMessage(d,t,o),ai_status:'not_requested'})};
window.assistant=mountCampaignAssistant(document.querySelector('#app'),{client,campaignId:'demo',onAction:a=>{document.querySelector('#action').textContent='הדגמת ניווט: '+a}});'''
html='<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GiveMitz — עוזר קמפיין</title><style>body{margin:0;background:#eaf1f4;padding:20px}.demo{font-family:Arial;margin:0 auto 12px;max-width:1050px;color:#456;line-height:1.5}'+css+'</style><body><p class="demo">GiveMitz Studio · הדגמה מקומית עם נתוני דמה בלבד. אין חיבור לספק AI או שליחה.</p><div id="app"></div><p id="action" class="demo"></p><script>'+core+'\n'+ui+'\n'+fixture+'</script></body></html>'
(root/'studio/assistant_demo.html').write_text(html)
