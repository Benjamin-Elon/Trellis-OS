/** Public farm terms, private receiving preferences and order math. No network or profile access. */
(function(root) {
    'use strict';
    const codes = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
    const regions = new Intl.DisplayNames(['en'], {type:'region'});
    const countries = codes.map(code => ({code, name:regions.of(code)})).sort((a,b) => a.name.localeCompare(b.name,'en'));
    const countryMap = new Map(countries.flatMap(({code,name}) => [[code,code],[name.toUpperCase(),code]]));
    const countryCode = value => {
        const name = String(value || '').trim().toUpperCase();
        return countryMap.get(name) || ({USA:'US','UNITED STATES OF AMERICA':'US',UK:'GB','CZECH REPUBLIC':'CZ','VIET NAM':'VN','RUSSIAN FEDERATION':'RU'})[name] || '';
    };
    const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    const methods = {ship:'Shipping', pickup:'Local pickup', delivery:'Local delivery'};
    const labels = ['Compatible','Needs confirmation','Incompatible'];
    const dayText = list => list?.length === 7 ? 'Every day' : (list || []).map(d=>days[d].slice(0,3)).join(', ');
    const requireThat = (test,message) => { if (!test) throw Error(message); };
    function fields(obj,keys) {
        requireThat(obj && Object.getPrototypeOf(obj) !== null && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).every(k=>keys.includes(k)), 'Unsupported Exchange settings field.');
    }
    const currencies = new Map();
    function money(currency) {
        if (!currencies.has(currency)) {
            if (currencies.size>=256) currencies.clear();
            currencies.set(currency,new Intl.NumberFormat('en',{style:'currency',currency}));
        }
        return currencies.get(currency);
    }
    const digits = currency => money(currency).resolvedOptions().maximumFractionDigits;
    function minor(amount,currency) {
        const units = amount * 10**digits(currency);
        requireThat(Number.isFinite(amount) && amount >= 0 && Number.isSafeInteger(Math.round(units)) && Math.abs(units - Math.round(units)) < 0.00001, 'Check the amount and currency precision.');
        return Math.round(units);
    }
    const format = (n,currency) => n == null ? 'By quote' : n === 0 ? 'Free' : money(currency).format(n);
    const defaultDays = () => [1,2,3,4,5,6,0];
    function receiving() {
        return {ship:true, pickup:true, delivery:true, max:25, pickupDays:defaultDays(), deliveryDays:defaultDays(), location:null};
    }
    function empty(currency='USD') {
        return {ship:false, pickup:false, delivery:false, currency, groups:[], dispatch:3, area:'', center:null, appointment:false,
            pickupDays:[6], start:'09:00', end:'12:00', deliveryDays:[5], radius:10, fee:0, minimum:0};
    }
    function validateDays(values,required) {
        requireThat(Array.isArray(values) && (!required || values.length) && new Set(values).size === values.length && values.every(d=>Number.isInteger(d)&&d>=0&&d<=6), 'Choose valid weekdays.');
    }
    function location(value) {
        if (value == null) return;
        fields(value,['country','name','latitude','longitude']);
        requireThat(codes.includes(value.country) && typeof value.name === 'string' && value.name.length <= 160 &&
            (value.latitude == null && value.longitude == null || Number.isFinite(value.latitude) && Math.abs(value.latitude)<=90 && Number.isFinite(value.longitude) && Math.abs(value.longitude)<=180), 'Choose a valid country and city.');
    }
    function flags(value) {
        requireThat(Object.keys(methods).every(k=>typeof value[k]==='boolean') && (value.ship || value.delivery || value.pickup), 'Select at least one method.');
    }
    function preferences(value) {
        fields(value,Object.keys(receiving())); flags(value); location(value.location);
        validateDays(value.pickupDays,value.pickup);validateDays(value.deliveryDays,value.delivery);
        requireThat(Number.isFinite(value.max) && value.max>0 && value.max<=25000,'Enter a positive pickup distance in miles.');
        return structuredClone(value);
    }
    function policy(value) {
        fields(value,[...Object.keys(empty()),'revision','windows']);flags(value);
        const {groups,currency,ship,pickup,delivery}=value;
        requireThat(Number.isSafeInteger(value.revision)&&value.revision>0 && /^[A-Z]{3}$/.test(currency) && typeof currency==='string', 'Invalid farm revision or currency.');
        requireThat(Array.isArray(groups)&&groups.length<=codes.length+1 && (!ship||groups.length) && Number.isInteger(value.dispatch)&&value.dispatch>=0&&value.dispatch<=365, 'Choose shipping destinations and dispatch time.');
        const used=new Set();
        for (const group of groups) {
            fields(group,['codes','rate','fee','over']);
            requireThat(Array.isArray(group.codes)&&group.codes.length && ['flat','free','quote'].includes(group.rate), 'Choose countries and a rate for each group.');
            for (const code of group.codes) {
                requireThat(!used.has(code) && (codes.includes(code)||code==='*'&&group.codes.length===1),'A country can belong to only one group. Worldwide covers remaining countries.');
                used.add(code);
            }
            minor(group.fee,currency);
            if (group.over!==null) requireThat(minor(group.over,currency)>0,'Enter a positive free shipping threshold or leave it empty.');
        }
        requireThat(typeof value.area==='string' && value.area.length<=160 && (!(pickup||delivery)||value.area.trim()), 'Enter the public area.');
        location(value.center);
        requireThat(typeof value.appointment==='boolean' && [value.start,value.end].every(s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)) && (!pickup||value.appointment||value.start<value.end),'Check the pickup time window.');
        if (value.windows!==undefined) {
            requireThat(Array.isArray(value.windows) && value.windows.length<=13,'Use at most fourteen pickup windows.');
            for (const window of value.windows) {
                fields(window,['days','start','end']);
                validateDays(window.days,true);
                requireThat([window.start,window.end].every(s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)) && window.start<window.end,'Check the pickup time window.');
            }
        }
        validateDays(value.pickupDays,pickup&&!value.appointment);validateDays(value.deliveryDays,delivery);
        requireThat(Number.isFinite(value.radius)&&value.radius>0&&value.radius<=25000,'Enter a positive delivery radius in miles.');
        minor(value.fee,currency);minor(value.minimum,currency);
        return structuredClone(value);
    }
    const windows=farm=>[{days:farm.pickupDays,start:farm.start,end:farm.end},...(farm.windows||[])];
    function distance(a,b) {
        if(![a?.latitude,a?.longitude,b?.latitude,b?.longitude].every(Number.isFinite))return null;
        const r=Math.PI/180;
        return 7917.6*Math.asin(Math.min(1,Math.sqrt(Math.sin((a.latitude-b.latitude)*r/2)**2+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin((a.longitude-b.longitude)*r/2)**2)));
    }
    // Validate the selected public method again on the accepting side. Never send buyer coordinates.
    function price(farm,method,subtotal,currency,country='',count=1) {
        requireThat(Object.hasOwn(methods,method)&&farm[method]&&Number.isSafeInteger(count)&&count>0,'This method is unavailable.');
        const basis=minor(subtotal,currency), scale=10**digits(currency);
        requireThat(Number.isSafeInteger(basis*count),'Order total too large.');
        let fee=0;
        if(method==='ship'){
            const group=farm.groups.find(g=>g.codes.includes(country))||farm.groups.find(g=>g.codes.includes('*'));
            requireThat(codes.includes(country)&&group,'Shipping unavailable for this country.');
            if(group.rate==='quote')fee=null;
            if(group.rate==='flat'){
                requireThat(currency===farm.currency,'Shipping fee currency differs from the listing.');
                fee=group.over!==null&&basis>=minor(group.over,currency)?0:group.fee;
            }
        }else if(method==='delivery'){
            requireThat(currency===farm.currency||!farm.fee&&!farm.minimum,'Delivery fee currency differs from the listing.');
            requireThat(basis>=minor(farm.minimum,currency),'Below delivery minimum of '+format(farm.minimum,currency)+'.');
            fee=farm.fee;
        }
        const sum=fee===null?null:(basis+minor(fee,currency))*count;
        requireThat(sum===null||Number.isSafeInteger(sum),'Order total too large.');
        return {revision:farm.revision,method,currency,...(method==='ship'?{country}:{}),subtotal:basis*count/scale,fee:fee===null?null:minor(fee,currency)*count/scale,total:sum===null?null:sum/scale};
    }
    function quoted(price, amount, messageId) {
        requireThat(price.method === 'ship' && price.fee === null && typeof messageId === 'string' && messageId.length > 0 && messageId.length <= 128, 'Review a current shipping quote.');
        const units = minor(amount, price.currency) + minor(price.subtotal, price.currency);
        requireThat(Number.isSafeInteger(units), 'Order total too large.');
        return { ...price, fee:amount, total:units / 10**digits(price.currency), messageId };
    }
    function describe(row) {
        if(!row || row.method==='unknown')return 'Needs confirmation · Ask the grower';
        return [row.level ? labels[row.level] : '', methods[row.method], row.country || '', row.currency ? format(row.fee,row.currency) : '', row.reason,
            row.total!=null ? 'Total '+format(row.total,row.currency) : ''].filter(Boolean).join(' · ');
    }
    function options(farm,preferences,subtotal=0,currency,context={}) {
        const prefs=preferences||receiving(), country=prefs.location?.country||'';
        if(!farm)return [{level:1,reason:'Confirm arrangements with the grower.',method:'unknown',fee:null,total:null}];
        currency=currency||farm.currency;
        const rows=[];
        for(const method of Object.keys(methods)){
            if(!farm[method]||context.dates&&method==='ship')continue;
            let level=0,reason='',quote=null;
            const flag=(severity,message)=>{if(severity>level){level=severity;reason=message;}};
            if(!prefs[method])flag(2,'Not in your receiving preferences.');
            if(method==='ship'&&!country)flag(1,'Choose your destination country.');
            else try {quote=price(farm,method,subtotal,currency,country,context.dates?.length||1);}
            catch(error){flag(2,error.message);}
            if(method==='ship'){
                if(quote?.fee===null)flag(1,'Ask for a private shipping quote.');
                if(context.needDate && (context.now??Date.now()) + farm.dispatch*86400000 >= Date.parse(context.needDate+'T23:59:59Z'))flag(1,'Dispatch may be too late for sowing.');
                reason ||= 'Ships in '+farm.dispatch+' day'+(farm.dispatch===1?'':'s');
            }else{
                const pickup=method==='pickup',range=pickup?prefs.max:farm.radius;
                const dist=distance(farm.center,prefs.location);
                if(dist==null)flag(1,'Confirm distance with the grower.');
                else if(dist>range+1)flag(2,'About '+Math.round(dist)+' mi away · '+range+' mi limit');
                else if(Math.abs(dist-range)<=1)flag(1,'Near the '+range+' mi limit.');
                const available=prefs[method+'Days'];
                const window=pickup&&!context.dates&&windows(farm).find(w=>w.days.some(d=>available.includes(d)));
                const schedule=context.dates?context.dates.map(d=>new Date((d.date||d)+'T12:00:00Z').getUTCDay()):(window?.days || farm[method+'Days']);
                const common=schedule.filter(day=>available.includes(day));
                if(pickup&&farm.appointment&&!context.dates)flag(1,'By appointment.');
                else if(!common.length)flag(2,'No shared '+(pickup?'pickup':'delivery')+' days.');
                else if(context.dates&&common.length!==schedule.length)flag(1,'Some dates need confirmation.');
                reason ||= [dayText([...new Set(common)]),window?window.start+'–'+window.end:'','About '+Math.round(dist)+' mi'].filter(Boolean).join(' · ');
            }
            rows.push({method,fee:null,total:null,...quote,level,reason});
        }
        return rows.sort((a,b)=>a.level-b.level||(a.total??Infinity)-(b.total??Infinity));
    }
    function summary(farm){
        if(!farm)return 'Confirm arrangements with the grower.';
        return [farm.ship?'Shipping · Ships in '+farm.dispatch+' days · '+farm.groups.map(g=>(g.codes.includes('*')?'Worldwide':g.codes.join(', '))+' '+(g.rate==='quote'?'by quote':format(g.rate==='free'?0:g.fee,farm.currency)+(g.rate==='flat'&&g.over?' (free from '+format(g.over,farm.currency)+')':''))).join(' / '):'',
            farm.pickup?'Free pickup · '+farm.area+' · '+(farm.appointment?'By appointment':windows(farm).map(w=>dayText(w.days)+' '+w.start+'–'+w.end).join(', ')):'',
            farm.delivery?'Delivery · '+dayText(farm.deliveryDays)+' · '+farm.radius+' mi · '+format(farm.fee,farm.currency)+(farm.minimum?' · Minimum '+format(farm.minimum,farm.currency):''):''].filter(Boolean).join('  |  ');
    }
    root.TrellisFulfillmentCore=Object.freeze({countries,countryCode,days,dayText,methods,labels,empty,receiving,preferences,policy,minor,format,distance,price,quoted,describe,options,summary});
})(typeof window==='undefined'?globalThis:window);
