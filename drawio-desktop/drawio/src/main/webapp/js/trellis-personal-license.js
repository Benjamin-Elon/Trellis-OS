/** The declaration records the user's statement. It cannot grant permission. */
(function(root) {
    const termsVersion = '3';
    const contact = 'mailto:Benjaminyelon@gmail.com?subject=TrellisOS%20licensing';
    const summary = 'Ordinary commercial work is allowed. Publicly traded companies, entities they control and anyone acting for them need prior written permission even for evaluation. Independent personal use is exempt. Check the license before reuse, distribution or hosting.';

    // Old signatures remain part of the identity's history, never current authorization.
    function superseded(value) {
        return value?.version === '2' || (value?.version === '3' && value.termsVersion === '2');
    }

    function licenseRecord(value) {
        if (value?.version !== '3' || value.termsVersion !== termsVersion ||
            !['ordinary', 'public-authorized'].includes(value.declaration)) {
            throw Error('Complete the current license and oath and declare whether public company permission is required.');
        }
        const result = { version: '3', termsVersion, declaration: value.declaration };
        for (const key of ['name', 'email', 'signature', 'oathCompletedAt']) {
            const text = typeof value[key] === 'string' ? value[key].trim() : '';
            if (!text || text.length > 1000) throw Error('The license record is incomplete. Review the license fields.');
            result[key] = text;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email) || !Number.isFinite(Date.parse(result.oathCompletedAt))) {
            throw Error('The license record is incomplete. Review the license fields.');
        }
        return result;
    }

    const affirmation = 'I have read or listened to the oath, understand the TrellisOS License, and confirm that my declaration is accurate.';
    const choices = [
        ['ordinary', 'I am using TrellisOS independently of publicly traded companies.'],
        ['public-authorized', 'I represent a publicly traded company or an organization it controls, and I have written permission.'],
        ['public-pending', 'I represent such an organization and need to request permission.']
    ];

    function element(doc, tag, text) {
        const node = doc.createElement(tag);
        if (text) node.textContent = text;
        return node;
    }

    function disclosure(doc, title) {
        const details = element(doc, 'details');
        details.append(element(doc, 'summary', title));
        return details;
    }

    function contactLink(doc) {
        const link = element(doc, 'a', 'Contact us about licensing');
        link.href = contact;
        return link;
    }

    /** Render the limited Markdown used by the release documents without injecting HTML. */
    function paragraph(doc, text) {
        const p = element(doc, 'p');
        for (const part of text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g)) {
            const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
            if (link) {
                if (/^(https:\/\/|mailto:)/.test(link[2])) {
                    const a = element(doc, 'a', link[1]);
                    a.href = link[2];
                    p.append(a);
                } else p.append(link[1]);
            } else if (part.startsWith('**')) p.append(element(doc, 'strong', part.slice(2, -2)));
            else if (part.startsWith('`')) p.append(element(doc, 'code', part.slice(1, -1)));
            else p.append(part);
        }
        return p;
    }

    function documents(doc, text) {
        const group = element(doc, 'div');
        group.className = 'trellis-terms';
        for (const source of text.trim().split(/^# /m).filter(Boolean)) {
            const [title, ...lines] = source.split(/\r?\n/);
            const details = disclosure(doc, title);
            for (const line of lines) {
                if (!line.trim() || line.startsWith('| ---')) continue;
                if (line.startsWith('## ')) details.append(element(doc, 'h4', line.slice(3)));
                else if (line.startsWith('|')) {
                    const [label, body] = line.slice(1, -1).split('|').map(cell => cell.trim());
                    details.append(paragraph(doc, '**' + label + '** — ' + body));
                } else details.append(paragraph(doc, line.replace(/^- /, '• ')));
            }
            group.append(details);
        }
        group.append(contactLink(doc));
        return group;
    }

    /** One summary for desktop, Android and subsequent reviews. */
    function overview(doc, text) {
        const panel = element(doc, 'section');
        panel.className = 'trellis-license-overview';
        panel.append(element(doc, 'h3', 'Our philosophy'),
            element(doc, 'p', 'Mystery Lawns Cooperative helps people grow more of what they need. Our work is guided by three essential human needs — safe environments, loving communities, and the capacity to create. TrellisOS is designed to make these things easier to achieve.'),
            element(doc, 'h3', 'What you’re welcome to do'),
            element(doc, 'p', 'Use TrellisOS personally, professionally or commercially. Customize it privately, sell what you create, share unchanged official installers for free and propose improvements. The public company exception below applies to all of these activities.'),
            element(doc, 'h3', 'When you need permission'),
            element(doc, 'p', 'Publicly traded companies, organizations they control and anyone acting for them need prior written permission for every covered use, even evaluation.'),
            element(doc, 'p', 'Ask first to reuse covered code or protected visuals in another application, distribute modified software, resell installers, or offer hosting that is modified, paid or collects any transaction percentage.'),
            element(doc, 'h3', 'How TrellisOS sustains itself'),
            element(doc, 'p', 'Optional hosting and separately disclosed payment services may carry fees. Direct sales incur no transaction fee. Sellers can choose a voluntary contribution rate, including 0%. The current checkout pilot uses test payments only.'),
            documents(doc, text));
        return panel;
    }

    /** Never preselect an answer or turn a permission request into a grant. */
    function declarationForm(doc) {
        const wrap = element(doc, 'fieldset');
        wrap.className = 'trellis-declaration';
        wrap.append(element(doc, 'legend', 'Which statement describes your use?'));
        const examples = disclosure(doc, 'Examples of independent and company use');
        examples.append(element(doc, 'p', 'An employee planning a home garden independently, or a farm simply supplying a listed supermarket, can choose independent use. A contractor deploying TrellisOS for a listed company or a subsidiary it controls needs written permission. A minority investment alone does not establish control.'));
        wrap.append(examples);
        const message = element(doc, 'div');
        message.setAttribute('role', 'status');
        const inputs = choices.map(([value, description]) => {
            const label = element(doc, 'label'), input = element(doc, 'input');
            input.type = 'radio';
            input.name = 'trellis-declaration';
            input.value = value;
            input.required = true;
            label.append(input, element(doc, 'span', description));
            wrap.append(label);
            return input;
        });
        const selected = () => inputs.find(input => input.checked)?.value;
        function error() {
            if (selected() === 'public-pending') return 'Obtain written permission before proceeding. Submitting a request does not grant permission.';
            return selected() ? '' : 'Choose your situation before accepting the license.';
        }
        wrap.addEventListener('change', () => {
            message.replaceChildren();
            if (selected() === 'public-pending') {
                const request = contactLink(doc);
                request.textContent = 'Request written permission';
                message.append(element(doc, 'p', error() + ' Include your organization, who controls it, your proposed use and its community impact.'), request);
            }
        });
        wrap.append(message);
        return { wrap, selected, error };
    }

    function showReview(doc, text, record, change) {
        const dialog = element(doc, 'dialog');
        dialog.className = 'trellis-terms-review';
        dialog.setAttribute('aria-label', 'License & Permissions');
        const close = element(doc, 'button', 'Close'), update = element(doc, 'button', 'Update declaration');
        close.type = update.type = 'button';
        close.addEventListener('click', () => dialog.close());
        update.addEventListener('click', () => { dialog.close(); change(); });
        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        dialog.append(close, element(doc, 'h2', 'License & Permissions'),
            element(doc, 'p', 'Accepted by ' + record.name + ' on ' + new Date(record.oathCompletedAt).toLocaleDateString() + '.'),
            element(doc, 'p', choices.find(([value]) => value === record.declaration)[1]),
            update, overview(doc, text));
        doc.body.append(dialog);
        dialog.showModal();
    }

    root.TrellisPersonalLicense = Object.freeze({ termsVersion, contact, summary, superseded, licenseRecord, declarationForm, affirmation, overview, showReview });
})(typeof window === 'undefined' ? globalThis : window);
