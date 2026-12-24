// S49: curated Hebrew composition. Providers may choose indices, never supply facts or free text.
export const MESSAGE_TYPES=Object.freeze(['teaser','launch','encourage','daily-summary','achievement','countdown','goal','participants','thanks','final-results']);
const profiles={
 youth:{hello:['חבר׳ה,','סניף יקר,'],body:['יאללה, כל מעשה קטן נחשב!','ביחד ממשיכים בכל הכוח.'],cta:['כנסו לקמפיין, בחרו משימה ושתפו מה עשיתם.','קדימה, בוחרים משימה ומצטרפים!'],team:'גייסו את המדריכים ומובילי השבטים',emoji:'🔥'},
 school:{hello:['תלמידים יקרים,','קהילת בית הספר היקרה,'],body:['כל מעשה טוב הוא הזדמנות ללמוד ולתרום.','יחד מטפחים עשייה טובה ואחריות.'],cta:['בחרו משימה ודווחו עליה לאחר שביצעתם.','הצטרפו לפעילות לפי הנחיות הצוות.'],team:'תאמו עם המחנכים ומובילי הכיתות',emoji:'🌟'},
 community:{hello:['קהילה יקרה,','חברים יקרים,'],body:['כל השתתפות מחזקת את העשייה המשותפת.','יש מקום לכל אחד בעשייה הקהילתית.'],cta:['הצטרפו לקמפיין ובחרו משימה שמתאימה לכם.','שתפו את ההזמנה עם חברי הקהילה.'],team:'רתמו את מובילי הקהילה',emoji:'💙'},
 nonprofit:{hello:['שותפים יקרים,','לכל השותפים לעשייה,'],body:['כל תרומה של זמן ומאמץ חשובה.','ביחד נוכל לקדם את מטרת הקמפיין.'],cta:['הצטרפו לפעילות ובחרו משימה.','שתפו את ההזמנה עם שותפים נוספים.'],team:'תאמו עם רכזי הפעילות והמתנדבים',emoji:'🤝'},
 family:{hello:['משפחה יקרה,','לכל בני המשפחה,'],body:['כל מעשה טוב מוסיף לעשייה המשפחתית.','אפשר להשתתף יחד או כל אחד בדרכו.'],cta:['בחרו משימה והצטרפו לפעילות.','הזמינו את בני המשפחה להשתתף.'],team:'תאמו עם בני המשפחה שמרכזים את הפעילות',emoji:'💙'},
 other:{hello:['חברים יקרים,','משתתפים יקרים,'],body:['כל מעשה טוב חשוב.','ביחד אפשר לקדם את המטרה.'],cta:['בחרו משימה והצטרפו לפעילות.','דווחו על המשימות לאחר ביצוען.'],team:'תאמו עם מובילי הפעילות',emoji:'✨'}
};
const copy={
 teaser:{title:['משהו טוב בדרך','מתכוננים לקמפיין'],intro:['בקרוב יוצאים לדרך עם פעילות משותפת.','אנחנו מתכוננים לפתיחת הקמפיין.'],close:['פרטים על ההשתתפות יפורסמו עם הפתיחה.','הכינו את עצמכם להצטרפות כשהקמפיין ייפתח.']},
 launch:{title:['יוצאים לדרך!','הקמפיין פתוח!'],intro:['הקמפיין פתוח ואפשר להתחיל להשתתף.','עכשיו אפשר לבחור משימה ולהתחיל לפעול.']},
 encourage:{title:['ממשיכים יחד','כל מעשה נחשב'],intro:['גם אם עוד לא הצטרפתם, אפשר להתחיל עכשיו.','אפשר להמשיך את העשייה בצעד קטן נוסף.']},
 'daily-summary':{title:['סיכום הפעילות היום','העשייה שלנו היום'],intro:['הנה ההישגים שאושרו היום.','זהו סיכום הנתונים המאושרים של היום.']},
 achievement:{title:['העשייה המצטברת שלנו','חוגגים את ההשתתפות'],intro:['הנה ההישגים המאושרים בקמפיין.','הגיע הזמן לשתף את הנתונים המצטברים.']},
 countdown:{title:['מתקרבים לסיום','הזמן שנותר לקמפיין'],intro:['הקמפיין עדיין פתוח.','אפשר עדיין לקחת חלק לפני הסיום.']},
 goal:{title:['ההתקדמות שלנו ליעד','בדרך אל המטרה'],intro:['הנה מצב ההתקדמות לפי הנתונים המאושרים.','כך נראית ההתקדמות ביחס ליעד שנקבע.']},
 participants:{title:['יחד בעשייה','המשתתפים שלנו'],intro:['זהו מספר המשתתפים הרשומים בקמפיין.','תודה לכל מי שבחר להצטרף.']},
 thanks:{title:['תודה על ההשתתפות','כל הכבוד על המאמץ'],intro:['תודה לכל מי שהשתתף, תרם זמן או עודד אחרים.','מעריכים כל מעשה ומאמץ לאורך הקמפיין.'],close:['נשמח להמשיך את רוח העשייה גם בהמשך.','תודה על השותפות!']},
 'final-results':{title:['סיכום הקמפיין','מסיימים עם תודה'],intro:['אלה ההישגים המאושרים שנרשמו עד כה בקמפיין.','הנה ההישגים המאושרים נכון לעכשיו.'],close:['תודה לכל מי שלקח חלק.','ניקח איתנו את רוח העשייה הלאה.']}
};
const youthTitles={teaser:['משהו גדול בדרך!','מתכוננים למבצע!'],launch:['זה קורה עכשיו!','יאללה, יוצאים לדרך!'],encourage:['יאללה, ממשיכים בכל הכוח!','ביחד ממשיכים קדימה!'],'daily-summary':['איזה יום היה לנו!','סיכום הפעילות שלנו!'],achievement:['כל הכבוד על העשייה!','ביחד ממשיכים קדימה!'],countdown:['הזמן רץ!','הכל עוד פתוח!'],goal:['ביחד מתקדמים ליעד!','קדימה אל המטרה!'],participants:['כל הכבוד למצטרפים!','ביחד זה עובד!'],thanks:['כל הכבוד לכל מי שלקח חלק!','תודה ענקית!'],'final-results':['איזו עשייה!','סיימנו — תודה לכולם!']};
const unsafeChar=c=>{const n=c.charCodeAt(0);return n<0x20||n===0x7f||(n>=0x202a&&n<=0x202e)||(n>=0x2066&&n<=0x2069)||'*_~`<>'.includes(c);};
const safeText=(s,max=100)=>Array.from(String(s??''),c=>unsafeChar(c)?' ':c).join('').replace(/\s+/g,' ').trim().slice(0,max);
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const fmt=n=>n.toLocaleString('he-IL',{maximumFractionDigits:6});
export function phase(d,now=Date.now()){
 if(d.status==='CANCELLED')return 'cancelled';
 const start=Date.parse(d.starts_at),end=Date.parse(d.ends_at);
 if(d.status==='ENDED')return 'ended';
 if(d.status==='DRAFT')return 'prelaunch';
 if(['LIVE','FREE_ACTIVE'].includes(d.status)&&Number.isFinite(start)&&Number.isFinite(end)&&start<end){
  if(now>=end)return 'ended';
  if(now>=start)return 'active';
  return 'prelaunch';
 }
 return 'unavailable';
}
// Closing participation is not finalization of results. Only the existing coach
// context has a campaign-wide pending count; never infer a count for Studio.
export function closureState(d,now=Date.now()){
 if(phase(d,now)!=='ended')return null;
 const pending=Number.isSafeInteger(d.pending)&&d.pending>=0&&d.group_scoped!==true?d.pending:null;
 return {results_provisional:true,pending_review_count:pending,review_state:pending===null?'unknown':pending>0?'pending':'none_reported'};
}
export function messageOptions(d,type,opts={}){
 if(!MESSAGE_TYPES.includes(type)||!['auto','warm','formal','energetic'].includes(opts.tone??'auto')||!['short','normal','long'].includes(opts.length??'normal')||(opts.emoji!==undefined&&typeof opts.emoji!=='boolean'))throw Error('INVALID_INPUT');
 const kind=Object.hasOwn(profiles,d.org_kind)?d.org_kind:'other',p=profiles[kind],t=copy[type],tone=opts.tone??'auto';
 // The observed youth-branch style is never borrowed for other organizations.
 const youthful=kind==='youth'&&['auto','energetic'].includes(tone);
 const title=youthful?youthTitles[type]:tone==='energetic'?t.title.map(x=>x.endsWith('!')?x:x+'!'):t.title;
 const greeting=tone==='formal'?['שלום רב,','שלום לכולם,']:p.hello;
 const body=tone==='formal'?['כל השתתפות חשובה למטרת הקמפיין.','אנו מעריכים את המאמץ המשותף.']:tone==='warm'?['כל מעשה קטן חשוב, וכל אחד יכול לתרום בדרכו.','תודה על הזמן והלב שאתם מביאים לעשייה.']:p.body;
 return {title,greeting,intro:t.intro,body,close:t.close||p.cta,emoji:(opts.emoji??youthful)?p.emoji:'',length:opts.length??'normal',kind};
}
export function availableTypes(d,now=Date.now()){
 const p=phase(d,now);if(p==='prelaunch')return ['teaser'];if(p==='ended')return ['final-results','thanks'];if(p!=='active')return [];
 const ts=['launch','encourage','daily-summary','achievement','countdown','participants'];if(!d.group_scoped&&finite(d.goal)&&d.goal>0&&typeof d.goal_unit==='string')ts.push('goal');return ts;
}
export function messageFacts(d,type,now=Date.now()){
 if(!availableTypes(d,now).includes(type))throw Error('MESSAGE_UNAVAILABLE');
 const rows=[];
 if(['daily-summary','achievement','final-results'].includes(type)){
  const m=type==='daily-summary'?d.today_impact:d.impact;
  for(const [unit,total] of Object.entries(m||{}).sort(([a],[b])=>a.localeCompare(b,'he')).slice(0,8))if(finite(total)&&safeText(unit,60))rows.push({label:safeText(unit,60),value:fmt(total)});
  if(!rows.length)rows.push({label:'טרם נרשמו הישגים מאושרים בתקופה זו',value:null});
 }
 if(type==='participants'){if(!finite(d.participants))throw Error('MESSAGE_UNAVAILABLE');rows.push({label:'משתתפים רשומים',value:fmt(d.participants)});}
 if(type==='goal'){
  const a=d.goal_progress??d.impact?.[d.goal_unit]??0;if(!finite(a))throw Error('MESSAGE_UNAVAILABLE');
  rows.push({label:'מהיעד',value:Math.floor(a/d.goal*100)+'%'},{label:safeText(d.goal_unit,60),value:fmt(a)+' מתוך '+fmt(d.goal)});
 }
 if(type==='countdown'){
  const sec=Math.floor((Date.parse(d.ends_at)-now)/1000);const min=Math.floor(sec/60);const h=Math.floor(min/60),m=min%60;
  rows.push({label:'לסיום (בקירוב)',value:h?`${h} שעות${m?` ו-${m} דקות`:''}`:min?`${min} דקות`:'פחות מדקה'});
 }
 return rows;
}
export function parseSelection(s){
 if(typeof s!=='string'||s.length>160)return null;try{const a=JSON.parse(s);return Array.isArray(a)&&a.length===5&&a.every(x=>x===0||x===1)?a:null;}catch{return null;}
}
export function selectionPrompt(o,type){return 'בחר ניסוח להודעת ווטסאפ בעברית. החזר רק מערך JSON של חמישה מספרים 0 או 1, בחירה אחת מכל זוג. אין לכתוב טקסט, עובדות או מספרי הישגים. סוג: '+type+'; סגנון: '+o.kind+'; '+JSON.stringify([o.title,o.greeting,o.intro,o.body,o.close]);}
export function composeMessage(d,type,opts={},now=Date.now(),selection=null){
 const o=messageOptions(d,type,opts),facts=messageFacts(d,type,now),valid=Array.isArray(selection)&&selection.length===5&&selection.every(x=>x===0||x===1),s=valid?selection:[0,0,0,0,0];
 const headline=o.title[s[0]]+(o.emoji?' '+o.emoji:'');const title=safeText(d.name)||'הקמפיין';
 const lines=[`*${headline}*`,title];if(d.group_scoped===true)lines.push('הנתונים וההודעה מתייחסים לקבוצה שלנו בלבד.');if(o.length!=='short')lines.push(o.greeting[s[1]]);lines.push(o.intro[s[2]]);if(facts.length)lines.push(...facts.map(f=>f.value===null?f.label:`${f.value} ${f.label}`));const closure=closureState(d,now);if(closure)lines.push('הנתונים נכונים למועד הפקת ההודעה ועשויים להשתנות לאחר בדיקה ואישור דיווחים.');if(o.length==='long')lines.push(o.body[s[3]]);lines.push(o.close[s[4]]);
 return {type,headline,title,text:lines.join('\n\n'),facts,phase:phase(d,now),group_scoped:d.group_scoped===true,as_of:new Date(now).toISOString(),generation:valid?'ai-assisted':'template',requires_review:true,...(closure?{results_provisional:true}:{})};
}
export function coachPlan(d,now=Date.now()){
 const p=phase(d,now),profile=profiles[d.org_kind]||profiles.other,remaining=Date.parse(d.ends_at)-now,active=p==='active',completed=d.completed||{},closure=closureState(d,now),reviewOpen=closure!==null&&closure.review_state!=='none_reported';
 const entries=[['teaser','לפני הפתיחה','פרסמו הודעת הכנה, רצוי יום לפני הפתיחה',p==='prelaunch','teaser'],['team','לפני הפתיחה',profile.team,p==='prelaunch','team'],['launch','בפתיחה','שתפו את הקישור והסבירו כיצד מדווחים משימה',active,'launch'],['daily-review','בכל יום',(d.group_scoped!==true&&Number.isSafeInteger(d.pending)&&d.pending>0)?`יש ${d.pending} דיווחים שממתינים לבדיקה`:'עברו על תור הדיווחים',active||reviewOpen,'review-queue'],['daily-summary','בכל יום','שתפו סיכום המבוסס על הישגים מאושרים בלבד',active,'daily-summary'],['final-push','לקראת הסיום','הכינו תזכורת אחרונה לפי הזמן האמיתי שנותר',active&&remaining<=86400000,'countdown'],['thank-you','לאחר הסיום','שתפו הישגים מאושרים נכון לעכשיו והודו לכל מי שהשתתף',p==='ended','final-results']];
 const steps=entries.map(([key,stage,text,recommended,action])=>({key,stage,text,recommended:!!recommended,completed:completed[key]===true,action,recurring:['daily-review','daily-summary'].includes(key)}));
 const out=[];const add=(key,priority,title,action)=>out.push({key,priority,title,action});
 if(p==='prelaunch'){if(!completed.team)add('prepare-team','high',profile.team,'team');if(!completed.teaser)add('teaser','normal','הכינו הודעת פתיחה מוקדמת','teaser');}
 if(active){if(Number(d.pending)>0)add('review',Number(d.pending)>=20?'high':'normal',`${d.pending} דיווחים ממתינים לאישור`,'review-queue');if(d.participants===0)add('first-participants','high','עדיין אין משתתפים רשומים — שתפו את הקמפיין','launch');else if(d.approved_today===0&&d.participants>0)add('encourage','normal','טרם אושרו דיווחים היום — עודדו השתתפות ובדקו את התור','encourage');const pct=finite(d.goal)&&d.goal>0&&finite(d.impact?.[d.goal_unit])?d.impact[d.goal_unit]/d.goal*100:null;if(pct!==null&&pct>=100)add('goal-reached','high','היעד הושג לפי הנתונים המאושרים','goal');else if(pct!==null&&pct>=75)add('near-goal',pct>=90?'high':'normal','כדאי לשתף את ההתקדמות ליעד','goal');if(remaining<=86400000)add('countdown','high','הזמן שנותר לקמפיין קצר — הכינו תזכורת','countdown');if(d.approved_today>0&&!completed['daily-summary'])add('daily-summary','normal','יש הישגים שאושרו היום — הכינו סיכום יומי','daily-summary');}
 if(reviewOpen)add('closing-review','high',closure.review_state==='pending'?`ההשתתפות הסתיימה — ${closure.pending_review_count} דיווחים עדיין ממתינים לבדיקה`:'ההשתתפות הסתיימה — יש לבדוק את מצב תור האישורים','review-queue');
 if(p==='ended'&&!completed['thank-you'])add('results',reviewOpen?'normal':'high','שתפו סיכום ביניים של ההישגים המאושרים והודו למשתתפים','final-results');
 return {phase:p,...(closure?{closure}:{}),steps,recommendations:out.sort((a,b)=>Number(b.priority==='high')-Number(a.priority==='high'))};
}
