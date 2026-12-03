'use strict';
const $=id=>document.getElementById(id), cfg=window.WIREDECK_CONFIG || {};
const FEATURES={terminal:'Terminal individual',batch_terminal:'Terminais em massa',inventory:'Cadastro de equipamentos',profiles:'Cadastro de perfis',execute:'Execução de perfis',search:'Busca por serial/MAC',signals:'Sinais por PON',outages:'Quedas por PON',groups:'Mapeamento e reinício de ONTs',duplicates:'Duplicidades',provisioning:'Provisionamento',schedules:'Agendamentos',history:'Histórico e resultados',backup_export:'Exportação de backup',backup_import:'Importação de backup'};
let token='', rows=[], edit=null, busy=false, keyRestore=null;
function message(s){$('message').textContent=s;}
// Revisão 2026-12-02: respostas REST vazias e diagnóstico de autenticação.
async function api(path, options={}) {
    const method = (options.method || 'GET').toUpperCase();
    const isLogin = path.startsWith('/auth/v1/token');
    const stage = isLogin ? 'Login' : path.startsWith('/rest/v1/wiredeck_admins') ? 'Permissão administrativa' : 'Licenças';
    const headers = {apikey:cfg.publishable_key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})};
    let res;
    try { res = await fetch(cfg.url.replace(/\/$/,'')+path,{...options,headers,cache:'no-store'}); }
    catch { throw Error(stage+': não foi possível conectar ao Supabase. Verifique a conexão e o endereço do projeto.'); }
    const raw = await res.text();
    let data = null;
    if(raw.trim()) {
        try { data = JSON.parse(raw); }
        catch { if(res.ok) throw Error(stage+': resposta inválida do servidor ('+res.status+').'); }
    }
    if(!res.ok) {
        if(res.status===401&&token&&!isLogin){logout();throw Error('Sessão encerrada. Entre novamente.');}
        const code = data?.error_code || data?.code || data?.error || '';
        const messages = {PGRST204:'Coluna ausente. Execute ATUALIZAR_PAINEL_LICENCAS.sql no Supabase.',42703:'Coluna ausente. Execute ATUALIZAR_PAINEL_LICENCAS.sql no Supabase.',42501:'Acesso negado. Confira a conta administrativa e execute ATUALIZAR_PAINEL_LICENCAS.sql.',invalid_credentials:'E-mail ou senha incorretos.',email_not_confirmed:'E-mail ainda não confirmado.',email_provider_disabled:'Autenticação por e-mail desativada.',captcha_failed:'Falha na validação do CAPTCHA.',over_request_rate_limit:'Muitas tentativas. Tente novamente mais tarde.',user_banned:'Conta bloqueada.'};
        const safeCode = typeof code==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(code) ? code : '';
        throw Error(stage+': '+(messages[code] || 'operação não concluída')+' (HTTP '+res.status+(safeCode?', '+safeCode:'')+').');
    }
    if(!raw.trim()) {
        const prefer = options.headers?.Prefer || '';
        if(path.startsWith('/rest/v1/') && /^(POST|PATCH|PUT|DELETE)$/.test(method) && (res.status===204 || prefer.includes('return=minimal'))) return null;
        throw Error(stage+': resposta vazia inesperada (HTTP '+res.status+').');
    }
    return data;
}
const rest='/rest/v1/wiredeck_licenses';
function logout(){token='';rows=[];edit=null;$('dashboard').hidden=true;$('login').hidden=false;$('logout').hidden=true;$('rows').replaceChildren();if($('editor').open)$('editor').close();if($('keyDialog').open)$('keyDialog').close();if($('restoreDialog').open)$('restoreDialog').close();keyRestore=null;$('originalKey').value='';$('keyValue').value='';}
$('logout').onclick=logout;
$('loginForm').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;message('');try{if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(cfg.url)||!cfg.publishable_key)throw Error('Configure o projeto antes de entrar.');const d=await api('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:$('email').value.trim(),password:$('password').value})});if(!d || typeof d.access_token!=='string' || !d.access_token)throw Error('Login: o Supabase não retornou uma sessão válida.');token=d.access_token;const admins=await api('/rest/v1/wiredeck_admins?select=user_id&limit=1');if(!Array.isArray(admins))throw Error('Permissão administrativa: resposta inválida.');if(!admins.length){logout();throw Error('Conta sem permissão administrativa.');}$('login').hidden=true;$('dashboard').hidden=false;$('logout').hidden=false;await load();message('Acesso autorizado.');}catch(e){if($('login').hidden===false)logout();message(e.message);}finally{$('password').value='';busy=false;}};
async function load(){let next=[];for(let offset=0;;offset+=500){const page=await api(rest+'?select=id,label,key_hint,active,expires_at,features,machine,device,activated_at,last_seen,version,offline_hours,feature_windows,sync_minutes&order=created_at.desc,id.asc&limit=500&offset='+offset);if(!Array.isArray(page))throw Error('Licenças: resposta inválida ao carregar a lista.');next.push(...page);if(page.length<500)break;}rows=next;render();}
function state(r){return !r.active?'Bloqueada':r.expires_at&&Date.parse(r.expires_at)<=Date.now()?'Vencida':r.machine?'Ativa':'Aguardando ativação';}
const date=x=>x?new Date(x).toLocaleString('pt-BR'):'—';
function cell(tr,value,sub){let td=tr.insertCell();td.textContent=value;if(sub){const s=document.createElement('small');s.textContent=sub;td.append(s);}return td;}
function btn(parent,label,click,kind='secondary'){const b=document.createElement('button');b.type='button';b.className=kind;b.textContent=label;b.onclick=click;parent.append(b);}
function render(){const counts={Ativa:0,Bloqueada:0,Vencida:0,'Aguardando ativação':0};rows.forEach(r=>counts[state(r)]++);$('active').textContent=counts.Ativa;$('blocked').textContent=counts.Bloqueada;$('expired').textContent=counts.Vencida;$('unused').textContent=counts['Aguardando ativação'];const q=$('filter').value.toLowerCase();$('rows').replaceChildren();for(const r of rows.filter(r=>[r.label,r.device,r.key_hint,r.machine].join(' ').toLowerCase().includes(q))){const tr=$('rows').insertRow();cell(tr,r.label,'Final: '+r.key_hint);let st=cell(tr,state(r));st.className='status '+(state(r)==='Ativa'?'good':state(r)==='Bloqueada'||state(r)==='Vencida'?'bad':'warn');cell(tr,r.expires_at?date(r.expires_at):'Indeterminada');cell(tr,r.device||'Não vinculada',r.machine?r.machine.slice(0,16)+'…':'');cell(tr,date(r.last_seen),r.version?'v'+r.version:'');cell(tr,r.features.length+' de '+Object.keys(FEATURES).length,Object.keys(r.feature_windows||{}).length+' com horário · '+(r.sync_minutes||5)+' min');let actions=tr.insertCell();btn(actions,'Visualizar chave',()=>viewKey(r));btn(actions,'Editar',()=>open(r));btn(actions,r.active?'Bloquear':'Desbloquear',async()=>{if(!confirm((r.active?'Bloquear':'Desbloquear')+' '+r.label+'?'))return;await mutate(r.id,{active:!r.active});});btn(actions,'Excluir',()=>deleteLicense(r),'danger');}}
async function mutate(id,body){if(busy)return;busy=true;try{await api(rest+'?id=eq.'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(body),headers:{Prefer:'return=minimal'}});await load();message('Alteração salva.');}catch(e){message(e.message);}finally{busy=false;}}
async function deleteLicense(r) {
    if(busy)return;
    if(!confirm('Excluir definitivamente a licença "'+r.label+'" (final '+r.key_hint+')? A chave deixará de funcionar na próxima validação online. A exclusão não pode ser desfeita.'))return;
    busy=true;
    try {
        const result=await api(rest+'?id=eq.'+encodeURIComponent(r.id)+'&select=id',{method:'DELETE',headers:{Prefer:'return=representation'}});
        if(!Array.isArray(result)||result.length!==1||result[0].id!==r.id)throw Error('Exclusão não confirmada. Atualize a lista e confira a permissão DELETE no Supabase.');
        rows=rows.filter(x=>x.id!==r.id);render();message('Licença excluída definitivamente.');
    }catch(e){message(e.message);}finally{busy=false;}
}
$('filter').oninput=render;$('reload').onclick=async()=>{if(busy)return;busy=true;try{await load();message('Lista atualizada.');}catch(e){message(e.message);}finally{busy=false;}};
for(const [k,v] of Object.entries(FEATURES)){const label=document.createElement('label'),checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.value=k;label.append(checkbox,document.createTextNode(v));$('features').append(label);}
const boxes=()=>Array.from($('features').querySelectorAll('input'));
const hourControls={};
function makeInput(type,value){const i=document.createElement('input');i.type=type;i.value=value;return i;}
function makeLabel(text,input){const l=document.createElement('label');l.append(document.createTextNode(text),input);return l;}
for(const [k,v] of Object.entries(FEATURES)){
    const row=document.createElement('div');row.className='hour-row';
    const title=document.createElement('strong');title.textContent=v;
    const mode=document.createElement('select');
    for(const [value,text] of [['always','Sempre (se liberado)'],['daily','Todos os dias'],['date','Data específica']]){const opt=document.createElement('option');opt.value=value;opt.textContent=text;mode.append(opt);}
    mode.value='always';
    const start=makeInput('time','00:00'),end=makeInput('time','18:00'),day=makeInput('date','');
    const times=document.createElement('div');times.className='hour-times';
    const dateLabel=makeLabel('Data inicial',day);times.append(makeLabel('De',start),makeLabel('Até',end),dateLabel);
    function show(){times.hidden=mode.value==='always';dateLabel.hidden=mode.value!=='date';}
    mode.onchange=show;row.append(title,mode,times);$('featureHours').append(row);
    hourControls[k]={mode,start,end,day,show};show();
}
const hhmm=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
function minutes(v){if(!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v))throw Error('Informe um horário válido.');const [h,m]=v.split(':').map(Number);return h*60+m;}
function setHours(r){for(const [k,c] of Object.entries(hourControls)){const rule=r?.feature_windows?.[k];c.mode.value=rule?(rule.date?'date':'daily'):'always';c.start.value=rule?hhmm(rule.start):'00:00';c.end.value=rule?hhmm(rule.end):'18:00';c.day.value=rule?.date||'';c.show();}$('sync').value=String(r?.sync_minutes||5);}
function readHours(){const result={};for(const [k,c] of Object.entries(hourControls)){if(c.mode.value==='always')continue;const start=minutes(c.start.value),end=minutes(c.end.value);if(start===end)throw Error(FEATURES[k]+': início e fim devem ser diferentes.');const date=c.mode.value==='date'?c.day.value:null;if(c.mode.value==='date'&&!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error(FEATURES[k]+': informe a data.');result[k]={start,end,date};}return result;}

$('all').onclick=()=>boxes().forEach(b=>b.checked=true);$('none').onclick=()=>boxes().forEach(b=>b.checked=false);
function showDate(){const on=$('period').value==='custom';$('dateLabel').hidden=!on;$('expires').required=on;}$('period').onchange=showDate;
function localDate(s){let d=new Date(s);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
function open(r){edit=r||null;$('editorTitle').textContent=r?'Editar licença':'Nova licença';$('label').value=r?.label||'';$('period').value=r?.expires_at?'custom':'none';$('expires').value=r?.expires_at?localDate(r.expires_at):'';$('offline').value=r?.offline_hours||24;boxes().forEach(b=>b.checked=r?r.features.includes(b.value):true);setHours(r);showDate();$('editor').showModal();}
$('new').onclick=()=>open(null);$('cancel').onclick=()=>$('editor').close();
const hex=a=>Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,'0')).join('');
$('editForm').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;try{const p=$('period').value;const expiry=p==='none'?null:p==='custom'?new Date($('expires').value).toISOString():new Date(Date.now()+Number(p)*86400000).toISOString();const body={label:$('label').value.trim(),expires_at:expiry,offline_hours:Number($('offline').value),features:boxes().filter(b=>b.checked).map(b=>b.value),feature_windows:readHours(),sync_minutes:Number($('sync').value)};if(!body.label)throw Error('Informe um nome.');if(edit){const saved=await api(rest+'?id=eq.'+encodeURIComponent(edit.id)+'&select=id',{method:'PATCH',body:JSON.stringify(body),headers:{Prefer:'return=representation'}});if(!Array.isArray(saved)||saved.length!==1||saved[0].id!==edit.id)throw Error('Alteração não confirmada pelo banco.');$('editor').close();message('Licença atualizada.');}else{const key='WDK-'+hex(crypto.getRandomValues(new Uint8Array(24))).toUpperCase();body.key_hash=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)));body.key_hint=key.slice(-8);body.license_key=key;await api(rest,{method:'POST',body:JSON.stringify(body),headers:{Prefer:'return=minimal'}});$('editor').close();showKey(key,'Chave criada');message('Licença criada.');}await load();}catch(e){message(e.message);if($('editor').open)alert(e.message);}finally{busy=false;}};

function showKey(key,title) {
    $('keyTitle').textContent=title;
    $('keyValue').value=key;
    $('copyKey').textContent='Copiar chave';
    $('keyDialog').showModal();
}
async function viewKey(r) {
    if(busy)return;
    busy=true;
    try {
        const result=await api(rest+'?select=license_key&id=eq.'+encodeURIComponent(r.id)+'&limit=1');
        if(!Array.isArray(result)||result.length!==1)throw Error('Licença não encontrada ou acesso negado.');
        const key=result[0].license_key;
        if(key===null){keyRestore=r;$('originalKey').value='';$('restoreMessage').textContent='';$('restoreDialog').showModal();message('Licença antiga: a chave original não foi armazenada. Informe a chave original, se ainda a possuir.');return;}
        if(typeof key!=='string'||!/^WDK-[A-F0-9]{48}$/.test(key))throw Error('Chave de licença inválida.');
        showKey(key,'Chave de licença');
        message('');
    }catch(e){message(e.message);}finally{busy=false;}
}

$('copyKey').onclick=async()=>{try{await navigator.clipboard.writeText($('keyValue').value);$('copyKey').textContent='Copiada';}catch{$('keyValue').select();}};$('closeKey').onclick=()=>$('keyDialog').close();$('keyDialog').onclose=()=>{$('keyValue').value='';$('copyKey').textContent='Copiar chave';};

$('saveKey').onclick=()=>{const key=$('keyValue').value;if(!/^WDK-[A-F0-9]{48}$/.test(key))return;const blob=new Blob([key+'\n'],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='Wiredeck-licenca-'+key.slice(-8)+'.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};

// Registra apenas a chave original; não troca o hash nem o vínculo de máquina.
$('restoreForm').onsubmit=async e=>{
    e.preventDefault();if(busy||!keyRestore)return;busy=true;
    const r=keyRestore;
    try {
        const key=$('originalKey').value.trim().toUpperCase();
        if(!/^WDK-[A-F0-9]{48}$/.test(key))throw Error('Informe a chave original completa (WDK- + 48 caracteres hexadecimais).');
        const hash=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)));
        const result=await api(rest+'?id=eq.'+encodeURIComponent(r.id)+'&key_hash=eq.'+hash+'&license_key=is.null&select=id',{method:'PATCH',body:JSON.stringify({license_key:key}),headers:{Prefer:'return=representation'}});
        if(!Array.isArray(result)||result.length!==1||result[0].id!==r.id)throw Error('A chave não corresponde a esta licença ou já foi registrada. Feche e tente visualizar novamente.');
        $('restoreDialog').close();keyRestore=null;$('originalKey').value='';showKey(key,'Chave de licença');message('Chave original registrada. Ativação e permissões preservadas.');
    }catch(e){$('restoreMessage').textContent=e.message;message(e.message);}finally{busy=false;}
};
$('cancelRestore').onclick=()=>$('restoreDialog').close();
$('restoreDialog').onclose=()=>{keyRestore=null;$('originalKey').value='';$('restoreMessage').textContent='';};
