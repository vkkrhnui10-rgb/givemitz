export const themes={youth:{bg:'#1427a5',accent:'#00d1e8',fg:'#fff',layout:'bold'},torah:{bg:'#12365a',accent:'#efc66c',fg:'#fff',layout:'frame'},community:{bg:'#185e50',accent:'#c1edb4',fg:'#fff',layout:'organic'},school:{bg:'#5830a8',accent:'#ffdb70',fg:'#fff',layout:'tiles'},premium:{bg:'#181c2a',accent:'#e2ba6d',fg:'#fff',layout:'frame'},bright:{bg:'#af3d24',accent:'#ffe3a1',fg:'#fff',layout:'bold'},minimal:{bg:'#f1f5f9',accent:'#164e63',fg:'#10243b',layout:'minimal'},night:{bg:'#1c2545',accent:'#9eaeff',fg:'#fff',layout:'tiles'}};
export const kinds=['teaser','launch','encourage','daily-summary','achievement','countdown','goal','thanks'];
export async function renderFlyer(canvas,design,{theme='youth',font='Arial',numberFont=font,background=null,logo=null,format='square'}={}){
 const p=themes[theme];if(!p||!kinds.includes(design.type)||!['square','story'].includes(format))throw Error('Invalid template');
 const validFont=x=>typeof x==='string'&&/^[\p{L}\p{N} _-]{1,80}$/u.test(x);if(!validFont(font)||!validFont(numberFont))throw Error('Invalid font');
 const W=1080,H=format==='story'?1920:1080;canvas.width=W;canvas.height=H;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable');
 await Promise.all([document.fonts.load(`900 80px "${font}"`),document.fonts.load(`900 140px "${numberFont}"`)]);
 const grad=ctx.createLinearGradient(0,0,W,H);grad.addColorStop(0,p.bg);grad.addColorStop(1,p.layout==='minimal'?'#ffffff':p.bg);ctx.fillStyle=grad;ctx.fillRect(0,0,W,H);
 if(background){const scale=Math.max(W/background.width,H/background.height);ctx.drawImage(background,(W-background.width*scale)/2,(H-background.height*scale)/2,background.width*scale,background.height*scale);ctx.fillStyle=p.bg+'df';ctx.fillRect(0,0,W,H);}
 const rect=(x,y,w,h,r,c)=>{ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=c;ctx.fill()};
 if(p.layout==='bold'){ctx.globalAlpha=.22;ctx.fillStyle=p.accent;ctx.beginPath();ctx.arc(1050,0,550,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(0,H,270,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;rect(74,80,180,12,6,p.accent)}
 else if(p.layout==='frame'){ctx.strokeStyle=p.accent;ctx.lineWidth=4;ctx.strokeRect(36,36,W-72,H-72);ctx.globalAlpha=.12;ctx.fillStyle=p.accent;ctx.fillRect(45,H*.83,W-90,H*.13);ctx.globalAlpha=1;}
 else if(p.layout==='organic'){ctx.fillStyle=p.accent;ctx.globalAlpha=.18;ctx.beginPath();ctx.ellipse(870,H*.20,480,300,.5,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.ellipse(40,H*.92,410,260,-.5,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;}
 else if(p.layout==='tiles'){rect(48,48,W-96,H-96,55,p.fg+'0c');rect(80,H*.16,100,16,8,p.accent);}
 else {rect(70,70,W-140,10,5,p.accent);}
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.direction='rtl';
 function fit(value,y,max,size,color,family=font,weight=900){let text=String(value??'').slice(0,140);ctx.font=`${weight} ${size}px "${family}"`;while(ctx.measureText(text).width>max&&size>20){size-=2;ctx.font=`${weight} ${size}px "${family}"`;}ctx.fillStyle=color;ctx.fillText(text,W/2,y,max);}
 if(logo){const scale=Math.min(180/logo.width,110/logo.height);ctx.drawImage(logo,(W-logo.width*scale)/2,55,logo.width*scale,logo.height*scale);}
 fit(design.title,logo?210:140,900,55,p.fg);
 const metrics=Array.isArray(design.metrics)?design.metrics.slice(0,3):[];
 const headY=H*.27;fit(design.headline,headY,930,92,p.fg);
 if(design.type==='goal'&&metrics.length){const value=String(metrics[0].value);const numeric=Number(value.replace('%',''));if(/^\d+%$/.test(value)&&Number.isFinite(numeric)){const y=H*.51;ctx.lineWidth=34;ctx.lineCap='round';ctx.strokeStyle=p.fg+'30';ctx.beginPath();ctx.arc(W/2,y,Math.min(195,H*.16),0,Math.PI*2);ctx.stroke();ctx.strokeStyle=p.accent;ctx.beginPath();ctx.arc(W/2,y,Math.min(195,H*.16),-Math.PI/2,-Math.PI/2+Math.PI*2*Math.min(100,numeric)/100);ctx.stroke();ctx.direction='ltr';fit(value,y,340,110,p.accent,numberFont);ctx.direction='rtl';fit(metrics[0].label,H*.76,900,64,p.fg);}}
 else if(metrics.length){const step=(H*.52)/metrics.length;metrics.forEach((m,i)=>{const y=H*.35+i*step+step*.35; if(p.layout==='tiles'||p.layout==='minimal')rect(90,y-step*.38,900,step*.86,32,p.fg+'12');ctx.direction='ltr';fit(m.value,y,900,Math.min(360,step*.60),p.accent,numberFont);ctx.direction='rtl';fit(m.label,y+step*.32,890,Math.min(64,step*.20),p.fg,font,700);});}
 else {ctx.fillStyle=p.accent;ctx.globalAlpha=.16;ctx.beginPath();ctx.arc(W/2,H*.55,Math.min(260,H*.20),0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;fit(design.type==='thanks'?'תודה!':design.type==='launch'?'יוצאים לדרך':design.type==='teaser'?'בקרוב…':'כל מעשה נחשב',H*.55,880,118,p.accent);}
 fit(design.type==='thanks'?'ביחד עשינו שינוי':'כל מעשה נחשב',H-85,900,43,p.fg,font,700);
 return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG export failed')),'image/png'));
}
