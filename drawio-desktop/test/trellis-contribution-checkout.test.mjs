import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac,randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createContributionServer } from '../scripts/contribution-checkout.mjs';
import { contributionCheckout } from '../src/main/trellis-contribution-checkout.js';

test('checkout refuses live keys, non-local HTTP and insecure redirection',()=>{
    assert.throws(()=>createContributionServer({key:'sk_live_unused',origin:'https://example.test',file:':memory:',webhook:'whsec_test'}));
    assert.throws(()=>contributionCheckout('http://example.test'));
    assert.throws(()=>contributionCheckout('https://login@example.test'));
});
test('account capabilities, settlement minimums, exact currency units, and confirmed Stripe rejection',async t=>{
    let now=Date.now(), enabled=true;
    const calls=[], sessions=new Map();
    const server=createContributionServer({file:':memory:', origin:'https://test.example',key:'sk_test_example',
        webhook:'whsec_test',clock:()=>now,request:async(url,{body,headers})=>{
            calls.push(url);
            assert.equal(headers.Authorization,'Bearer sk_test_example');
            if (url.endsWith('/account')) return Response.json({country:'JP',charges_enabled:enabled,default_currency:'jpy'});
            if (url.endsWith('/country_specs/JP')) return Response.json({id:'JP',supported_payment_currencies:['jpy','cad','isk','ugx','kwd']});
            if (!body) return Response.json(sessions.get(url.split('/').at(-1)));
            assert.equal(body.get('adaptive_pricing[enabled]'),'false');
            const currency=body.get('line_items[0][price_data][currency]');
            const amount_total=Number(body.get('line_items[0][price_data][unit_amount]'));
            const client_reference_id=body.get('client_reference_id');
            if (currency==='cad') return Response.json({error:{type:'invalid_request_error', code:'amount_too_small'}},{status:400});
            const session={id:'cs_test_'+currency,livemode:false,mode:'payment',payment_status:'unpaid',status:'open',
                client_reference_id,amount_total,currency};
            sessions.set(session.id,session);
            return Response.json(session);
        }});
    server.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>server.close());
    const client=contributionCheckout('http://127.0.0.1:'+server.address().port);
    const currencies=await client.currencies();
    assert.deepEqual(Object.keys(currencies).sort(),['CAD','ISK','JPY','KWD','UGX']);
    assert.equal(currencies.JPY.minimum,50);
    assert.equal(currencies.CAD.minimum,null);
    assert.equal(currencies.KWD.increment,10);
    const attempt=(currency,amount)=>({currency,amount,secret:randomUUID(),id:randomUUID()});
    for(const [code,amount,reason] of [['JPY',49,'minimum'],['KWD',1125,'precision'],['USD',123,'unsupported']]){
        assert.equal((await client.request(attempt(code,amount))).reason,reason);
    }
    assert.equal(calls.length,2);
    const original=attempt('JPY',50);
    for (const [input,expected] of [[original,50],[attempt('KWD',1130),1130],[attempt('UGX',2300),230000],[attempt('ISK',920),92000]]) {
        const result=await client.request(input);
        assert.equal(result.status,'pending');
        assert.equal(result.amount,input.amount);
        assert.equal(sessions.get('cs_test_'+input.currency.toLowerCase()).amount_total,expected);
    }
    const small=attempt('CAD',20);
    assert.equal((await client.request(small)).reason,'minimum');
    assert.equal((await client.request(small)).status,'expired');
    assert.equal(calls.length,7);
    now+=360000;enabled=false;
    await assert.rejects(client.currencies());
    sessions.get('cs_test_jpy').payment_status='paid';
    assert.equal((await client.request(original)).status,'paid');
});
test('checkout restricts amounts, authenticates webhook bytes and reconciles replays and pending sessions',async t=>{
    const ref=randomUUID(),secret=randomUUID(),webhook='whsec_testing',requests=[];
    const session={livemode:false,id:'cs_test_payment',mode:'payment',currency:'usd',client_reference_id:ref,amount_total:370,
        payment_status:'unpaid',status:'open',url:'https://checkout.stripe.com/c/pay/cs_test_payment'};
    const server=createContributionServer({file:':memory:',origin:'https://test.example',key:'sk_test_example',webhook,
        request:async (url,options)=>{
            if(url.endsWith('/account'))return Response.json({country:'US',charges_enabled:true,default_currency:'usd'});
            if(url.endsWith('/country_specs/US'))return Response.json({id:'US',supported_payment_currencies:['usd']});
            requests.push({url,options});return Response.json(session);
        }});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>server.close());
    const origin='http://127.0.0.1:'+server.address().port;
    const client=contributionCheckout(origin);
    const attempt={id:ref,secret,amount:370,currency:'USD'};
    assert.equal((await client.request({...attempt,id:randomUUID(),amount:49})).reason,'minimum');
    assert.equal((await client.request({...attempt,id:randomUUID(),currency:'EUR'})).reason,'unsupported');
    const pending=await client.request(attempt);
    assert.equal(pending.status,'pending');
    assert.equal(pending.url,session.url);
    assert.equal(requests[0].options.headers['Idempotency-Key'],'trellis/'+ref);
    assert.equal(requests[0].options.body.get('line_items[0][price_data][unit_amount]'),'370');
    assert.equal(requests[0].options.body.get('mode'),'payment');
    assert.ok(!requests[0].options.body.toString().includes(secret));
    await assert.rejects(client.request({...attempt,secret:randomUUID()}));
    await assert.rejects(client.request({...attempt,amount:250}));
    assert.equal((await client.request(attempt)).status,'pending');
    assert.equal(requests[1].url,'https://api.stripe.com/v1/checkout/sessions/cs_test_payment');
    async function send(changes={},key=webhook,seconds=Math.floor(Date.now()/1000)){
        const body=JSON.stringify({type:'checkout.session.completed',livemode:false,data:{object:{...session,payment_status:'paid',...changes}}});
        const mac=createHmac('sha256',key).update(seconds+'.'+body).digest('hex');
        const response=await fetch(origin+'/webhook',{method:'POST',headers:{'stripe-signature':'t='+seconds+',v1='+mac},body});
        return response.status;
    }
    assert.equal(await send({},'wrong'),400);
    assert.equal(await send({},webhook,1234),400);
    assert.equal(await send({amount_total:100}),400);
    assert.equal(await send({livemode:true}),400);
    assert.equal(await send(),200);
    assert.equal(await send(),200);
    assert.equal(await send({status:'expired',payment_status:'unpaid'}),200);
    assert.equal((await client.request(attempt)).status,'paid');
    assert.equal(requests.length,2);
});
