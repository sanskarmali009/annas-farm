'use strict';
const $ = id => document.getElementById(id);
const roles = {
  farmer:{login:'/api/farmers/login',register:'/api/farmers/register',destination:'/farmer/',tokenKey:'af_farmer_token',userKey:'af_farmer_user',identifier:'mobile',note:'List your vegetables and manage your produce submissions.'},
  vendor:{login:'/api/auth/vendor/login',register:'/api/auth/vendor/register',destination:'/vendor/#home',tokenKey:'af_token',userKey:'af_user',identifier:'mobile',note:'Order vegetables for your hotel, restaurant or shop.'},
  admin:{login:'/api/auth/admin/login',destination:'/admin/',tokenKey:'af_admin_token',userKey:'af_admin_user',identifier:'email',note:'Manage Anna’s Farm accounts, inventory, orders and farmer listings.'}
};
const params=new URLSearchParams(location.search);
let role=Object.hasOwn(roles,params.get('role'))?params.get('role'):'vendor';
let mode=params.get('mode')==='register'?'register':'login';
let busy=false;
let farms=[];
const farmField=$('farm-code');
farmField.value=params.get('farm')||localStorage.getItem('af_'+role+'_farm')||'AF001';
async function loadFarms(){
 try{const res=await fetch('/api/platform/farms');farms=await res.json(); const list=$('farm-options');list.replaceChildren();
 for(const f of farms){const opt=document.createElement('option');opt.value=f.code;opt.label=f.name+' · '+f.city;list.append(opt);} updateFarmInfo();
 }catch(e){$('farm-info').textContent='Cannot load supplier list. Enter the farm code.';}
}
function selectedFarm(){const q=farmField.value.trim().toLowerCase();const exact=farms.find(f=>f.code.toLowerCase()===q);if(exact)return exact;const matches=farms.filter(f=>f.name.toLowerCase()===q);return matches.length===1?matches[0]:null;}
function updateFarmInfo(){const f=selectedFarm();$('farm-info').textContent=f?f.name+' · '+f.city+' · '+f.code:'Enter an exact farm name or code.';}
farmField.addEventListener('input',updateFarmInfo);
loadFarms();

function message(id,text='',success=false){const el=$(id);el.textContent=text;el.hidden=!text;el.classList.toggle('success',success);}
function render({preserveMessage=false}={}){
  document.querySelectorAll('input[name="role"]').forEach(el=>{el.checked=el.value===role;el.disabled=busy;});
  $('login-form').hidden=mode!=='login';$('register-form').hidden=mode!=='register';
  $('form-title').textContent=mode==='login'?'Welcome back':'Create your account';
  $('form-subtitle').textContent=mode==='login'?'Select your account type to sign in.':'Enter your details to join Anna’s Farm.';
  $('role-note').textContent=roles[role].note;
  const admin=role==='admin';
  $('identifier-label').textContent=admin?'Email address':'Mobile number';
  $('identifier').type=admin?'email':'tel';
  $('identifier').placeholder=admin?'Enter your admin email':'Enter your mobile number';
  $('identifier').inputMode=admin?'email':'tel';
  $('switch-line').hidden=false;
  $('farm-field').hidden=admin&&mode==='register';
  $('supplier-fields').hidden=!admin;
  document.querySelectorAll('#supplier-fields input').forEach(el=>el.disabled=!admin);
  $('reg-password').minLength=admin?8:6; $('reg-password').placeholder=admin?'At least 8 characters':'At least 6 characters';
  $('reg-mobile-field').hidden=admin;$('reg-mobile').disabled=admin;
  $('farm-code').disabled=busy;
  $('admin-note').hidden=!admin;
  $('switch-prompt').textContent=mode==='login'?'New to Anna’s Farm?':'Already have an account?';
  $('switch-mode').textContent=mode==='login'?'Create an account':'Sign in';
  $('vendor-fields').hidden=role!=='vendor';$('farmer-fields').hidden=role!=='farmer';
  document.querySelectorAll('#vendor-fields input').forEach(el=>el.disabled=role!=='vendor');
  document.querySelectorAll('#farmer-fields input').forEach(el=>el.disabled=role!=='farmer');
  $('login-submit').disabled=busy;$('register-submit').disabled=busy;$('switch-mode').disabled=busy;
  if(!preserveMessage){message('login-message');message('register-message');}
}
function resetPasswords(){
  $('password').value=''; $('password').type='password';$('toggle-password').textContent='Show';$('toggle-password').setAttribute('aria-label','Show password');
  $('reg-password').value='';$('reg-confirm').value='';
}
document.querySelectorAll('input[name="role"]').forEach(el=>el.addEventListener('change',()=>{
  if(busy)return;role=el.value;if(role==='admin')mode='login';$('identifier').value='';resetPasswords();render();
}));
$('switch-mode').addEventListener('click',()=>{if(busy)return;mode=mode==='login'?'register':'login';resetPasswords();render();});
$('toggle-password').addEventListener('click',()=>{
  const show=$('password').type==='password';$('password').type=show?'text':'password';$('toggle-password').textContent=show?'Hide':'Show';$('toggle-password').setAttribute('aria-label',show?'Hide password':'Show password');
});
async function post(url,body,code){
  const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(code?{'X-Farm-Code':code}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const result=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(result.error||'Unable to complete the request. Please try again.');
  return result;
}
function errorText(err){return err.name==='TimeoutError'||err.name==='TypeError'?'Cannot connect to Anna’s Farm. Make sure the server is running and try again.':err.message;}
$('login-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;message('login-message');
  if(!e.currentTarget.reportValidity())return;
  const selected=roles[role],selectedRole=role;
  const identifier=$('identifier').value.trim();const password=$('password').value;
  await loadFarms();
  const farm=selectedFarm();
  if(!farm){message('login-message','Choose an active supplier by its farm code or name.');return;}
  if(!identifier||!password){message('login-message','Please enter your credentials.');return;}
  busy=true;render({preserveMessage:true});$('login-submit').textContent='Signing in…';
  try{
    const result=await post(selected.login,{[selected.identifier]:identifier,password},farm.code);
    if(!result.token||result.role!==selectedRole)throw new Error('Unexpected account type. Please try again.');
    const {token,...user}=result;
    localStorage.setItem('af_'+selectedRole+'_farm',farm.code);
    localStorage.setItem('af_'+selectedRole+'_farm_name',farm.name);
    localStorage.setItem(selected.tokenKey,token);
    localStorage.setItem(selected.userKey,JSON.stringify(user));
    location.assign(selected.destination);
  }catch(err){message('login-message',errorText(err));}
  finally{busy=false;render({preserveMessage:true});$('login-submit').innerHTML='Sign in <span aria-hidden="true">→</span>';}
});
$('register-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;message('register-message');
  if(!e.currentTarget.reportValidity())return;
  const form=e.currentTarget; const body=Object.fromEntries(new FormData(form));for(const k of Object.keys(body)){if(k!=='password')body[k]=body[k].trim();}
  if(body.password!==$('reg-confirm').value){message('register-message','Passwords do not match.');return;}
  await loadFarms();
  const farm=selectedFarm();
  if(role!=='admin'&&!farm){message('register-message','Choose an active supplier.');return;}
  const selected=roles[role];busy=true;render({preserveMessage:true});$('register-submit').textContent='Creating account…';
  try{
    if(role==='admin'){
      const result=await post('/api/platform/supplier/register',{name:body.farm_name,owner_name:body.name,email:body.supplier_email,city:body.supplier_city,password:body.password});
      form.reset(); mode='login'; render(); farmField.value=result.code;$('identifier').value=body.supplier_email;
      message('login-message','Application submitted. Your farm code is '+result.code+'. Save it. Wait for platform approval.',true);return;
    }
    await post(selected.register,body,farm.code);
    form.reset();mode='login';render();$('identifier').value=body.mobile;
    message('login-message',role==='vendor'?'Account created. Please wait for Admin approval before signing in.':'Account created. You can sign in now.',true);
  }catch(err){message('register-message',errorText(err));}
  finally{busy=false;render({preserveMessage:true});$('register-submit').innerHTML='Create account <span aria-hidden="true">→</span>';}
});
render();

