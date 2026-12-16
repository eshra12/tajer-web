import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, PLATFORM_OWNER_EMAIL } from "./config.js";
const db=createClient(SUPABASE_URL,SUPABASE_ANON_KEY),$=id=>document.getElementById(id);
if(!$('planManager')){} else {
 const {data:{session}}=await db.auth.getSession();
 if(!session || (session.user.email||'').toLowerCase()!==PLATFORM_OWNER_EMAIL.toLowerCase()) { $('planManager').hidden=true; }
 else {
  let editing=null;
  const say=t=>$('planMsg').textContent=t||'';
  const reset=()=>{editing=null;$('planEditor').hidden=true;$('planCode').disabled=false;['planCode','planName','planPrice','planDuration','planLimit','planFeatures'].forEach(id=>$(id).value='');$('planDuration').value=30;$('planActive').value='true';say('')};
  async function load(){const {data,error}=await db.from('plans').select('*').order('price_egp');if(error){$('plansList').textContent=error.message;return}
   if($('plan')){$('plan').innerHTML=(data||[]).map(p=>`<option value="${esc(p.code)}">${esc(p.name)} — ${Number(p.price_egp).toLocaleString('ar-EG')} ج.م</option>`).join('')}
   $('plansList').innerHTML=(data||[]).map(p=>`<article class="panel"><b>${esc(p.name)}</b><p>${Number(p.price_egp).toLocaleString('ar-EG')} ج.م • ${p.duration_days} يوم</p><small>الحد: ${p.product_limit==null?'غير محدود':p.product_limit} منتج • ${p.active?'مفعّلة':'متوقفة'}</small><p>${esc(Object.entries(p.features||{}).map(([k,v])=>typeof v==='boolean'?(v?k:''):String(v)).filter(Boolean).join('، '))}</p><button class="btn small" data-edit="${esc(p.code)}">تعديل</button> <button class="danger" data-toggle="${esc(p.code)}" data-active="${p.active}">${p.active?'إيقاف':'تفعيل'}</button> <button class="danger" data-delete="${esc(p.code)}">حذف</button></article>`).join('')||'لا توجد باقات.';
   $('plansList').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{const p=data.find(x=>x.code===b.dataset.edit);editing=p.code;$('planEditor').hidden=false;$('planCode').value=p.code;$('planCode').disabled=true;$('planName').value=p.name;$('planPrice').value=p.price_egp;$('planDuration').value=p.duration_days;$('planLimit').value=p.product_limit??'';$('planActive').value=String(p.active);$('planFeatures').value=Object.entries(p.features||{}).map(([k,v])=>typeof v==='boolean'?(v?k:''):String(v)).filter(Boolean).join('\n');say('تعديل الباقة: '+p.name)});
   $('plansList').querySelectorAll('[data-toggle]').forEach(b=>b.onclick=async()=>{const {error}=await db.from('plans').update({active:b.dataset.active!=='true'}).eq('code',b.dataset.toggle);say(error?.message||'تم تحديث حالة الباقة');load()});
   $('plansList').querySelectorAll('[data-delete]').forEach(b=>b.onclick=async()=>{if(!confirm('حذف الباقة نهائيًا؟ لن يمكن حذف باقة مستخدمة في اشتراك.'))return;const {error}=await db.from('plans').delete().eq('code',b.dataset.delete);say(error?.message||'تم حذف الباقة');load()});
  }
  function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  $('newPlan').onclick=()=>{reset();$('planEditor').hidden=false};$('cancelPlan').onclick=reset;
  $('savePlan').onclick=async()=>{const code=$('planCode').value.trim().toLowerCase(),name=$('planName').value.trim(),price=Number($('planPrice').value),duration=Number($('planDuration').value),limit=$('planLimit').value===''?null:Number($('planLimit').value),features={};$('planFeatures').value.split('\n').map(x=>x.trim()).filter(Boolean).forEach((x,i)=>features['feature_'+(i+1)]=x);
   if(!/^[a-z][a-z0-9_-]{1,39}$/.test(code)||!name||!Number.isFinite(price)||price<0||!Number.isInteger(duration)||duration<1||duration>3660||(limit!==null&&(!Number.isInteger(limit)||limit<0))){say('راجع البيانات: الكود إنجليزي، والسعر والمدة والحدود أرقام صحيحة.');return}
   const payload={code,name,price_egp:price,duration_days:duration,product_limit:limit,features,active:$('planActive').value==='true'};
   const {error}=editing?await db.from('plans').update(payload).eq('code',editing):await db.from('plans').insert(payload);
   say(error?error.message:'تم حفظ الباقة بنجاح.');if(!error){reset();load()}
  };
  await load();
 }
}
