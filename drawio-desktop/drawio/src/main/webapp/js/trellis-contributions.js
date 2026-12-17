/** Private seller views reuse the Exchange dialog, illustrations, tabs and button themes. */
(function (root) {
    'use strict';
    const percent = rate => (rate / 100).toFixed(1) + '%';
    const scale = currency => 10 ** root.TrellisExchangeCore.currencyDigits(currency);
    const money = (amount, currency) => root.TrellisExchangeCore.formatMoney(amount / scale(currency), currency);
    const shareOf = (amount, rate) => Number((BigInt(amount) * BigInt(rate) + 5000n) / 10000n);
    const month = key => new Date(key + '-01T12:00:00Z').toLocaleDateString(undefined, { timeZone: 'UTC', month: 'long', year: 'numeric' });
    const statuses = { current: 'In progress', paid: 'Paid', unpaid: 'Unpaid', pending: 'Checkout pending', closed: 'No payment needed' };
    const kinds = { seeds: 'Seed sales', csa: 'Farm shares' };

    function mount({ host, view, element: el, button, illustration, exchangeNavigation, identityId }) {
        const api = root.trellisContributions;
        const [months, sales, rates, history] = ['Monthly statements', 'Confirm sales', 'Contribution rate', 'History'];
        let data, tab = months, active, session, selectedTarget, editing = false, busy = false, generation = 0;
        let savedEntry, savedMessage = '';
        const section = (cls, ...children) => {
            const node = el('div'); node.className = cls; node.append(...children); return node;
        };
        const box = (...nodes) => section('exchange-section tc-stack', ...nodes);
        const line = (...nodes) => section('tc-line', ...nodes);
        const group = (...nodes) => section('exchange-actions', ...nodes);
        const muted = text => section('exchange-muted', text);
        const note = (...nodes) => section('exchange-next-action tc-stack', ...nodes);
        const primary = (label, action) => { const b = button(label, action, 'open'); b.classList.add('exchange-primary'); return b; };
        const date = at => new Date(at).toLocaleString(undefined, { timeZone: data.zone || undefined, dateStyle: 'medium', timeStyle: 'short' });
        const currentRate = () => data.rates.at(-1)?.rate;
        host.classList.add('tc-contributions');
        const info = el('p'), feedback = el('p'), title = line(el('h3','Contributions'), muted('Private to you · Test mode'));
        feedback.setAttribute('role', 'status');
        host.append(title, info, feedback);
        const nav = exchangeNavigation(host, [months, sales, rates, history], 'Contribution views');
        const panel = () => nav.panels.get(tab).panel;
        const controls = () => host.querySelectorAll('button,input,select');
        const report = (message = '', error = false) => {
            feedback.textContent = message;
            feedback.classList.toggle('tc-error', error);
        };
        function navigate(name, target) {
            if (busy) return;
            tab = name;
            selectedTarget = target;
            nav.activate(name);
        }
        function credentials() {
            return { identityId, generation: session.generation };
        }
        async function load(message = '') {
            const token = ++generation;
            const live = () => generation === token && !view.isClosed();
            const loading = panel();
            loading.replaceChildren(el('p', 'Loading private records…'));
            editing = false;
            report(message || savedMessage);
            savedMessage = '';
            try {
                const next = await root.trellisIdentity.getSession();
                if (!live()) return;
                if (!next || next.identityId !== identityId || session && next.generation !== session.generation) throw Error('Reopen Contributions after signing in.');
                session = next;
                const result = await api.overview({ ...credentials(), sales: tab === sales, target: selectedTarget });
                if (!live()) return;
                data = result;
                info.replaceChildren();
                const writer = data.devices.find(d => d.id === data.writer);
                if (!data.online) info.append(note(el('strong', (writer?.name || 'Contribution desktop') + ' is offline'),
                    muted('Showing the last synced history. Reconnect to record payments, change rates or pay.'), button('Refresh', () => load(), 'open')));
                if (currentRate() === undefined && tab !== rates && tab !== history) { navigate(rates, selectedTarget); return; }
                render();
            } catch (error) {
                if (!live()) return;
                report(error.message, true);
                loading.replaceChildren(group(button('Retry', () => load(), 'open'), button('All statements', () => navigate(months))));
            }
        }
        nav.nav.addEventListener('exchange-view-change', e => {
            if (tab !== e.detail) selectedTarget = null;
            tab = e.detail;
            void load();
        });
        view.onClose(() => { generation++; data = null; });
        view.addDirty?.(() => editing);
        async function save(command, message, destination = months) {
            if (busy || !data.online) return;
            busy = true;
            report(data.local ? 'Saving…' : 'Waiting for the contribution desktop…');
            const enabled = [...controls()].filter(b => !b.disabled);
            enabled.forEach(b => { b.disabled = true; });
            try {
                const id = root.crypto.randomUUID();
                const result = await api.command({ ...credentials(), command: { ...command, head: data.head, id } });
                if (view.isClosed()) return;
                enabled.forEach(b => { b.disabled = false; });
                busy = false;
                if (['sale','adjust'].includes(command.kind)) savedEntry = id;
                editing = false;
                if (destination !== tab) {
                    const target = destination === sales ? selectedTarget : null;
                    savedMessage = message;
                    navigate(destination, target);
                } else await load(result.opened ? 'Complete the test payment in Stripe, then select Check payment.' : result.message || message);
            } catch (error) {
                busy = false;
                if (view.isClosed()) return;
                enabled.forEach(b => { b.disabled = false; });
                report(error.message, true);
                feedback.append(' ', button('Refresh records', () => load(), 'open'));
            }
        }
        function render() {
            const target = panel();
            target.replaceChildren();
            if (tab === sales) return renderSales(target);
            if (tab === history) return renderHistory(target);
            if (tab === rates) return renderRate(target);
            const latest = savedEntry && data.statements.find(s => s.rows.some(row => row.id === savedEntry));
            const current = latest || data.statements.find(s => s.id === active) || data.statements.find(s => s.status === 'unpaid' || s.status === 'pending') || data.statements[0];
            savedEntry = null;
            active = current?.id;
            const details = box();
            target.append(section('tc-columns', sidebar(), details));
            if (current) renderStatement(current, details);
            else details.append(el('h3','Your first statement'), el('p','Confirm a seed sale or farm share payment to start your monthly statement.'), button('Confirm sales', () => navigate(sales), 'open'));
        }
        function sidebar() {
            const rate = section('exchange-section tc-ratebox', section('tc-stack', el('strong','Your rate'), section('tc-big', percent(currentRate())),
                button(tab === rates ? 'Rate history' : 'Change rate', () => navigate(tab === rates ? history : rates), 'open')), illustration('plant'));
            const list = box(el('h4','Statements'));
            list.classList.add('exchange-list', 'tc-months');
            for (const s of data.statements) {
                const b = button('', () => { active = s.id; navigate(months); }, 'open');
                b.classList.add('exchange-row');
                b.setAttribute('aria-pressed', String(s.id === active && tab === months));
                b.append(line(el('strong', month(s.month)), el('strong',money(s.amount,s.currency))), line(el('small',s.rows.length + (s.rows.length === 1 ? ' entry' : ' entries')),el('small',statuses[s.status])));
                list.append(b);
            }
            return section('tc-stack', rate, ...(data.statements.length ? [list] : []));
        }
        function amountField(name, value, currency) {
            const label = el('label', name + ' (' + currency + ')'), input = el('input');
            input.type = 'number'; input.step = String(1 / scale(currency)); input.min = '0';
            input.required = true; input.value = String(value / scale(currency));
            label.append(input);
            return { label, input, read: () => Math.round(input.valueAsNumber * scale(currency)) };
        }
        function renderRate(target) {
            const prior = currentRate(), first = prior === undefined, currency = data.currency;
            const aside = first ? box(illustration('plant'), el('h3','Support TrellisOS'),
                el('p','Your contribution supports development, maintenance and shared infrastructure.'),
                muted('Participation is voluntary. Commercial tools remain available at 0%.')) : sidebar();
            const slider = el('input'), value = el('output'), label = el('label');
            slider.type = 'range'; slider.min = '0'; slider.max = '10'; slider.step = '0.1';
            slider.value = String((prior || 0) / 100);
            slider.setAttribute('aria-label','Contribution rate in percent');
            label.append(slider);
            const example = currency && amountField('Example net sales', scale(currency) * 1000, currency);
            const estimate = section('tc-big');
            estimate.setAttribute('aria-live','polite');
            let chosen = !first;
            const commit = primary(first ? 'Set my rate' : 'Save rate', () => {
                const rate = Math.round(slider.valueAsNumber * 100);
                if (!chosen || rate === prior) return;
                save({ kind:'rate', rate }, 'Your rate is now ' + percent(rate) + '. Earlier confirmations are unchanged.', selectedTarget ? sales : months);
            });
            const zero = button('Choose 0%', () => { slider.value = '0'; choose(); }, 'open');
            function update() {
                const rate = Math.round(slider.valueAsNumber * 100);
                value.textContent = chosen ? percent(rate) : 'Choose a rate';
                slider.setAttribute('aria-valuetext', value.textContent);
                estimate.textContent = chosen && example && example.input.validity.valid && Number.isSafeInteger(example.read()) ?
                    money(shareOf(example.read(), rate), currency) : '—';
                commit.disabled = !data.online || !chosen || rate === prior;
            }
            function choose() { chosen = true; editing = true; update(); }
            slider.addEventListener('input', choose);
            example?.input.addEventListener('input', update);
            update();
            const form = box(el('h3',first ? 'Choose your contribution rate' : 'Change your rate'),
                el('p','Choose a percentage of each sale after processing fees. The rate applies across your gardens.'),
                line(el('strong','Share of net sales'), value), label, line(el('span','0%'),muted('0.1% steps'),el('span','10%')),
                example ? section('tc-fields tc-example', example.label, section('tc-stack', muted('Your contribution'), estimate)) :
                    muted('Choose a currency in User Preferences to see an example.'),
                muted('Only payments confirmed after you save will use this rate. You can change it at any time.'),
                group(commit, ...(first ? [zero] : []), button(first ? 'Maybe later' : 'Cancel', () => { editing = false; if (first) view.close(); else navigate(months); })));
            target.append(section('tc-columns tc-rate-editor', aside, form));
        }
        function renderSales(target) {
            const card = box(line(el('h3','Payments to confirm'), button('Refresh', () => navigate(sales), 'open')),
                muted('Record money received directly from buyers. This does not charge a buyer or confirm a pickup.'));
            if (data.incomplete) card.append(el('p','Some agreements are unavailable. Reconnect to check for additional sales.'));
            if (!data.sales.length) card.append(el('p',selectedTarget ? 'This sale has no remaining amount.' : 'No unconfirmed payments found.'));
            for (const row of data.sales) {
                const action = primary('Confirm payment received', () => editPayment(target, row));
                action.disabled = !data.online;
                card.append(line(group(illustration(row.category === 'seeds' ? 'packet' : 'crate'),
                    section('tc-stack', el('strong',row.label), muted(kinds[row.category] + ' · ' + money(row.remaining,row.currency) + ' remaining'))), action));
            }
            target.append(card);
            if (selectedTarget && data.sales.length && data.online) editPayment(target, data.sales[0]);
        }
        function editPayment(target, row, refund = false) {
            const currency = row.currency;
            const adjustments = refund ? data.statements.flatMap(s => s.rows).filter(r => r.sale === row.id) : [];
            const left = refund ? row.gross + adjustments.reduce((sum,r) => sum + r.gross, 0) : row.remaining;
            const feeLeft = refund ? row.fees + adjustments.reduce((sum,r) => sum + r.fees, 0) : 0;
            const amount = amountField(refund ? 'Refund amount' : 'Amount received', left, currency);
            const fees = amountField(refund ? 'Fees returned' : 'Processing fees', feeLeft, currency);
            amount.input.min = amount.input.step; amount.input.max = String(left / scale(currency));
            const rate = refund ? row.rate : currentRate(), net = el('strong'), share = el('strong');
            const confirm = primary(refund ? 'Record refund' : 'Confirm payment', () => {
                if (!update()) return;
                const values = { gross: amount.read(), fees: fees.read() };
                save(refund ? { kind: 'adjust', sale: row.id, ...values } :
                    { kind: 'sale', source: row.key, target: row.target, expectedTotal: row.total, ...values },
                    refund ? 'Refund recorded at the original rate.' : 'Payment confirmed at ' + percent(rate) + '.');
            });
            const warning = el('span');
            function update() {
                const gross = amount.read(), fee = fees.read(), valid = amount.input.validity.valid && fees.input.validity.valid &&
                    fee <= gross && (!refund || fee <= feeLeft);
                net.textContent = valid ? money(gross - fee,currency) : '—';
                const prior = refund ? row.share + adjustments.reduce((sum,r) => sum + r.share, 0) : 0;
                const base = refund ? Math.max(0,left - feeLeft - gross + fee) : gross - fee;
                share.textContent = valid ? money(shareOf(base, rate) - prior,currency) : '—';
                warning.textContent = valid ? '' : 'Check the amount and fees. The maximum payment is ' + money(left, currency) + '.';
                confirm.disabled = !valid || !data.online;
                return !confirm.disabled;
            }
            for (const field of [amount,fees]) field.input.addEventListener('input', () => { editing = true; update(); });
            const summary = note(line(el('span',refund ? 'Net refund' : 'Net sales'),net),
                line(el('span',refund ? 'Original rate' : 'Current rate'),el('strong',percent(rate))),line(el('strong','Contribution change'),share));
            summary.setAttribute('aria-live','polite');
            target.replaceChildren(section('tc-columns',
                box(illustration(row.category === 'seeds' ? 'packet' : 'crate'), el('h4',row.label),
                    muted(kinds[row.category]), el('strong',money(left,currency) + ' remaining')),
                box(el('h3', refund ? 'Record a refund' : 'Confirm payment received'),
                    muted(refund ? 'This adjustment appears in the current month. Earlier statements stay unchanged.' :
                        'Record an installment or the remaining amount. Your rate is locked when you confirm.'),
                    section('tc-fields', amount.label, fees.label),summary,warning,
                    group(confirm,button('Cancel', () => navigate(refund ? months : sales))))));
            update();
        }
        function renderStatement(s, target) {
            const cash = n => money(n, s.currency);
            const table = el('table'), head = table.createTHead().insertRow(), body = table.createTBody();
            table.className = 'exchange-workspace-table';
            for (const name of ['Category','Received','Fees','Net sales','Contribution']) head.append(el('th',name));
            const details = [];
            function lineAmounts(row, amounts) {
                for (const key of ['gross','fees','net','share']) row.insertCell().textContent = cash(amounts[key]);
            }
            const allEntries = data.statements.flatMap(row => row.rows);
            const byRate = new Map();
            for (const entry of s.rows) byRate.set(entry.rate,(byRate.get(entry.rate) || 0) + entry.net);
            for (const [key, name] of Object.entries(kinds)) {
                const rows = s.rows.filter(r => r.category === key);
                if (!rows.length) continue;
                const header = body.insertRow(), toggle = button('', () => expand(toggle.getAttribute('aria-expanded') !== 'true'),'open');
                const caption = el('span');
                toggle.append(illustration(key === 'seeds' ? 'packet' : 'crate'), caption);
                toggle.classList.add('tc-toggle');
                header.insertCell().append(toggle);
                const sum = { gross: 0, fees: 0, net: 0, share: 0 };
                const children = rows.map(row => {
                    for (const field in sum) sum[field] += row[field];
                    const tr = body.insertRow(), first = tr.insertCell();
                    tr.className = 'tc-entry';
                    first.append(el('strong',row.label),muted(date(row.at) + ' · ' + percent(row.rate) + (row.kind === 'adjust' ? ' · Refund' : '')));
                    if (row.kind === 'sale' && data.online && row.gross + allEntries.reduce((n,r) => n + (r.sale === row.id ? r.gross : 0),0) > 0) {
                        first.append(button('Record refund', () => editPayment(panel(),row,true),'open'));
                    }
                    lineAmounts(tr,row);
                    return tr;
                });
                function expand(open) {
                    toggle.setAttribute('aria-expanded',String(open));
                    caption.textContent = (open ? '▾ ' : '▸ ') + name;
                    children.forEach(row => { row.hidden = !open; });
                }
                expand(false); details.push(expand);
                lineAmounts(header,sum);
            }
            const total = table.createTFoot().insertRow();
            total.insertCell().textContent = 'Total'; lineAmounts(total,s);
            let expanded = false;
            const toggleAll = button('Show all details', () => {
                expanded = !expanded; details.forEach(fn => fn(expanded)); toggleAll.textContent = expanded ? 'Hide details' : 'Show all details';
            }, 'open');
            const summary = note();
            const actions = group();
            const text = s.status === 'current' ? 'Contribution so far' : s.status === 'paid' ? 'You contributed' : 'Your contribution';
            summary.append(line(section('tc-stack',el('strong',text),section('tc-big',cash(s.amount))), actions));
            if (s.credit) summary.append(muted('Credit carried forward · ' + cash(s.credit)));
            if (s.status === 'unpaid') {
                const rule = data.currencies[s.currency];
                const unpaid = data.statements.filter(other => other.status === 'unpaid' && other.currency === s.currency);
                if (!s.deferred) {
                    const later = button('Pay later', () => save({kind:'defer',statement:s.id},'Saved for later. You can pay whenever you’re ready.'));
                    later.disabled = !data.online; actions.append(later);
                }
                function payment(batch) {
                    const combine = batch.length > 1;
                    const amount = batch.reduce((sum,row) => sum + row.amount,0);
                    const pay = primary(combine ? 'Pay combined · ' + cash(amount) : 'Pay contribution', () => {
                        target.replaceChildren(box(el('h3','Review contribution'),el('strong',cash(amount) + ' · One-time test payment'),
                            el('p',batch.map(row => month(row.month) + ' · ' + cash(row.amount)).join(' / ')),
                            muted('Stripe test checkout receives your total and currency with a payment reference. Your sales and rate stay private. Use test card details only.'),
                            group(primary('Open Stripe test checkout', () => save({kind:'checkout',statement:s.id,amount,combine},'Checkout updated.')),
                                button('Back',render))));
                    });
                    pay.disabled = !data.online || !rule || amount < (rule.minimum ?? 1) || amount > rule.maximum || amount % rule.increment !== 0;
                    actions.append(pay);
                    if (rule && amount > rule.maximum) summary.append(muted('The test checkout limit is ' + cash(rule.maximum) + '.'));
                    if (rule && amount % rule.increment) summary.append(muted((combine ? 'The combined total' : 'This amount') +
                        ' cannot be paid exactly. Test checkout requires increments of ' + cash(rule.increment) + '.'));
                }
                payment([s]);
                if (rule && unpaid.length > 1) payment(unpaid);
                summary.append(muted('Contributions are voluntary. There is no penalty for paying later.'));
                if (!rule) summary.append(muted(data.checkoutMessage || 'This Stripe test account does not support ' + s.currency + '. You can still review and export this statement.'));
                else if (rule.minimum === null) summary.append(muted('Stripe checks the minimum at checkout. You can combine unpaid ' + s.currency + ' statements.'));
                else if (s.amount < rule.minimum) summary.append(muted('The minimum is ' + cash(rule.minimum) + '. Unpaid ' + s.currency + ' statements can be paid together.'));
            } else if (s.status === 'pending') {
                for (const [kind,label] of [['check','Check payment'],['resume','Resume checkout']]) {
                    const b = button(label, () => save({kind,attempt:s.checkout},'Checkout status updated.'),'open');
                    b.disabled = !data.online; actions.append(b);
                }
                summary.append(muted('Check after returning from Stripe. Only a verified payment creates a receipt.'));
            } else if (s.status === 'paid') {
                const receipt = data.payments.find(p => p.id === s.checkout);
                actions.append(button('View receipt', () => target.replaceChildren(box(el('h3','Test payment receipt'),
                    el('strong',cash(receipt.amount)), el('p',date(receipt.settledAt)),el('p',receipt.statements.join(', ')),
                    muted('Reference · ' + receipt.id),button('Back to statement',render,'open'))),'open'));
            } else if (s.status === 'current') actions.append(button('Confirm sales', () => navigate(sales),'open'));
            const download = button('Download statement', () => {
                const rows = [['Statement','Currency','Date','Category','Label','Type','Received','Fees','Net sales','Rate','Contribution'],
                    ...s.rows.map(r => [s.month,s.currency,date(r.at),kinds[r.category],r.label,r.kind,cash(r.gross),cash(r.fees),cash(r.net),percent(r.rate),cash(r.share)]),
                    [s.month,s.currency,'','','Total',statuses[s.status],cash(s.gross),cash(s.fees),cash(s.net),'',cash(s.amount)]];
                const csv = rows.map(fields => fields.map(field => {
                    const text = String(field).replace(/"/g,'""');
                    return '"' + (/^\s*[=+\-@]/.test(text) ? "'" : '') + text + '"';
                }).join(',')).join('\r\n');
                const link = el('a');
                link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
                link.download = 'TrellisOS-' + s.id + '.csv'; link.click();
                root.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
            }, 'open');
            target.append(line(section('tc-stack',el('h3',month(s.month)),muted(s.rows.length + (s.rows.length === 1 ? ' entry · ' : ' entries · ') + s.currency)),el('strong',statuses[s.status])),
                section('exchange-table-scroll',table),
                line(muted([...byRate].map(([rate,net]) => percent(rate) + ' of ' + cash(net)).join(' + ')),toggleAll),
                summary, line(muted('Your support funds TrellisOS development, hosting and maintenance.'),download));
        }
        function renderHistory(target) {
            const payments = box(el('h3','Contribution history'));
            const year = new Intl.DateTimeFormat('en', {year:'numeric', timeZone:data.zone || undefined}).format(new Date());
            const paid = data.payments.filter(p => p.status === 'paid');
            for (const currency of new Set(paid.map(p => p.currency))) {
                const items = paid.filter(p => p.currency === currency);
                const sum = list => money(list.reduce((n,p) => n + p.amount,0),currency);
                const current = items.filter(p => new Intl.DateTimeFormat('en', {year:'numeric', timeZone:data.zone}).format(p.settledAt) === year);
                payments.append(line(el('strong',currency),el('span','This year · ' + sum(current)),el('span','All time · ' + sum(items))));
            }
            for (const s of data.statements) payments.append(line(el('strong',month(s.month)),el('span',statuses[s.status]),el('strong',money(s.amount,s.currency)),
                button('View statement', () => { active = s.id; navigate(months); },'open')));
            if (!data.statements.length) payments.append(muted('No statements yet.'));
            const changes = box(el('h3','Rate history'));
            for (const rate of [...data.rates].reverse()) changes.append(line(el('span',date(rate.at)),el('strong',percent(rate.rate))));
            const writer = data.devices.find(d => d.id === data.writer);
            const devices = box(el('h4','Contribution desktop'),el('strong',writer?.name || 'Unavailable'),muted(data.local ? 'This desktop processes changes for your linked desktops.' : 'Changes require a connection to this desktop.'));
            if (data.local) for (const device of data.devices.filter(d => d.id !== data.writer)) {
                const change = button('Transfer to ' + device.name, () => {
                    if (root.confirm('Move control to ' + device.name + '? It must be online for all future changes.')) save({ kind:'transfer',target:device.id }, 'Desktop transferred.', history);
                },'open');
                change.disabled = !device.online;
                devices.append(change);
            }
            target.append(section('tc-columns',devices,section('tc-stack',payments,changes)));
        }
        return { show(target) {
            if (editing && !target || busy) return;
            navigate(target ? sales : tab, target);
        } };
    }
    root.TrellisContributions = Object.freeze({ mount });
})(window);
