(()=>{
'use strict';
const root=()=>window.Shopify?.routes?.root||'/';
const api=async(path,body)=>{const response=await fetch(root()+path,{method:body?'POST':'GET',credentials:'same-origin',headers:{'Accept':'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok)throw Error(data.description||data.message||'Unable to update your bag.');return data;};
const read=()=>api('cart.js');const giftLine=i=>i.properties?._tps_christmas_gift==='true';
let busy=false;
function report(el,message){const status=el.querySelector('[data-status], [data-xmas-gift-status]');if(status)status.textContent=message;}
function refresh(){const drawer=document.querySelector('cart-drawer');if(drawer){document.dispatchEvent(new CustomEvent('dispatch:cart-drawer:refresh'));document.dispatchEvent(new CustomEvent('dispatch:cart-drawer:open'));}else{location.assign(root()+'cart');}}
async function add(items,gift){const cart=await read();const old=cart.items.filter(giftLine);const same=old.length===1&&String(old[0].variant_id)===String(gift)&&old[0].quantity===1;
if(gift&&!same)items.push({id:Number(gift),quantity:1,properties:{_tps_christmas_gift:'true'}});
if(items.length)await api('cart/add.js',{items});
if(gift&&!same&&old.length){const updates=Object.fromEntries(old.map(i=>[i.key,0]));await api('cart/update.js',{updates});}
}
async function run(el,fn){if(busy)return;busy=true;const buttons=Array.from(el.querySelectorAll('button')).filter(b=>!b.disabled);buttons.forEach(b=>b.disabled=true);report(el,'Updating your bag…');try{await fn();report(el,'Added to your bag.');refresh();}catch(e){report(el,e.message+' Please check your bag before trying again.');}finally{busy=false;buttons.forEach(b=>b.disabled=false);}}
window.TPSChristmas={addBundle(el,ids,gift){if(ids.length!==2||!gift)return;return run(el,()=>add(ids.map(id=>({id:Number(id),quantity:1})),gift));}};
document.addEventListener('click',e=>{
const link=e.target.closest('[data-xmas-builder-link]');if(link?.dataset.productId){try{sessionStorage.setItem('tps-xmas-first',link.dataset.productId)}catch{}}
const b=e.target.closest('[data-xmas-gift-button]');if(b){const picker=b.closest('[data-xmas-gift-picker]');const card=b.closest('article');const id=card.querySelector('select').value;picker.querySelectorAll('article').forEach(a=>{const active=a===card;a.toggleAttribute('data-selected',active);const btn=a.querySelector('button');btn.setAttribute('aria-pressed',String(active));btn.textContent=active?'Selected':'Choose gift'});report(picker,card.querySelector('strong').textContent+' selected.');try{sessionStorage.setItem('tps-xmas-gift',id)}catch{}if(picker.dataset.placement==='cart')run(picker,()=>add([],id));return;}
const upsell=e.target.closest('[data-xmas-add-set]');if(upsell){const parent=upsell.closest('[data-xmas-upsell]');run(parent,()=>add([{id:Number(parent.querySelector('select').value),quantity:1}],null));return;}
const purchase=e.target.closest('[data-xmas-add-pdp]');if(purchase){const context=purchase.closest('.tps-christmas-context');const form=document.getElementById(context.dataset.formId)||context.closest('product-form')?.querySelector('form[action*="/cart/add"]');const variant=form?.querySelector('[name="id"]')?.value;const gift=context.querySelector('article[data-selected] select')?.value;if(!variant||!gift){report(context,'Choose your set and gift first.');return;}const quantity=Number(form.querySelector('[name="quantity"]')?.value||1);run(context,()=>add([{id:Number(variant),quantity}],gift));}
});
document.addEventListener('change',e=>{if(e.target.matches('[data-xmas-gift-variant]')&&e.target.closest('article').hasAttribute('data-selected')){try{sessionStorage.setItem('tps-xmas-gift',e.target.value)}catch{}const picker=e.target.closest('[data-xmas-gift-picker]');if(picker.dataset.placement==='cart')run(picker,()=>add([],e.target.value));}});
})();