// R8: data-only typography recipes; actual font IDs come from approved Control records.
import {validatePro,textLayer,shapeLayer,imageLayer} from './pro-model.mjs';
import {contrast} from './brand-model.mjs';
export const typographyRecipes=Object.freeze([
 {id:'countdown',label:'ספירה לאחור — כתב יד ומספר כבד',body:'Gveret Levin',number:'Secular One',bodySource:'https://github.com/google/fonts/tree/main/ofl/gveretlevin',numberSource:'https://github.com/google/fonts/tree/main/ofl/secularone'},
 {id:'editorial',label:'תורני ומוסדי',body:'Noto Serif Hebrew',number:'Suez One',bodySource:'https://github.com/google/fonts/tree/main/ofl/notoserifhebrew',numberSource:'https://github.com/google/fonts/tree/main/ofl/suezone'},
 {id:'modern',label:'מודרני ונקי',body:'Assistant',number:'Heebo',bodySource:'https://github.com/google/fonts/tree/main/ofl/assistant',numberSource:'https://github.com/google/fonts/tree/main/ofl/heebo'}
].map(Object.freeze));
// Retains v2, fact bindings, brand font IDs, and existing export verification.
export function composeCountdownCard(document){
 const d=validatePro(document);if(d.base.type!=='countdown'||d.meta?.milestone)throw Error('COUNTDOWN_STYLE_TYPE');
 const fg=contrast(d.base.palette.bg,'#ffffff')>=4.5?'@bg':contrast(d.base.palette.accent,'#ffffff')>=4.5?'@accent':'#142033';
 const t=(binding,y,h,size,more={})=>textLayer(binding,{binding,text:'',x:.5,y,w:.78,h,size,color:fg,weight:400,align:'center',direction:'rtl',font:'brand',lineHeight:1.05,...more});
 const scene=[shapeLayer('gradient-bg',{x:.5,y:.5,w:1,h:1,fill:'@bg',gradient:{from:'@bg',to:'@accent',angle:0,fromOpacity:1,toOpacity:1}}),shapeLayer('white-card',{x:.5,y:.51,w:.91,h:.88,fill:'#ffffff',radius:.045})];
 if(d.base.logo)scene.push(imageLayer('logo',{source:'logo',fit:'contain',x:.5,y:.145,w:.3,h:.10}));else scene.push(t('title',.155,.09,65));
 scene.push(t('headline',.275,.12,82),t('value',.51,.35,600,{w:.80,font:'number',weight:900,direction:'ltr',lineHeight:.85}),t('unit',.755,.12,76),t('footer',.88,.085,62,{font:'number',weight:900}));
 d.scene=scene;return validatePro(d);
}
export function applyCountdownRecipe(variants){if(!Array.isArray(variants)||variants.length!==4)throw Error('COUNTDOWN_VARIANTS');return variants.map((v,i)=>i? v:{...v,label:'מספר ענק · כתב יד',why:'ספירה לאחור על כרטיס בהיר, עם טיפוגרפיה מובחנת וגרדיאנט מותג.',document:composeCountdownCard(v.document)});}
