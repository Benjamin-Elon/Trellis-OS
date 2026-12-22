/** Exchange domain transitions. Transport supplies verified identity, permissions and durable receipts. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    // Keep the same minor unit on each desktop, independent of locale/ICU display defaults.
    const whole = new Set('BIF CLP DJF GNF ISK JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF'.split(' '));
    const thousandths = new Set('BHD IQD JOD KWD LYD OMR TND'.split(' '));
    const currencyDigits = code => whole.has(code) ? 0 : thousandths.has(code) ? 3 : 2;
    function formatMoney(amount, currency) {
        const digits = currencyDigits(currency);
        const text = new Intl.NumberFormat(undefined, { style: 'currency', currency,
            minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
        return text.includes(currency) ? text : text + ' ' + currency;
    }
    const clone = value => JSON.parse(JSON.stringify(value)); // NEW
    const S = () => root.TrellisSeedsCore; // NEW
    const A = () => root.TrellisAllocationCore; // NEW
    const sameGarden = (a, b) => JSON.stringify([a?.diagramId, a?.pageId || '', a?.gardenId]) === JSON.stringify([b?.diagramId, b?.pageId || '', b?.gardenId]); // NEW
    const assert = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
    const safeId = value => { assert(typeof value === 'string' && /^[A-Za-z0-9:_-]{1,160}$/.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value), 'Invalid Exchange record identity.'); return value; }; // NEW
    const positive = value => Number.isFinite(Number(value)) && Number(value) > 0; // NEW
    const garden = value => { assert(value && ['diagramId', 'gardenId'].every(key => typeof value[key] === 'string' && value[key]), 'Choose a source or receiving garden.'); return clone(value); }; // NEW
    function empty() { return { version: 1, offers: {}, wants: {}, trades: {}, programs: {}, enrollments: {}, threads: {}, events: [], operations: {} }; } // NEW
    function actorCan(context, ref, capability) { assert(context.can?.(ref, capability), 'You do not have ' + capability + ' access to this garden.'); } // NEW
    function member(context) { assert(context.member, 'Current community membership is required for new listings and requests.'); } // NEW
    function money(value) { // NEW
        assert(value && /^[A-Z]{3}$/.test(value.currency) && Number.isFinite(value.amount) && value.amount >= 0, 'An explicit currency and nonnegative amount are required.'); // NEW
        return { amount: value.amount, currency: value.currency }; // NEW
    } // NEW
    // Free is a display category. Only a positive price quotes a whole lot in a currency.
    function seedTermsKind(terms) {
        if (terms?.kind === 'barter' && terms.price === undefined) return 'barter';
        if (terms?.kind !== 'sale') return null;
        const price = terms.price;
        if (price?.amount === 0 && price.currency === undefined) return 'free';
        if (!Number.isFinite(price?.amount) || price.amount <= 0 || typeof price.currency !== 'string' || !/^[A-Z]{3}$/.test(price.currency)) return null;
        const scale = 10 ** currencyDigits(price.currency);
        const units = Math.round(price.amount * scale);
        return Number.isSafeInteger(units) && units / scale === price.amount ? 'sale' : null;
    }
    function seedTermsLabel(terms) {
        switch (seedTermsKind(terms)) {
        case 'free': return 'Free';
        case 'sale': return terms.price.amount + ' ' + terms.price.currency;
        case 'barter': return 'Swap';
        default: return 'Unavailable';
        }
    }
    function seedPrice(value) {
        return value?.amount === 0 ? { amount: 0 } : money(value);
    }
    // Each selected listing contributes its quoted price once, regardless of selection order.
    function seedOrderPrice(offers) {
        let currency, units = 0;
        const kind = offers[0]?.listing.terms?.kind;
        for (const { listing, seeds } of offers) {
            const category = seedTermsKind(listing.terms);
            assert(category && listing.terms.kind === kind, 'Choose sales or swaps in a single request.');
            assert(Number.isSafeInteger(seeds) && seeds > 0 && seeds <= listing.seeds, 'Request a whole seed count within the advertised quantity.');
            if (category !== 'sale') continue;
            const price = listing.terms.price;
            assert(seeds === listing.seeds, 'Request the full quoted quantity for each paid lot.');
            assert(!currency || price.currency === currency, 'Choose paid lots in one currency.');
            currency = price.currency;
            // Sum minor units so the reviewed subtotal is exact for decimal prices.
            units += Math.round(price.amount * 10 ** currencyDigits(currency));
            assert(Number.isSafeInteger(units), 'The seed order total exceeds the supported range.');
        }
        if (kind === 'sale') return currency ? { amount: units / 10 ** currencyDigits(currency), currency } : { amount: 0 };
    }
    function tradeAccess(trade, context) { // NEW
        return trade.lines.some(line => context.can?.(line.from, 'manage_seed_exchange') || context.can?.(line.to, 'manage_seed_exchange')); // CHANGE: original participation never overrides a revoked garden grant.
    } // NEW
    /** Approvals belong to a side; the current garden representative supplies the signed action. */ // NEW
    function representedParty(trade, data, context) { // NEW
        const party = data.party || context.identityId; // NEW
        const represented = trade.partyGardens ? context.canRepresent?.(trade, party) === true : party === context.identityId || context.canRepresent?.(trade, party) === true; // NEW
        assert(tradeAccess(trade, context) && trade.parties.includes(party) && represented, 'Only a current participant representative may approve.'); // CHANGE
        return party; // NEW
    } // NEW
    function csaManager(program, context) { return !!program && program.operator === context.identityId && context.can?.(program.garden, 'manage_csa') === true; } /* CHANGE: past operator identity never overrides current ownership. */ // NEW // NEW
    function event(state, operation, recipients, message) { // NEW
        state.events.push({ id: operation.id, recipients: [...new Set(recipients)], message, ...(operation.actor ? { actor: operation.actor } : {}), recordId: operation.target || operation.data?.id, at: operation.at }); // NEW
    } // NEW
    function validateProgram(program) { // NEW
        safeId(program.id); garden(program.garden); A().dayAt(0, program.timeZone); // CHANGE: publication confirms the pickup calendar.
         assert(program.operator && positive(program.capacity), 'Choose an operator and positive share capacity.'); // NEW
        assert(Number.isSafeInteger(program.year) && program.year >= 1900 && program.year <= 9999, 'Choose a numeric source-plan year.'); // NEW
        assert(typeof program.start === 'string' && typeof program.end === 'string', 'Choose season dates.'); // NEW
        assert(Number(program.start.slice(0, 4)) === Number(program.year), 'The season must be in the source plan year.'); // NEW
        A().pickupDates(program.start, program.end, program.weekday); // NEW
        assert(Array.isArray(program.sizes) && program.sizes.length > 0 && new Set(program.sizes.map(size => size.id)).size === program.sizes.length, 'Define distinct share sizes.'); // NEW
        program.sizes.forEach(size => { assert(size.id && positive(size.multiplier), 'Invalid share multiplier.'); money({ amount: size.price, currency: program.currency }); }); // NEW
        assert(Array.isArray(program.components) && program.components.length > 0, 'Add base-basket components to the plan.'); // NEW
        const cropUnits = new Map(); // NEW
        program.components.forEach(component => { assert(component.cropKey && positive(component.qty) && ['kg', 'plant'].includes(component.unit), 'Convert basket components to kg or plant base units.'); assert(!cropUnits.has(component.cropKey) || cropUnits.get(component.cropKey) === component.unit, 'A crop needs one consistent base unit.'); cropUnits.set(component.cropKey, component.unit); }); // NEW
        assert(typeof program.pickup?.location === 'string' && program.pickup.location.trim() && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(program.pickup.start || '') && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(program.pickup.end || '') && program.pickup.start < program.pickup.end, 'Provide the weekly pickup location and time window.'); // NEW // NEW
        return program; // NEW
    } // NEW
    const programFields = ['name', 'capacity', 'start', 'end', 'weekday', 'sizes', 'components', 'pickup', 'publicPickup', 'area', 'exceptions']; // NEW
    /** Projections originate in the coordinator, never in renderer-supplied allocation arrays. */ // NEW
    function reviseDistributions(program, state, operation, context) { // NEW
        const projection = context.projectCsa?.(clone(program)); // NEW
        assert(projection && typeof projection.sourceRevision === 'string' && projection.supplyByDate && typeof projection.supplyByDate === 'object', 'Expected-yield projection is unavailable.'); // NEW
        for (const [day, crops] of Object.entries(projection.supplyByDate)) { // NEW
            assert(/^\d{4}-\d{2}-\d{2}$/.test(day) && Number(day.slice(0, 4)) === program.year && crops && typeof crops === 'object' && !Array.isArray(crops), 'Invalid expected-yield date.'); // NEW
            for (const quantity of Object.values(crops)) assert(typeof quantity === 'number' && Number.isFinite(quantity) && quantity >= 0, 'Invalid expected-yield quantity.'); // NEW
        } // NEW
        const members = Object.values(state.enrollments).filter(row => row.programId === program.id), today = A().dayAt(operation.at, program.timeZone); // NEW
        const fixed = { ...Object.fromEntries(Object.entries(program.distributions || {}).filter(([day]) => day < today)), ...program.completed }; // NEW
        const distributions = Object.fromEntries(A().schedule(program, projection.supplyByDate, members, fixed).filter(row => row.date >= today || fixed[row.date]).map(row => [row.date, row])); // NEW
        const changed = JSON.stringify(program.distributions || {}) !== JSON.stringify(distributions); // NEW
        program.distributions = distributions; program.sourceRevision = projection.sourceRevision; return { changed, members }; // NEW
    } // NEW
    /** Preserve the entire term snapshot and pickup quote before each accepted prospective revision. */ // NEW
    function updateTerms(program, state, data, operation, context) { // NEW
        const today = A().dayAt(operation.at, program.timeZone); // NEW
        assert(typeof data.effectiveDate === 'string' && data.effectiveDate > today && Number(data.effectiveDate.slice(0, 4)) === program.year, 'Choose a future effective date in the source plan year.'); // NEW
        A().pickupDates(data.effectiveDate, data.effectiveDate, 0); // NEW: validate date-only input without local timezone conversion.
        assert(data.terms && typeof data.terms === 'object' && Object.keys(data.terms).every(key => programFields.includes(key)) && Object.keys(data).every(key => ['effectiveDate', 'terms', 'notify'].includes(key)), 'Unsupported CSA term change.'); // NEW
        const before = A().programAt(program, data.effectiveDate), candidate = validateProgram({ ...before, ...data.terms }); // NEW
        const changed = Object.keys(data.terms).some(key => JSON.stringify(before[key]) !== JSON.stringify(candidate[key])); // NEW
        if (!changed) return; // NEW
        assert(!(program.termChanges || []).some(row => row.effectiveDate >= data.effectiveDate), 'Apply revisions in increasing effective-date order.'); // NEW
        assert(!Object.keys(program.completed).some(day => day >= data.effectiveDate), 'Completed pickups cannot be revised.'); // NEW
        const members = Object.values(state.enrollments).filter(row => row.programId === program.id && row.status === 'accepted'); // NEW
        const previousQuotes = Object.fromEntries(members.map(row => [row.id, A().quote(program, row)])); // NEW
        program.termChanges ||= []; program.termChanges.push({ effectiveDate: data.effectiveDate, actor: context.identityId, at: operation.at, terms: clone(data.terms), previousTerms: Object.fromEntries(programFields.map(key => [key, before[key]])), previousQuotes }); // NEW
        assert(A().capacity(program, members).valid, 'CSA capacity cannot be lower than confirmed commitments.'); // NEW
        for (const member of members) { member.quoteHistory ||= []; member.quoteHistory.push({ at: operation.at, effectiveDate: data.effectiveDate, quote: clone(member.quote) }); member.quote = A().quote(program, member); } // NEW
        reviseDistributions(program, state, operation, context); // NEW
        if (data.notify !== false) event(state, operation, members.map(row => row.member), 'Future CSA terms updated'); // NEW
    } // NEW
    /** Operators approve member requests or apply their own future changes without a member countersignature. */ // NEW
    function commitEnrollmentChange(enrollment, program, amendment, state, operation, context) { // NEW
        const change = clone(amendment); delete change.approvals; delete change.notify; // NEW
        assert(!(enrollment.changes || []).some(row => row.effectiveDate >= change.effectiveDate), 'Apply enrollment changes in increasing effective-date order.'); // NEW
        const amended = { ...enrollment, changes: [...(enrollment.changes || []), change] }; // NEW
        assert(A().capacity(program, Object.values(state.enrollments).filter(row => row.programId === program.id), amended, enrollment.id).valid, 'CSA capacity exceeded.'); // NEW
        assert(context.capacityVerified?.(program, amended), 'Waiting for amended capacity confirmation.'); // NEW
        enrollment.quoteHistory ||= []; enrollment.quoteHistory.push({ at: operation.at, effectiveDate: change.effectiveDate, quote: clone(enrollment.quote) }); // NEW
        enrollment.changes = amended.changes; enrollment.quote = A().quote(program, enrollment); delete enrollment.amendment; // NEW
        reviseDistributions(program, state, operation, context); // NEW
        if (amendment.notify !== false) event(state, operation, [enrollment.member, program.operator], 'Future CSA enrollment updated'); // NEW
    } // NEW
    /** Inputs are copied; an invalid transition cannot partially mutate accepted domain state. */ // NEW
    /** Preserve the full proposed terms and decision while removing only its pending state. */ // CHANGE
    function endAmendment(trade, operation, decision) { // CHANGE
        if (!trade.amendment) return; trade.amendmentHistory ||= []; trade.amendmentHistory.push({ ...clone(trade.amendment), decision, decidedAt: operation.at, decidedBy: operation.id }); delete trade.amendment; // CHANGE
    } // CHANGE
    function apply(input, operation, context) { // NEW
        assert(input?.version === 1 && operation?.id && context?.identityId, 'Invalid Exchange operation.'); // NEW
        const state = clone(input), data = clone(operation.data || {}), actor = context.identityId; // NEW
        safeId(operation.id); if (operation.target != null) safeId(operation.target); // NEW
        for (const name of ['id', 'programId', 'wantId', 'offerId']) if (data[name] != null) safeId(data[name]); // NEW
        const fingerprint = JSON.stringify(operation); // NEW
        if (state.operations[operation.id]) { assert(state.operations[operation.id] === fingerprint, 'Conflicting operation ID.'); return state; } // NEW
        const target = operation.target; // NEW
        if (context.member === false && ['trade.propose', 'trade.amend', 'csa.publish', 'csa.update', 'csa.request'].includes(operation.kind)) member(context); // CHANGE: departed gardens may settle existing obligations only.
        if (context.member === false && operation.kind === 'trade.accept' && !['paused', 'accepted', 'handing-over'].includes(state.trades[target]?.status)) member(context); // CHANGE
        if (context.member === false && operation.kind === 'csa.decide' && data.accept || context.member === false && operation.kind === 'csa.amend' && data.cancel !== true || context.member === false && operation.kind === 'csa.amend.accept' && state.enrollments[target]?.amendment?.cancel !== true) member(context); // CHANGE
        operation = { ...operation, actor }; // NEW: attribute activity to the authenticated domain actor.
        switch (operation.kind) { // NEW
        case 'offer.publish': { // NEW
            member(context); actorCan(context, garden(data.garden), 'manage_seed_exchange'); // NEW
            assert(data.id && S().key(data) && Number.isSafeInteger(data.seeds) && data.seeds > 0, 'Offer a positive whole seed count.'); // NEW
            assert(seedTermsKind(data.terms), 'Choose a swap or enter a nonnegative seed price with currency for paid lots.');
            if (data.terms.kind === 'sale') data.terms.price = seedPrice(data.terms.price);
            const prior = state.offers[data.id]; // NEW
            if (prior) assert(sameGarden(prior.garden, data.garden), 'An offer cannot change its source garden.'); // NEW
            state.offers[data.id] = { ...data, owner: prior?.owner || actor, visible: true }; break; // NEW
        } // NEW
        case 'offer.withdraw': // NEW
            assert(state.offers[target], 'Offer not found.'); actorCan(context, state.offers[target].garden, 'manage_seed_exchange'); state.offers[target].visible = false; break; // NEW
        case 'want.publish': // NEW
            member(context); actorCan(context, garden(data.garden), 'manage_seed_exchange'); // NEW
            assert(data.id && data.cropRef && Number.isSafeInteger(data.seeds) && data.seeds > 0, 'Choose a crop and requested seed quantity.'); // NEW
            if (state.wants[data.id]) assert(sameGarden(state.wants[data.id].garden, data.garden), 'A request cannot change its receiving garden.'); // NEW // NEW
            state.wants[data.id] = { ...data, owner: state.wants[data.id]?.owner || actor, visible: true }; break; // NEW
        case 'want.withdraw': // NEW
            assert(state.wants[target] && context.can?.(state.wants[target].garden, 'manage_seed_exchange'), 'Only an authorized requester may withdraw this request.'); // NEW
            state.wants[target].visible = false; break; // NEW
        case 'trade.propose': { // NEW
            member(context); // NEW
            assert(data.id && Array.isArray(data.lines) && data.lines.length && Array.isArray(data.parties) && data.parties.includes(actor) && new Set(data.parties).size === 2, 'A trade needs two parties and seed lines.'); // NEW
            data.parties.forEach(safeId); // NEW
            assert(data.substitutions == null || Array.isArray(data.substitutions) && new Set(data.substitutions).size === data.substitutions.length && data.substitutions.every(index => Number.isInteger(index) && index >= 0 && index < data.lines.length), 'Approve substitutions using distinct seed-line selections.'); // NEW
            assert(!state.trades[data.id], 'Trade already exists.'); // NEW
            for (const line of data.lines) { // NEW
                garden(line.from); garden(line.to); S().key(line); // NEW
                assert(!sameGarden(line.from, line.to) && Number.isSafeInteger(line.seeds) && line.seeds > 0, 'Invalid seed handover.'); // NEW
            } // NEW
            assert(data.lines.some(line => context.can?.(line.from, 'manage_seed_exchange') || context.can?.(line.to, 'manage_seed_exchange')), 'Choose an authorized receiving garden.'); // NEW
            if (data.price) data.price = seedPrice(data.price); // NEW
            state.trades[data.id] = { ...data, approvals: [actor], approvalActors: { [actor]: actor }, status: 'delivered', handovers: [], receipts: [] }; // CHANGE
            state.threads[data.id] = []; event(state, operation, data.parties, 'Seed trade proposed'); break; // NEW
        } // NEW
        case 'trade.accept': { // NEW
            const trade = state.trades[target]; assert(trade && tradeAccess(trade, context), 'Trade not found or access denied.'); // NEW
            assert(['delivered', 'awaiting-validation', 'paused'].includes(trade.status) || trade.status === 'accepted' && context.ownerApprovalVerified?.(trade) === true, 'This trade cannot be accepted.'); // CHANGE
            const party = representedParty(trade, data, context); // CHANGE
            if (!trade.approvals.includes(party)) trade.approvals.push(party); // NEW
            trade.approvalActors ||= {}; trade.approvalActors[party] = actor; // NEW
            if (trade.status === 'accepted') { event(state, operation, trade.parties, 'Garden owner reviewed the existing trade commitments'); break; } // CHANGE
            if (trade.status === 'paused') { event(state, operation, trade.parties, 'Trade authority approval renewed; waiting for verified coverage'); break; } // NEW: authority renewal preserves terms and the original acceptance order.
            trade.status = 'awaiting-validation'; event(state, operation, trade.parties, 'Trade awaiting stock validation'); break; // NEW
        } // NEW
        case 'trade.amend': { // CHANGE
            const trade = state.trades[target]; // CHANGE
            assert(trade && tradeAccess(trade, context) && ['delivered', 'awaiting-validation', 'accepted', 'paused'].includes(trade.status) && !trade.handovers.length && !trade.handoverIntent, 'Only an unfulfilled trade without a pending handover can propose new terms.'); // CHANGE
            assert(!trade.fulfillment || !data.lines && !Object.hasOwn(data, 'price'), 'Request new terms to change the price or contents of a reviewed order.');
            assert(!trade.amendment, 'Resolve the existing amendment before proposing another change.'); // CHANGE
            assert(Object.keys(data).every(key => ['lines', 'price', 'substitutions'].includes(key)), 'Only seed lines, price and substitution approvals may change.'); // CHANGE
            const represented = representedParty(trade, {}, context), terms = { lines: data.lines || trade.lines, price: Object.hasOwn(data, 'price') ? data.price : trade.price || null, substitutions: data.substitutions || trade.substitutions || [] }; // CHANGE
            const candidate = apply(empty(), { ...operation, kind: 'trade.propose', target: undefined, data: { id: trade.id, parties: trade.parties, partyGardens: trade.partyGardens, ...terms } }, { ...context, identityId: represented }); // CHANGE: validate the proposal without changing the accepted terms or reservations.
            const validated = candidate.trades[trade.id], gardens = trade.lines.flatMap(line => [line.from, line.to]); // CHANGE
            assert(validated.lines.every(line => gardens.some(garden => sameGarden(garden, line.from)) && gardens.some(garden => sameGarden(garden, line.to))), 'An amendment retains the original source inventories.'); // CHANGE
            assert(!validated.price || !trade.price || validated.price.currency === trade.price.currency, 'An agreement retains its original currency.'); // CHANGE
            const nextTerms = { lines: validated.lines, price: validated.price || null, substitutions: validated.substitutions || [] }; // CHANGE
            if (JSON.stringify(nextTerms) === JSON.stringify({ lines: trade.lines, price: trade.price || null, substitutions: trade.substitutions || [] })) break; // CHANGE
            trade.amendment = { id: operation.id, proposedBy: represented, at: operation.at, terms: nextTerms, approvals: [represented] }; // CHANGE
            event(state, operation, trade.parties, 'Changed seed terms proposed; the original agreement remains active'); break; // CHANGE
        } // CHANGE
        case 'trade.amend.accept': // CHANGE
        case 'trade.amend.decline': // CHANGE
        case 'trade.amend.withdraw': { // CHANGE
            const trade = state.trades[target], amendment = trade?.amendment; // CHANGE
            assert(trade && tradeAccess(trade, context) && amendment && data.proposalId === amendment.id && !trade.handovers.length && !trade.handoverIntent, 'The amendment changed or handover has begun.'); // CHANGE
            const party = representedParty(trade, data, context); // CHANGE
            if (operation.kind === 'trade.amend.accept') { if (!amendment.approvals.includes(party)) amendment.approvals.push(party); event(state, operation, trade.parties, 'Changed seed terms approved; waiting for local stock validation'); } // CHANGE
            else { assert(operation.kind === 'trade.amend.withdraw' ? party === amendment.proposedBy : party !== amendment.proposedBy, 'Choose withdraw for your own proposal or decline the other participant proposal.'); endAmendment(trade, operation, operation.kind.endsWith('withdraw') ? 'withdrawn' : 'declined'); event(state, operation, trade.parties, 'Proposed seed changes ended; original terms remain active'); } // CHANGE
            break; // CHANGE
        } // CHANGE
        case 'trade.amend.commit': { // CHANGE
            const trade = state.trades[target], amendment = trade?.amendment; // CHANGE
            assert(trade && amendment && data.proposalId === amendment.id && !trade.handovers.length && !trade.handoverIntent && trade.parties.every(party => amendment.approvals.includes(party)), 'Both owners must approve the exact proposed terms before handover.'); // CHANGE
            assert(context.amendmentReservationsVerified?.(trade, amendment) === true, 'Waiting for durable local reservations for the amended terms.'); // CHANGE
            trade.termHistory ||= []; trade.termHistory.push({ id: operation.id, at: operation.at, actor, lines: clone(trade.lines), price: clone(trade.price || null), substitutions: clone(trade.substitutions || []), approvals: clone(trade.approvals) }); // CHANGE
            trade.lines = clone(amendment.terms.lines); trade.substitutions = clone(amendment.terms.substitutions); if (amendment.terms.price) trade.price = clone(amendment.terms.price); else delete trade.price; // CHANGE
            trade.approvals = clone(amendment.approvals); trade.approvalActors = Object.fromEntries(trade.approvals.map(party => [party, party])); trade.status = 'accepted'; trade.acceptedOrder ||= Number.isSafeInteger(context.acceptedOrder) ? context.acceptedOrder : Object.keys(state.operations).length + 1; // CHANGE
            delete trade.pauseReason; delete trade.affectedLines; endAmendment(trade, operation, 'accepted'); event(state, operation, trade.parties, 'Changed seed terms accepted'); break; // CHANGE
        } // CHANGE
        case 'trade.commit': { // NEW
            const trade = state.trades[target]; assert(trade && trade.status === 'awaiting-validation', 'No trade awaiting acceptance.'); // NEW
            assert(trade.parties.every(party => trade.approvals.includes(party)), 'Both participants must approve these terms.'); // NEW
            if (trade.wantId) { const want = state.wants[trade.wantId]; assert(want, 'Requested seeds are unavailable.'); const incoming = trade.lines.filter((line, index) => sameGarden(line.to, want.garden) && (trade.wantedLines ? trade.wantedLines.includes(index) : line.cropRef === want.cropRef)).reduce((sum, line) => sum + line.seeds, 0); assert(incoming > 0 && incoming <= matches(state, want).remaining, 'This partial trade exceeds the remaining request.'); assert(trade.lines.every((line, index) => !sameGarden(line.to, want.garden) || trade.wantedLines?.includes(index) || !want.varietyRef || line.varietyRef === want.varietyRef || trade.substitutions?.includes(index)), 'Approve each variety substitution explicitly.'); } // NEW
            assert(context.reservationsVerified?.(trade), 'Waiting for durable reservations from every source garden.'); // NEW
            trade.status = 'accepted'; trade.acceptedOrder = Number.isSafeInteger(context.acceptedOrder) ? context.acceptedOrder : Object.keys(state.operations).length + 1; event(state, operation, trade.parties, 'Seed trade accepted'); break; // NEW
        } // NEW
        case 'trade.coverage': { // NEW
            const trade = state.trades[target]; // NEW
            assert(trade && ['accepted', 'paused', 'handing-over'].includes(trade.status) && context.coverageVerified?.(trade, data) === true, 'Verified current inventory coverage is required.'); // NEW
            const paused = Array.isArray(data.affectedLines) && data.affectedLines.length > 0; // NEW
            assert(!paused || data.affectedLines.every(index => Number.isInteger(index) && trade.lines[index] && !trade.handovers.includes(index)), 'Invalid unfulfilled trade obligation.'); // NEW
            assert(data.reason === undefined || ['authority', 'garden-work'].includes(data.reason), 'Invalid verified coverage reason.'); // NEW
            if (paused) { // NEW
                const reason = data.reason === 'authority' ? 'A seed-trading approval is no longer authorized. A current garden representative must approve again.' : 'Garden work or protected needs take priority over this trade.'; // NEW
                const changed = trade.status !== 'paused' || JSON.stringify(trade.affectedLines) !== JSON.stringify(data.affectedLines) || trade.pauseReason !== reason; // CHANGE
                trade.status = 'paused'; trade.affectedLines = clone(data.affectedLines); trade.pauseReason = reason; // CHANGE
                if (changed) event(state, operation, trade.parties, 'Seed trade paused'); // NEW
            } else { // NEW
                const changed = trade.status === 'paused'; // NEW
                trade.status = trade.handovers.length ? 'handing-over' : 'accepted'; delete trade.affectedLines; delete trade.pauseReason; // NEW
                if (changed) event(state, operation, trade.parties, 'Seed trade resumed'); // NEW
            } // NEW
            break; // NEW
        } // NEW
        case 'trade.cancel': { // NEW
            const trade = state.trades[target]; assert(trade && tradeAccess(trade, context), 'Trade access denied.'); // NEW
            if (trade.status === 'cancelled') break; // NEW
            assert(!trade.handovers.length && !trade.handoverIntent && trade.status !== 'completed', 'Handover has begun or is pending; resolve the existing agreement.'); // CHANGE // NEW
            endAmendment(trade, operation, 'cancelled'); // CHANGE: the accepted cancellation authorizes subsequent independent local releases.
            trade.status = 'cancelled'; event(state, operation, trade.parties, 'Seed trade cancelled'); break; // NEW
        } // NEW
        case 'trade.close.propose': { // NEW
            const trade = state.trades[target]; // NEW
            assert(trade && ['accepted', 'paused', 'handing-over'].includes(trade.status) && trade.handovers.length > 0, 'Only a partly fulfilled trade can close its remaining obligations.'); // NEW
            const party = representedParty(trade, data, context); // NEW
            assert(!trade.closure && !trade.handoverIntent, 'Resolve the pending closure or handover before proposing closure.'); // CHANGE // NEW
            const lines = trade.lines.map((_, index) => index).filter(index => !trade.handovers.includes(index)); // NEW
            assert(lines.length > 0, 'All agreed seed lines have already been handed over.'); // NEW
            trade.closure = { id: operation.id, lines, approvals: [party], proposedBy: party, at: operation.at }; // NEW
            event(state, operation, trade.parties, 'Closure of remaining seed obligations proposed'); break; // NEW
        } // NEW
        case 'trade.close.accept': { // NEW
            const trade = state.trades[target]; // NEW
            assert(trade?.closure && trade.status !== 'closed-partial' && data.proposalId === trade.closure.id, 'This closure proposal changed; refresh before deciding.'); // CHANGE
            const party = representedParty(trade, data, context); // NEW
            if (data.accept === false) { delete trade.closure; event(state, operation, trade.parties, 'Closure proposal declined or withdrawn'); break; } // NEW
            if (!trade.closure.approvals.includes(party)) { trade.closure.approvals.push(party); event(state, operation, trade.parties, 'Closure awaiting reservation release'); } // NEW
            break; // NEW
        } // NEW
        case 'trade.close.commit': { // NEW
            const trade = state.trades[target]; // NEW
            assert(trade?.closure && trade.parties.every(party => trade.closure.approvals.includes(party)), 'Both sides must approve closure.'); // NEW
            if (trade.status === 'closed-partial') break; // NEW: maintenance retries preserve the original closure time and activity.
            assert(context.releaseVerified?.(trade, trade.closure.lines), 'Waiting for release of untransferred seed lines.'); // NEW
            trade.closedLines = clone(trade.closure.lines); trade.closedAt = operation.at; trade.status = 'closed-partial'; // NEW
            delete trade.pauseReason; delete trade.affectedLines; // NEW
            event(state, operation, trade.parties, 'Partly fulfilled seed trade closed by mutual agreement'); break; // NEW
        } // NEW
        case 'trade.handover.intent': { // CHANGE
            const trade = state.trades[target], index = Number(data.line); // CHANGE
            assert(trade && tradeAccess(trade, context) && ['accepted', 'handing-over'].includes(trade.status) && trade.lines[index] && !trade.handovers.includes(index) && !trade.closure && !trade.handoverIntent, 'Resolve the current agreement action before beginning a handover.'); // CHANGE
            actorCan(context, trade.lines[index].from, 'manage_seed_exchange'); assert(context.termsVerified?.(trade, data.termsDigest) === true, 'Review the exact current terms before handover.'); // CHANGE
            endAmendment(trade, operation, 'superseded-by-handover'); trade.handoverIntent = { id: operation.id, line: index, termsDigest: data.termsDigest, actor, at: operation.at }; // CHANGE
            event(state, operation, trade.parties, 'Handover submitted; waiting for its exact source outcome'); break; // CHANGE
        } // CHANGE
        case 'trade.handover.abort': { // CHANGE
            const trade = state.trades[target]; assert(trade?.handoverIntent && trade.handoverIntent.id === data.intentId && context.handoverRejectionVerified?.(trade, trade.handoverIntent) === true, 'Resolve the exact source outcome before clearing a handover.'); // CHANGE
            delete trade.handoverIntent; event(state, operation, trade.parties, 'Source rejected handover; no physical transfer was accepted'); break; // CHANGE
        } // CHANGE
        case 'trade.handover': // NEW
        case 'trade.receive': { // NEW
            const trade = state.trades[target], receive = operation.kind === 'trade.receive', index = Number(data.line); // NEW
            assert(trade && (receive ? ['accepted', 'paused', 'handing-over', 'completed', 'closed-partial'] : ['accepted', 'handing-over', 'completed']).includes(trade.status) && trade.lines[index], 'No accepted seed line.'); // CHANGE
            assert(receive || !trade.closure, 'Resolve the proposed closure before another handover.'); // NEW
            if (!receive && (context.requiresHandoverIntent || trade.handoverIntent)) assert(trade.handoverIntent?.line === index && trade.handoverIntent.id === data.intentId, 'Use the accepted handover intent before applying its source outcome.'); // CHANGE
            actorCan(context, trade.lines[index][receive ? 'to' : 'from'], 'manage_seed_exchange'); // NEW
            assert(context.inventoryReceiptVerified?.(trade, index, receive), 'Waiting for the garden inventory receipt.'); // NEW
            const list = receive ? trade.receipts : trade.handovers; // NEW
            if (receive) assert(trade.handovers.includes(index), 'The source has not recorded handover.'); // NEW
            if (list.includes(index)) break; // NEW: repeated observations do not create another activity event.
            list.push(index); if (!receive) { delete trade.handoverIntent; endAmendment(trade, operation, 'superseded-by-handover'); } // CHANGE
            trade.status = trade.status === 'closed-partial' ? 'closed-partial' : trade.receipts.length === trade.lines.length ? 'completed' : trade.status === 'paused' ? 'paused' : 'handing-over'; // CHANGE: receipts remain recordable after mutual closure without reopening waived obligations.
            event(state, operation, trade.parties, receive ? 'Seeds received' : 'Seeds handed over'); break; // NEW
        } // NEW
        case 'csa.publish': { // NEW
            member(context); actorCan(context, garden(data.garden), 'publish_csa'); validateProgram(data); // NEW
            assert(Object.keys(data).every(key => ['id', 'garden', 'year', 'operator', 'currency', 'timeZone', ...programFields].includes(key)), 'Unsupported program publication field.'); // NEW
            const existing = Object.values(state.programs).find(program => sameGarden(program.garden, data.garden) && program.year === data.year); // NEW
            assert(!existing || existing.id === data.id, 'This plan already has a CSA program.'); // NEW
            assert(!state.programs[data.id] || existing?.id === data.id, 'Program identity is already in use.'); // NEW
            assert(data.operator === actor && context.operatorAuthorized?.(data) === true, 'The designated operator needs current garden access.'); // NEW
            assert(A().capacity(data, Object.values(state.enrollments).filter(row => row.programId === data.id)).valid, 'CSA capacity cannot be lower than confirmed commitments.'); // NEW
            if (existing) { assert(existing.status !== 'ended', 'An ended program cannot be reopened.'); assert(existing.operator === data.operator, 'Changing the operator requires ending the program.'); for (const name of ['currency', 'timeZone', ...programFields.filter(key => key !== 'capacity')]) assert(JSON.stringify(existing[name]) === JSON.stringify(data[name]), 'Use a prospective terms revision to change this program.'); if (existing.capacity !== data.capacity) assert(!(existing.termChanges || []).length, 'Use a prospective terms revision to change this program.'); } // CHANGE
            if (existing && existing.capacity === data.capacity && existing.visible) break; // NEW
            state.programs[data.id] = { ...existing, ...data, status: 'active', visible: true, completed: existing?.completed || {} }; // NEW
            event(state, operation, [data.operator], 'CSA season published'); break; // NEW
        } // NEW
        case 'csa.review': { // CHANGE
            const program = state.programs[target]; assert(program && context.can?.(program.garden, 'manage_csa') === true, 'Only the current garden owner may review this CSA.'); // CHANGE
            assert(Object.keys(data).length === 0, 'Ownership review cannot change program terms.'); // CHANGE
            if (program.operator !== actor) { program.operatorHistory ||= []; program.operatorHistory.push({ identityId: program.operator, reviewedBy: actor, at: operation.at }); program.operator = actor; event(state, operation, [actor], 'New garden owner reviewed the existing CSA commitments'); } // CHANGE
            break; // CHANGE
        } // CHANGE
        case 'csa.withdraw': { // NEW
            const program = state.programs[target]; assert(program && csaManager(program, context), 'CSA access denied.'); // NEW
            program.visible = false; break; // NEW
        } // NEW
        case 'csa.update': { // NEW
            const program = state.programs[target]; assert(program?.status === 'active' && csaManager(program, context), 'CSA management access required.'); // NEW
            updateTerms(program, state, data, operation, context); break; // NEW
        } // NEW
        case 'csa.request': { // NEW
            member(context); const program = state.programs[data.programId]; assert(program?.status === 'active', 'This CSA is not accepting requests.'); // NEW
            assert(data.id && !state.enrollments[data.id] && !state.threads[data.id], 'Enrollment identity is already in use.'); // NEW: a request cannot replace an accepted member or another agreement thread.
            assert(data.id && !Object.values(state.enrollments).some(row => row.programId === program.id && row.member === actor && !['ended', 'denied'].includes(row.status)), 'Change your existing enrollment instead.'); // NEW
            assert(Object.keys(data).every(key => ['id', 'programId', 'sizeId', 'count', 'from', 'to', 'contribution'].includes(key)), 'Share requests use the published distribution price.'); // CHANGE
            const terms = A().quote(program, data); // NEW
            state.enrollments[data.id] = { ...data, currency: program.currency, member: actor, status: 'requested', quote: terms }; // CHANGE
            state.threads[data.id] = []; event(state, operation, [program.operator], 'CSA share requested'); break; // NEW
        } // NEW
        case 'csa.decide': { // NEW
            const enrollment = state.enrollments[target], program = state.programs[enrollment?.programId]; // NEW
            assert(program?.status === 'active' && csaManager(program, context), 'CSA management access required.'); // NEW
            assert(enrollment.status === 'requested', 'This request has already been decided.'); // NEW
            if (data.accept) { // NEW
                assert(A().capacity(program, Object.values(state.enrollments).filter(row => row.programId === program.id), enrollment).valid, 'CSA capacity exceeded.'); // NEW
                assert(context.capacityVerified?.(program, enrollment), 'Waiting for authoritative capacity confirmation.'); // NEW
            } // NEW
            enrollment.status = data.accept ? 'accepted' : 'denied'; // NEW
            enrollment.acceptedTerms = clone({ quote: enrollment.quote, sizeId: enrollment.sizeId, count: enrollment.count, from: enrollment.from || program.start, to: enrollment.to || program.end, contribution: enrollment.contribution || '' }); // NEW
            event(state, operation, [enrollment.member], data.accept ? 'CSA share accepted' : 'CSA request declined'); break; // NEW
        } // NEW
        case 'csa.amend': { // NEW
            const enrollment = state.enrollments[target], program = state.programs[enrollment?.programId]; // NEW
            assert(enrollment?.status === 'accepted' && (enrollment.member === actor || csaManager(program, context)), 'Enrollment access denied.'); // NEW
            const future = A().programAt(program, data.effectiveDate); // NEW
            assert(typeof data.effectiveDate === 'string' && data.effectiveDate > A().dayAt(operation.at, program.timeZone) && data.effectiveDate >= future.start && data.effectiveDate <= future.end, 'Choose a future effective date within this season.'); // CHANGE
            A().pickupDates(data.effectiveDate, data.effectiveDate, 0); // NEW
            assert(Object.keys(data).every(key => ['effectiveDate', 'sizeId', 'count', 'from', 'to', 'contribution', 'cancel', 'distributionPrice', 'notify'].includes(key)), 'Unsupported enrollment change.'); // CHANGE
            assert(!Object.keys(program.completed).some(day => day >= data.effectiveDate), 'Completed pickups cannot be revised.'); // NEW
            const priorTerms = A().enrollmentAt(enrollment, data.effectiveDate), from = [data.effectiveDate, data.from || priorTerms.from || program.start].sort().at(-1); // NEW
            const proposal = { ...priorTerms, ...data, from }, replaces = A().quote(program, { ...priorTerms, from }); // NEW
            const quote = data.cancel ? { dates: [], amount: 0, currency: program.currency, equivalents: 0 } : A().quote(program, proposal); // NEW
            const amendment = { ...data, actor, at: operation.at, quote, replaces, priceDifference: quote.amount - replaces.amount }; // NEW
            if (csaManager(program, context)) commitEnrollmentChange(enrollment, program, amendment, state, operation, context); // NEW
            else { enrollment.amendment = amendment; event(state, operation, [program.operator], 'CSA amendment requested'); } break; // CHANGE
        } // NEW
        case 'csa.amend.accept': { // NEW
            const enrollment = state.enrollments[target], program = state.programs[enrollment?.programId], amendment = enrollment?.amendment; // NEW
            assert(amendment && csaManager(program, context), 'The operator approves enrollment requests.'); // CHANGE
            assert(amendment.effectiveDate > A().dayAt(operation.at, program.timeZone), 'Choose a future effective date before approving this request.'); // NEW
            commitEnrollmentChange(enrollment, program, amendment, state, operation, context); break; // CHANGE
        } // NEW
        case 'csa.revise': { // NEW
            const program = state.programs[target]; assert(program?.status === 'active' && csaManager(program, context), 'CSA access denied.'); // NEW
            assert(Object.keys(data).every(key => ['notify'].includes(key)), 'CSA allocations require a trusted expected-yield projection; use the terms command for program changes.'); // CHANGE
            const { changed, members } = reviseDistributions(program, state, operation, context); // CHANGE
            if (changed && data.notify !== false) event(state, operation, members.filter(row => row.status === 'accepted').map(row => row.member), 'Future CSA allocations updated'); break; // CHANGE
        } // NEW
        case 'csa.collect': { // NEW
            const enrollment = state.enrollments[target], program = state.programs[enrollment?.programId]; // NEW
            assert(enrollment?.status === 'accepted' && program.distributions?.[data.date] && A().quote(program, A().enrollmentAt(enrollment, data.date)).dates.includes(data.date) && !A().enrollmentAt(enrollment, data.date).cancel && (program.status === 'active' || data.date <= program.endedDate), 'No allocation for this pickup.'); // CHANGE: a quote alone is not a scheduled expected distribution.
            assert(actor === enrollment.member || csaManager(program, context), 'Collection access denied.'); // NEW
            assert(!data.confirm || csaManager(program, context), 'The operator confirms collection.'); // NEW
            program.collections ||= {}; // NEW
            const id = enrollment.id + ':' + data.date; // NEW
            if (program.collections[id] === 'confirmed' || program.collections[id] === 'reported' && !data.confirm) break; // NEW
            program.collections[id] = data.confirm ? 'confirmed' : 'reported'; // NEW
            if (data.confirm && program.distributions?.[data.date]) program.completed[data.date] = clone(program.distributions[data.date]); // NEW
            event(state, operation, [enrollment.member, program.operator], data.confirm ? 'CSA collection confirmed' : 'CSA collection reported'); break; // NEW
        } // NEW
        case 'csa.end': { // NEW
            const program = state.programs[target]; assert(program && csaManager(program, context), 'CSA access denied.'); // NEW
            if (program.status === 'ended') break; // NEW: closure's original effective date and announcement are immutable.
            program.status = 'ended'; program.visible = false; program.endedDate = A().dayAt(operation.at, program.timeZone); // NEW
            if (program.distributions) program.distributions = Object.fromEntries(Object.entries(program.distributions).filter(([day]) => day <= program.endedDate || program.completed[day])); // NEW // NEW
            event(state, operation, Object.values(state.enrollments).filter(row => row.programId === program.id).map(row => row.member), 'CSA program ended'); break; // NEW
        } // NEW
        case 'message': { // NEW
            const trade = state.trades[target], enrollment = state.enrollments[target], program = state.programs[enrollment?.programId]; // NEW
            assert(trade && tradeAccess(trade, context) || enrollment && (enrollment.member === actor || context.can?.(program.garden, 'manage_csa') === true), 'Private thread access denied.'); // CHANGE: trade participation never overrides grant revocation; CSA retains its existing settlement rules.
            assert(typeof data.text === 'string' && data.text.trim() && data.text.length <= 10000, 'Enter a message of at most 10,000 characters.'); // NEW
            state.threads[target].push({ id: operation.id, actor, text: data.text, at: operation.at }); // NEW
            event(state, operation, trade?.parties || [enrollment.member, program.operator], 'New private message'); break; // NEW
        } // NEW
        default: throw new Error('Unsupported Exchange operation.'); // NEW
        } // NEW
        state.operations[operation.id] = fingerprint; return state; // NEW
    } // NEW
    function matches(state, want) { // NEW
        let committed = 0, received = 0; // NEW
        for (const trade of Object.values(state.trades).filter(trade => trade.wantId === want.id)) for (let index = 0; index < trade.lines.length; index++) { // NEW
            const line = trade.lines[index]; if (!sameGarden(line.to, want.garden) || line.cropRef !== want.cropRef) continue; // NEW
            if (trade.receipts.includes(index)) received += line.seeds; // NEW
            else if (['accepted', 'paused', 'handing-over'].includes(trade.status) || trade.status === 'closed-partial' && trade.handovers.includes(index)) committed += line.seeds; // CHANGE: physical handovers awaiting receipt remain commitments after partial closure.
        } // NEW
        const remaining = Math.max(0, want.seeds - committed - received); // NEW
        return { remaining, committed, received, offers: remaining ? Object.values(state.offers).filter(offer => offer.visible && offer.cropRef === want.cropRef && !sameGarden(offer.garden, want.garden)).map(offer => ({ ...offer, substitution: !!want.varietyRef && offer.varietyRef !== want.varietyRef })).sort((a, b) => Number(a.substitution) - Number(b.substitution) || a.id.localeCompare(b.id, 'en')) : [] }; // NEW
    } // NEW
    /** Rank distinct owner-project pools by their largest matching listing. */ // CHANGE
    function suggestSuppliers(want, offers, remaining = want.seeds) { // CHANGE
        assert(Number.isSafeInteger(remaining) && remaining >= 0, 'Choose a whole wanted quantity.'); // CHANGE
        const matches = offers.filter(offer => offer.owner !== want.owner && (offer.wantId && offer.wantId === want.id || !offer.wantId && offer.cropRef === want.cropRef && (!want.varietyRef || offer.varietyRef === want.varietyRef)) && Number.isSafeInteger(offer.seeds) && offer.seeds > 0); // CHANGE
        matches.sort((left, right) => right.seeds - left.seeds || left.id.localeCompare(right.id, 'en')); // CHANGE
        const pools = new Set(), allocations = []; // CHANGE
        for (const offer of matches) { // CHANGE
            if (!remaining) break; // CHANGE
            const pool = JSON.stringify([offer.owner, offer.garden.diagramId]); // CHANGE
            if (pools.has(pool)) continue; // CHANGE
            const seeds = Math.min(remaining, offer.seeds); // CHANGE
            const category = seedTermsKind(offer.terms);
            if (!category || category === 'sale' && seeds !== offer.seeds) continue;
            pools.add(pool); allocations.push({ offer, seeds }); remaining -= seeds; // CHANGE
        } // CHANGE
        return { allocations, remaining }; // CHANGE
    } // CHANGE
    /** Only advertised prices and broad areas are public; private terms never pass through object spreading. */ // CHANGE
    function discovery(state) { // NEW
        const pick = (row, fields) => Object.fromEntries(fields.filter(field => row[field] !== undefined).map(field => [field, clone(row[field])])); // NEW
        return { offers: Object.values(state.offers).filter(row => row.visible).map(row => ({ ...pick(row, ['id', 'communityId', 'garden', 'cropRef', 'varietyRef', 'seeds', 'area', 'owner', 'name', 'description', 'wantId']), terms: pick(row.terms || {}, row.terms?.kind === 'sale' ? ['kind', 'price'] : ['kind']) })), // CHANGE
            wants: Object.values(state.wants).filter(row => row.visible).map(row => pick(row, ['id', 'communityId', 'garden', 'cropRef', 'varietyRef', 'seeds', 'area', 'owner', 'name', 'description'])), // CHANGE
            programs: Object.values(state.programs).filter(row => row.visible && row.status === 'active').map(row => { // NEW
                const copy = pick(row, ['id', 'communityId', 'name', 'garden', 'year', 'start', 'end', 'weekday', 'currency', 'timeZone', 'capacity', 'area', 'operator']); // CHANGE
                copy.sizes = row.sizes.map(size => pick(size, ['id', 'name', 'multiplier', 'price'])); return copy; // NEW
            }) }; // NEW
    } // NEW
    root.TrellisExchangeCore = Object.freeze({ currencyDigits, formatMoney, seedTermsKind, seedTermsLabel, seedOrderPrice, empty, apply, matches, suggestSuppliers, discovery, validateProgram, sameGarden }); // NEW
})(typeof window !== 'undefined' ? window : globalThis); // NEW
