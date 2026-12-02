/* Barcode-Leser für EAN-13, UPC-A und EAN-8. Eigener Code, keine Bibliothek, läuft offline und auch auf dem iPhone. */
"use strict";
const Barcode=(()=>{
  // Breiten der 4 Streifen je Ziffer (L-Code); G ist L rückwärts, R hat dieselben Breiten wie L
  const L=["3211","2221","2122","1411","1132","1231","1114","1312","1213","3112"].map(s=>[...s].map(Number));
  const G=L.map(a=>a.slice().reverse());
  const PARITY=["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];
  function valid(code){
    if(!/^(\d{8}|\d{12,13})$/.test(code))return false;
    const d=[...code].map(Number),chk=d.pop();let s=0;d.reverse().forEach((x,i)=>{s+=x*(i%2?1:3)});
    return (10-s%10)%10===chk;
  }
  // UPC-A (12 Ziffern) ist EAN-13 mit führender Null
  const normalize=c=>c.length===12?"0"+c:c;

  // Helligkeitslinie → Streifenbreiten, Kanten zwischen zwei Pixeln interpoliert
  function runsOf(v){
    const n=v.length,win=Math.max(12,n>>5),runs=[];
    const sm=new Float32Array(n+1);for(let i=0;i<n;i++)sm[i+1]=sm[i]+v[i];
    let lo=255,hi=0;for(let i=0;i<n;i++){if(v[i]<lo)lo=v[i];if(v[i]>hi)hi=v[i]}
    if(hi-lo<28)return null;
    const mid=(lo+hi)/2;
    const diff=i=>{const a=Math.max(0,i-win),b=Math.min(n,i+win+1);let mn=255,mx=0;for(let k=a;k<b;k+=2){if(v[k]<mn)mn=v[k];if(v[k]>mx)mx=v[k]}
      return v[i]-(mx-mn>(hi-lo)*.3?(mn+mx)/2:mid)};
    let prev=diff(0),dark=prev<0,start=0;const first=dark;
    for(let i=1;i<n;i++){const d=diff(i);if((d<0)!==dark){const x=i-1+prev/(prev-d);runs.push(x-start);start=x;dark=d<0}prev=d}
    runs.push(n-start);
    return{runs,first};
  }
  const guardOk=(r,i,n,m)=>{for(let k=0;k<n;k++)if(r[i+k]<m*.35||r[i+k]>m*1.85)return false;return true};
  function digit(r,i,sets){
    const w=r[i]+r[i+1]+r[i+2]+r[i+3];let best=null,bd=1e9,second=1e9;
    for(const[name,set]of sets)for(let d=0;d<10;d++){const p=set[d];let e=0;
      for(let k=0;k<4;k++)e+=Math.abs(r[i+k]*7/w-p[k]);
      // Kantenabstände gleicher Richtung bleiben auch bei Unschärfe und dickem Druck stabil
      e+=1.5*(Math.abs((r[i]+r[i+1])*7/w-p[0]-p[1])+Math.abs((r[i+1]+r[i+2])*7/w-p[1]-p[2]));
      if(e<bd){second=bd;bd=e;best=[d,name]}else if(e<second)second=e}
    return bd<2.6&&second-bd>.12?best:null;
  }
  function tryAt(r,i,half){
    const total=half*8+11,mods=half*14+11;if(i<1||i+total>=r.length)return null;
    let W=0;for(let k=0;k<total;k++)W+=r[i+k];const m=W/mods;
    if(m<.8||r[i-1]<m*4||r[i+total]<m*4)return null;
    if(!guardOk(r,i,3,m)||!guardOk(r,i+3+half*4,5,m)||!guardOk(r,i+total-3,3,m))return null;
    let out="",par="";
    for(let k=0;k<half*2;k++){const right=k>=half,p=i+3+k*4+(right?5:0);
      const w=r[p]+r[p+1]+r[p+2]+r[p+3];if(Math.abs(w/m-7)>1.4)return null;
      const g=digit(r,p,right||half===4?[["L",L]]:[["L",L],["G",G]]);if(!g)return null;out+=g[0];if(!right)par+=g[1]}
    if(half===6){const f=PARITY.indexOf(par);if(f<0)return null;out=f+out}
    return valid(out)?out:null;
  }
  function decodeLine(v){
    const q=runsOf(v);if(!q||q.runs.length<45)return null;
    for(let pass=0;pass<2;pass++){
      const r=pass?q.runs.slice().reverse():q.runs;
      const dark0=pass?(q.runs.length%2?q.first:!q.first):q.first;
      for(let i=dark0?0:1;i<r.length;i+=2){const c=tryAt(r,i,6)||tryAt(r,i,4);if(c)return c}
    }
    return null;
  }
  // img: ImageData. Tastet waagerechte und senkrechte Linien ab, dadurch klappt auch ein gedrehter Code.
  function decode(img,lines=22){
    const{width:w,height:h,data:d}=img;
    const px=(x,y)=>{const o=(y*w+x)*4;return d[o]*.3+d[o+1]*.59+d[o+2]*.11};
    for(const avg of[1,0])for(let k=0;k<lines;k++){
      // von der Mitte nach außen
      const f=.5+(k%2?1:-1)*Math.ceil(k/2)/lines*.9;
      for(const hor of[true,false]){
        const len=hor?w:h,oth=hor?h:w,c=Math.max(1,Math.min(oth-2,Math.round(f*oth))),v=new Float32Array(len);
        for(let i=0;i<len;i++)v[i]=hor?(avg?(px(i,c-1)+px(i,c)+px(i,c+1))/3:px(i,c)):(avg?(px(c-1,i)+px(c,i)+px(c+1,i))/3:px(c,i));
        const r=decodeLine(v);if(r)return r;
      }
    }
    return null;
  }
  // Streifenmuster als "1010…" (für Tests)
  function encode(code){
    const bits=(p,dark)=>p.map((n,i)=>((i%2===0)===dark?"1":"0").repeat(n)).join("");
    const d=[...code].map(Number);
    if(d.length===8)return"101"+d.slice(0,4).map(x=>bits(L[x],false)).join("")+"01010"+d.slice(4).map(x=>bits(L[x],true)).join("")+"101";
    const par=PARITY[d[0]];
    return"101"+d.slice(1,7).map((x,i)=>bits(par[i]==="L"?L[x]:G[x],false)).join("")+"01010"+d.slice(7).map(x=>bits(L[x],true)).join("")+"101";
  }
  return{decode,decodeLine,valid,normalize,encode};
})();
if(typeof module!=="undefined")module.exports=Barcode;
