const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function harness(){
 let Class, mobile=true, pack=null, clicks=0;
 const messages=['metroEarly','metroLater','metroPassed'].map(state=>({dataset:{stickyMetro:state},hidden:false}));
 const listeners={}, labels={textContent:''},price={textContent:''},delivery={querySelectorAll:()=>messages,addEventListener(){}};
 const styles=new Map();
 const form={querySelector:s=>s==='[name="id"]'?{value:'101'}:{value:'1'}};
 const main={disabled:false,textContent:'Add to cart',form,getBoundingClientRect:()=>({bottom:-10}),getAttribute:()=>null,click(){clicks++;}};
 const button={disabled:false,addEventListener:(name,fn)=>{listeners[name]=fn;},toggleAttribute(){}};
 const section={querySelector:s=>s==='product-form'?{}:s==='playtime-pack-selector'?pack:s.includes('[name="add"]')?main:null,addEventListener(){}};
 const context={HTMLElement:class{},customElements:{get:()=>null,define:(name,cls)=>{Class=cls;}},Intl,Date,JSON,Number,Math,AbortController,
 window:{addEventListener(){}},document:{addEventListener(){},querySelector:()=>null,documentElement:{style:{setProperty:(k,v)=>styles.set(k,v),removeProperty:k=>styles.delete(k)}}},
 MutationObserver:class{observe(){} disconnect(){}},setInterval:()=>1,clearInterval(){},requestAnimationFrame:()=>1,cancelAnimationFrame(){},
 matchMedia:q=>({matches:q.includes('max-width')?mobile:false})};
 vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../assets/tps-mobile-sticky-atc.js'),'utf8'),context);
 const element=new Class();Object.assign(element,{dataset:{currency:'AUD',metroEarly:'Early',metroLater:'Later',metroPassed:'Passed'},closest:()=>section,getBoundingClientRect:()=>({height:100}),querySelector:s=>({'[data-sticky-add]':button,'[data-sticky-label]':labels,'[data-sticky-price]':price,'[data-sticky-delivery]':delivery,'[data-sticky-variants]':{textContent:'{"101":46000}'}}[s])});element.connectedCallback();
 return {element,Class,main,button,form,labels,price,delivery,messages,styles,listeners,setMobile:v=>mobile=v,setPack:v=>pack=v,getClicks:()=>clicks};
}
test('mobile bar appears only after the main purchase button has scrolled past',()=>{const h=harness();assert.equal(h.element.hidden,false);h.main.getBoundingClientRect=()=>({bottom:400});h.element.sync();assert.equal(h.element.hidden,true);h.main.getBoundingClientRect=()=>({bottom:-10});h.setMobile(false);h.element.sync();assert.equal(h.element.hidden,true);});
test('sticky action delegates to the original purchase button once',()=>{const h=harness();h.listeners.click();assert.equal(h.getClicks(),1);h.main.disabled=true;h.listeners.click();assert.equal(h.getClicks(),1);});
test('selected variant, quantity and sold-out state are mirrored',()=>{const h=harness();assert.equal(h.price.textContent,'$460.00');h.form.querySelector=s=>s==='[name="id"]'?{value:'101'}:{value:'2'};h.element.sync();assert.equal(h.price.textContent,'$920.00');h.main.disabled=true;h.main.textContent='Sold out';h.element.sync();assert.equal(h.button.disabled,true);assert.equal(h.labels.textContent,'Sold out');assert.equal(h.price.textContent,'');});
test('mixed multi-bag and Mini Blocks pack prices replace the single-product price',()=>{const h=harness();h.setPack({requiresCustomAdd:()=>true,querySelector:()=>({dataset:{packPrice:'6600'}})});h.element.sync();assert.equal(h.price.textContent,'$66.00');h.setPack({requiresCustomAdd:()=>true,querySelector:()=>({dataset:{packPrice:'18000'}})});h.element.sync();assert.equal(h.price.textContent,'$180.00');});
test('metro date wording changes at midnight in Sydney',()=>{const {Class}=harness();assert.equal(Class.metroState(new Date('2026-12-14T12:59:59Z')),'metroEarly');assert.equal(Class.metroState(new Date('2026-12-14T13:00:00Z')),'metroLater');assert.equal(Class.metroState(new Date('2026-12-17T13:00:00Z')),'metroPassed');});
test('only the applicable metro deadline message is visible',()=>{const h=harness();h.Class.metroState=()=> 'metroLater';h.element.sync();assert.deepEqual(h.messages.filter(message=>!message.hidden).map(message=>message.dataset.stickyMetro),['metroLater']);});
test('unmount removes the sticky bar page spacing',()=>{const h=harness();assert.equal(h.styles.get('--tps-mobile-sticky-height'),'100px');h.element.disconnectedCallback();assert.equal(h.styles.has('--tps-mobile-sticky-height'),false);});
