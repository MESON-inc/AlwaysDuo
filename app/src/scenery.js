// Local, decorative pixel art. Never used as a capture source.
export function drawLandscape(canvas) {
  const c=canvas.getContext("2d"), w=canvas.width, h=canvas.height;
  let seed=156;
  function random(){seed=seed*16807%2147483647;return seed/2147483647}
  const rect=(x,y,width,height,color)=>{
    c.fillStyle=color;
    c.fillRect(Math.round(x),Math.round(y),Math.round(width),Math.round(height));
  };
  const sky=c.createLinearGradient(0,0,0,144);
  ["#82b6d5","#b0ced9","#fbdbb0","#ffbd84","#ff9b74"].forEach((col,i)=>sky.addColorStop(i/4,col));
  rect(0,0,w,h,sky);
  function disk(x,y,r,color){
    for(let j=-r;j<=r;j++){
      const dx=Math.round(Math.sqrt(r*r-j*j));
      rect(x-dx,y+j,dx*2+1,1,color);
    }
  }
  disk(171,89,41,"#ffecad69");disk(171,89,36,"#fff1b7");disk(171,89,33,"#fff8d4");
  function cloud(x,y,n){
    for(let i=0;i<n;i++){
      const dx=random()*n*3.6, height=(1-Math.abs(dx/(n*1.8)-1))*n*random()+1;
      rect(x+dx,y-height,6+random()*9,height,"#fff6df");
      if(height>4)rect(x+dx,y-height+3,9,height-3,"#ffe2c4");
    }
    rect(x-4,y,n*4+7,2,"#fff4d9");
    rect(x+12,y+4,n*1.7,1,"#fff6df");
  }
  cloud(15,45,22);cloud(78,49,10);cloud(217,29,10);cloud(267,63,21);cloud(-8,80,16);
  for(let i=0;i<50;i++)rect(random()*w,65+random()*42,2+random()*23,1,"#fff2cc75");
  const bird=(x,y)=>{
    rect(x,y,2,1,"#384364");rect(x+2,y+1,2,1,"#384364");rect(x+4,y,2,1,"#384364");
  };
  bird(134,55);bird(125,51);bird(127,61);bird(213,78);bird(221,75);
  function ridge(points,bottom,col,rough=1){
    for(let i=1;i<points.length;i++){
      const [a,b]=points[i-1],[x,y]=points[i];
      for(let j=a;j<x;j++){
        const top=Math.round(b+(y-b)*(j-a)/(x-a)+random()*rough);
        rect(j,top,1,bottom-top,col);
      }
    }
  }
  ridge([[0,85],[35,76],[72,103],[104,85],[141,112],[165,108],[187,117],[232,88],[252,101],[294,74],[340,100]],150,"#da8e80",2);
  ridge([[0,101],[31,90],[74,114],[107,100],[155,127],[192,129],[224,110],[238,112],[290,84],[340,93]],150,"#9a788c",2);
  ridge([[0,103],[62,117],[83,131],[119,129],[172,143],[207,132],[253,123],[290,106],[340,86]],150,"#69658a",3);
  for(let i=0;i<86;i++){
    const x=random()*w, height=3+random()*17;
    if(x>132 && x<207)continue;
    rect(x,146-height,4+random()*5,height,"#555883");
    rect(x,146-height,2,height,"#b47b85");
    rect(x+2,149-height,1,1,"#ffda88");
  }
  const water=c.createLinearGradient(0,143,0,h);
  water.addColorStop(0,"#fba378");water.addColorStop(0.46,"#877c99");water.addColorStop(1,"#415982");
  rect(0,143,w,h-143,water);
  for(let i=0;i<490;i++)rect(random()*w,143+random()*88,2+random()*16,1,i%2?"#ffc79065":"#79577f45");
  for(let i=0;i<140;i++){
    const y=random()*76;
    rect(165+(random()-.5)*(46-y*.35),143+y,1+random()*12,1,i%4?"#ffda83":"#fff6be");
  }
  // Suspension cables, hangers, piers and the deck.
  for(const [a,b] of [[-69,92],[92,244],[244,398]]){
    for(let x=a;x<=b;x++){
      const y=Math.round(113-43*((x-(a+b)/2)/((b-a)/2))**2);
      if((x-a)%7===0)rect(x,y,1,122-y,"#944452");
      rect(x,y,1,2,"#9d4142");
      rect(x,y-1,1,1,"#f17448");
    }
  }
  for(const x of [92,244]){
    rect(x-10,144,23,6,"#463b60");rect(x-9,144,18,2,"#ec7750");
    for(const a of [x-6,x+4]){
      rect(a,65,5,80,"#772f43");rect(a+1,64,3,80,"#db4f38");
      rect(a+1,65,1,79,"#ffa852");rect(a+1,61,1,3,"#833446");rect(a,61,3,1,"#fff7b4");
    }
    for(const y of [70,79,96,110,132]){
      rect(x-2,y,7,4,"#872f47");rect(x-2,y,7,2,"#fc7942");
    }
  }
  rect(0,121,w,5,"#673756");rect(0,120,w,2,"#f36837");
  for(let x=0;x<w;x+=6)rect(x,123,3,1,"#cb5241");
  for(const x of [138,154]){
    rect(x,115,15,5,"#ef6941");rect(x,115,14,1,"#fff6ce");
    for(let i=0;i<4;i++)rect(x+1+i*3,116,2,2,"#404061");
    rect(x+1,119,13,1,"#ffda81");
  }
  function pine(x,y,r,tone){
    rect(x-1,y-r,2,r,tone);
    for(let i=2;i<r*.9;i++){
      const d=Math.round(i*.25*(.73+(i%8)/18));
      rect(x-d,y-r+i,d*2+1,1,tone);
    }
  }
  for(const flip of [false,true]){
    for(let j=0;j<2;j++){
      const tone=j?"#24384e":"#395573";
      for(let i=0;i<116;i++){
        const x=flip?w-i:i, y=103+Math.sin(i/13)*6+i*.63+j*18-(flip?5:0);
        if(y>164+j*14)continue;
        rect(x,y,1,166+j*14-y,tone);
        if(random()<.38)pine(x,y+4,8+Math.round(random()*23),tone);
      }
    }
  }
  const dark="#16283a";
  for(const [x,y,r] of [[5,174,106],[21,180,83],[42,184,62],[68,193,43],[325,169,103],[303,179,75],[285,195,60],[253,188,35]])pine(x,y,r,dark);
  ridge([[0,150],[38,171],[78,179],[114,199],[131,204],[150,224],[161,233],[197,209],[218,198],[235,182],[269,180],[300,172],[336,160]],h,dark,3);
  for(let i=0;i<240;i++){
    const x=random()*w,y=168+Math.min(x,w-x)*.22+random()*30;
    if(x>95 && x<228)continue;
    const col=i%3?"#315351":"#4c7661";
    rect(x,y,random()*6+1,2,col);
    if(i%9===0)rect(x,y-2,2,2,"#ffad50");
  }
  // A small companion overlooking the water.
  const cat=[
    "    nn          nn   ",
    "    nwn        nwn   ",
    "    nwwnnnnnnnnwwn   ",
    "    nwwwwwwwwwwwwn   ",
    "   nwwwwwwwwwwwwwwn  ",
    "   nwnwwwnwwwwwwwwn  ",
    "   nwnwwwnwwwwwwwgn  ",
    "   nwpwwwwwpwwwwggn  ",
    "    nwwnnwwwwwgggn   ",
    "     nnnnnnnnnnnn    ",
    "     nrrrrrrrrrrrnrrr",
    "     nnooooooooon  rr",
    "     nwwwwwwwwwgn    ",
    "    nwwwwwwwwwwggn   ",
    "    nwwwwwwwwwwggn   ",
    "    nwwnwwnwwwwggnn  ",
    "    nwwnwwnggggggnnnn",
    "    nnnnnnnnnnnnnnggn",
    "              nnnnnnn"];
  const palette={n:"#17263b",w:"#fff0c9",g:"#d4ad94",p:"#ffac7c",r:"#ed4d2e",o:"#ff922d"};
  rect(226,187,51,4,"#d78446");rect(227,185,45,3,"#ffbe63");
  cat.forEach((row,y)=>[...row].forEach((k,x)=>{if(palette[k])rect(225+x*2,151+y*2,2,2,palette[k])}));
}
