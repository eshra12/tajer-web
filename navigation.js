/* Keep browser/Android back navigation inside the site. Internal page history
   works normally; only the first/root history entry asks before leaving. */
(()=>{
 let armed=false;
 const arm=()=>{if(armed)return;armed=true;history.pushState({tajerGuard:true},'',location.href)};
 arm();
 window.addEventListener('pageshow',arm);
 window.addEventListener('popstate',()=>{
   const hasInternal=history.state?.tajerGuard;
   if(!hasInternal){
     const ok=window.confirm('هل تريد الخروج من تاجر ويب؟');
     if(!ok)history.pushState({tajerGuard:true},'',location.href);
   }
 });
})();
