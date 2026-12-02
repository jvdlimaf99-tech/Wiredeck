'use strict';

const $ = id => document.getElementById(id);
const cfg = window.WIREDECK_CONFIG;

const FEATURES = {
    terminal: 'Terminal individual',
    batch_terminal: 'Terminais em massa',
    inventory: 'Cadastro de equipamentos',
    profiles: 'Cadastro de perfis',
    execute: 'Execução de perfis',
    search: 'Busca por serial/MAC',
    signals: 'Sinais por PON',
    outages: 'Quedas por PON',
    groups: 'Mapeamento e reinício de ONTs',
    duplicates: 'Duplicidades',
    provisioning: 'Provisionamento',
    schedules: 'Agendamentos',
    history: 'Histórico e resultados',
    backup_export: 'Exportação de backup',
    backup_import: 'Importação de backup'
};

let token = '';
let rows = [];
let edit = null;
let busy = false;

function message(s) {
    $('message').textContent = s;
}

async function api(path, options = {}) {
    const headers = {
        apikey: cfg.publishable_key,
        'Content-Type': 'application/json',
        ...(token ? {
            Authorization: 'Bearer ' + token
        } : {}),
        ...(options.headers || {})
    };

    const res = await fetch(
        cfg.url.replace(/\/$/, '') + path,
        {
            ...options,
            headers,
            cache: 'no-store'
        }
    );

    if (!res.ok) {
        if (res.status === 401 && token) {
            logout();
            throw Error('Sessão encerrada. Entre novamente.');
        }

        throw Error(
            'Operação não concluída (' + res.status + ').'
        );
    }

    // Corrige respostas vazias do Supabase.
    const raw = await res.text();

    if (!raw.trim()) {
        if (
            res.status === 204 ||
            /^(POST|PATCH|PUT|DELETE)$/i.test(
                options.method || 'GET'
            )
        ) {
            return null;
        }

        throw Error(
            'Resposta vazia do servidor (' +
            res.status + ').'
        );
    }

    return JSON.parse(raw);
}

const rest = '/rest/v1/wiredeck_licenses';

function logout() {
    token = '';
    rows = [];
    edit = null;

    $('dashboard').hidden = true;
    $('login').hidden = false;
    $('logout').hidden = true;

    $('rows').replaceChildren();

    if ($('editor').open) {
        $('editor').close();
    }

    if ($('keyDialog').open) {
        $('keyDialog').close();
    }

    $('keyValue').value = '';
}

$('logout').onclick = logout;

$('loginForm').onsubmit = async e => {
    e.preventDefault();

    if (busy) return;

    busy = true;
    message('');

    try {
        if (
            !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(
                cfg.url
            ) ||
            !cfg.publishable_key
        ) {
            throw Error(
                'Configure o projeto antes de entrar.'
            );
        }

        const d = await api(
            '/auth/v1/token?grant_type=password',
            {
                method: 'POST',
                body: JSON.stringify({
                    email: $('email').value,
                    password: $('password').value
                })
            }
        );

        token = d.access_token;

        const admins = await api(
            '/rest/v1/wiredeck_admins?select=user_id&limit=1'
        );

        if (!admins.length) {
            logout();

            throw Error(
                'Conta sem permissão administrativa.'
            );
        }

        $('login').hidden = true;
        $('dashboard').hidden = false;
        $('logout').hidden = false;

        await load();

    } catch (e) {
        message(e.message);
    } finally {
        $('password').value = '';
        busy = false;
    }
};

async function load() {
    let next = [];

    for (let offset = 0; ; offset += 500) {
        const page = await api(
            rest +
            '?select=id,label,key_hint,active,expires_at,' +
            'features,machine,device,activated_at,last_seen,' +
            'version,offline_hours' +
            '&order=created_at.desc,id.asc' +
            '&limit=500&offset=' + offset
        );

        next.push(...page);

        if (page.length < 500) {
            break;
        }
    }

    rows = next;
    render();
}

function state(r) {
    if (!r.active) {
        return 'Bloqueada';
    }

    if (
        r.expires_at &&
        Date.parse(r.expires_at) <= Date.now()
    ) {
        return 'Vencida';
    }

    if (r.machine) {
        return 'Ativa';
    }

    return 'Aguardando ativação';
}

const date = x =>
    x ? new Date(x).toLocaleString('pt-BR') : '—';

function cell(tr, value, sub) {
    let td = tr.insertCell();

    td.textContent = value;

    if (sub) {
        const s = document.createElement('small');
        s.textContent = sub;
        td.append(s);
    }

    return td;
}

function btn(parent, label, click) {
    const b = document.createElement('button');

    b.type = 'button';
    b.className = 'secondary';
    b.textContent = label;
    b.onclick = click;

    parent.append(b);
}

function render() {
    const counts = {
        Ativa: 0,
        Bloqueada: 0,
        Vencida: 0,
        'Aguardando ativação': 0
    };

    rows.forEach(r => counts[state(r)]++);

    $('active').textContent = counts.Ativa;
    $('blocked').textContent = counts.Bloqueada;
    $('expired').textContent = counts.Vencida;
    $('unused').textContent =
        counts['Aguardando ativação'];

    const q = $('filter').value.toLowerCase();

    $('rows').replaceChildren();

    const filteredRows = rows.filter(r =>
        [
            r.label,
            r.device,
            r.key_hint,
            r.machine
        ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );

    for (const r of filteredRows) {
        const tr = $('rows').insertRow();

        cell(
            tr,
            r.label,
            'Final: ' + r.key_hint
        );

        const status = state(r);

        let st = cell(tr, status);

        st.className =
            'status ' +
            (
                status === 'Ativa'
                    ? 'good'
                    : status === 'Bloqueada' ||
                      status === 'Vencida'
                        ? 'bad'
                        : 'warn'
            );

        cell(
            tr,
            r.expires_at
                ? date(r.expires_at)
                : 'Indeterminada'
        );

        cell(
            tr,
            r.device || 'Não vinculada',
            r.machine
                ? r.machine.slice(0, 16) + '…'
                : ''
        );

        cell(
            tr,
            date(r.last_seen),
            r.version ? 'v' + r.version : ''
        );

        cell(
            tr,
            r.features.length +
            ' de ' +
            Object.keys(FEATURES).length
        );

        let actions = tr.insertCell();

        btn(
            actions,
            'Editar',
            () => open(r)
        );

        btn(
            actions,
            r.active ? 'Bloquear' : 'Desbloquear',
            async () => {
                if (
                    !confirm(
                        (
                            r.active
                                ? 'Bloquear'
                                : 'Desbloquear'
                        ) +
                        ' ' +
                        r.label +
                        '?'
                    )
                ) {
                    return;
                }

                await mutate(r.id, {
                    active: !r.active
                });
            }
        );
    }
}

async function mutate(id, body) {
    if (busy) return;

    busy = true;

    try {
        await api(
            rest + '?id=eq.' + encodeURIComponent(id),
            {
                method: 'PATCH',
                body: JSON.stringify(body),
                headers: {
                    Prefer: 'return=minimal'
                }
            }
        );

        await load();

        message('Alteração salva.');

    } catch (e) {
        message(e.message);
    } finally {
        busy = false;
    }
}

$('filter').oninput = render;

$('reload').onclick = async () => {
    if (busy) return;

    busy = true;

    try {
        await load();
        message('Lista atualizada.');
    } catch (e) {
        message(e.message);
    } finally {
        busy = false;
    }
};

for (const [k, v] of Object.entries(FEATURES)) {
    const label = document.createElement('label');

    const checkbox =
        document.createElement('input');

    checkbox.type = 'checkbox';
    checkbox.value = k;

    label.append(
        checkbox,
        document.createTextNode(v)
    );

    $('features').append(label);
}

const boxes = () =>
    Array.from(
        $('features').querySelectorAll('input')
    );

$('all').onclick = () =>
    boxes().forEach(b => b.checked = true);

$('none').onclick = () =>
    boxes().forEach(b => b.checked = false);

function showDate() {
    const on = $('period').value === 'custom';

    $('dateLabel').hidden = !on;
    $('expires').required = on;
}

$('period').onchange = showDate;

function localDate(s) {
    let d = new Date(s);

    return new Date(
        d.getTime() -
        d.getTimezoneOffset() * 60000
    )
    .toISOString()
    .slice(0, 16);
}

function open(r) {
    edit = r || null;

    $('editorTitle').textContent =
        r ? 'Editar licença' : 'Nova licença';

    $('label').value = r?.label || '';

    $('period').value =
        r?.expires_at ? 'custom' : 'none';

    $('expires').value =
        r?.expires_at
            ? localDate(r.expires_at)
            : '';

    $('offline').value =
        r?.offline_hours || 24;

    boxes().forEach(b => {
        b.checked = r
            ? r.features.includes(b.value)
            : true;
    });

    showDate();

    $('editor').showModal();
}

$('new').onclick = () => open(null);

$('cancel').onclick = () =>
    $('editor').close();

const hex = a =>
    Array.from(
        new Uint8Array(a),
        b => b.toString(16).padStart(2, '0')
    ).join('');

$('editForm').onsubmit = async e => {
    e.preventDefault();

    if (busy) return;

    busy = true;

    try {
        const p = $('period').value;

        const expiry =
            p === 'none'
                ? null
                : p === 'custom'
                    ? new Date(
                        $('expires').value
                    ).toISOString()
                    : new Date(
                        Date.now() +
                        Number(p) * 86400000
                    ).toISOString();

        const body = {
            label: $('label').value.trim(),
            expires_at: expiry,
            offline_hours: Number(
                $('offline').value
            ),
            features: boxes()
                .filter(b => b.checked)
                .map(b => b.value)
        };

        if (!body.label) {
            throw Error('Informe um nome.');
        }

        if (edit) {
            await api(
                rest +
                '?id=eq.' +
                encodeURIComponent(edit.id),
                {
                    method: 'PATCH',
                    body: JSON.stringify(body),
                    headers: {
                        Prefer: 'return=minimal'
                    }
                }
            );

            $('editor').close();

            message('Licença atualizada.');

        } else {
            const key =
                'WDK-' +
                hex(
                    crypto.getRandomValues(
                        new Uint8Array(24)
                    )
                ).toUpperCase();

            body.key_hash = hex(
                await crypto.subtle.digest(
                    'SHA-256',
                    new TextEncoder().encode(key)
                )
            );

            body.key_hint = key.slice(-8);

            await api(rest, {
                method: 'POST',
                body: JSON.stringify(body),
                headers: {
                    Prefer: 'return=minimal'
                }
            });

            $('editor').close();

            $('keyValue').value = key;
            $('keyDialog').showModal();

            message('Licença criada.');
        }

        await load();

    } catch (e) {
        message(e.message);

        if ($('editor').open) {
            alert(e.message);
        }
    } finally {
        busy = false;
    }
};

$('copyKey').onclick = async () => {
    try {
        await navigator.clipboard.writeText(
            $('keyValue').value
        );

        $('copyKey').textContent = 'Copiada';

    } catch {
        $('keyValue').select();
    }
};

$('closeKey').onclick = () =>
    $('keyDialog').close();

$('keyDialog').onclose = () => {
    $('keyValue').value = '';

    $('copyKey').textContent = 'Copiar chave';
};
