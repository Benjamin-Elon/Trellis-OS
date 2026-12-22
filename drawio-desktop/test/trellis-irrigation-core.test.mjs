import assert from 'node:assert/strict';
import test from 'node:test';
import '../drawio/src/main/webapp/js/trellis-irrigation-core.js';
const { network, evaluate, parseMeasurement } = globalThis.TrellisIrrigationCore;
const supply = (pressure = 18, capacity = 3) => ({ id: 's', type: 'source', profile: { staticPressurePsi: pressure, usableFlowGpm: capacity } });
const bed = (id, flowGpm, ft = 0, operatingPressurePsi = 12) => ({
    id, type: 'bed', elevationFromSourceM: ft * 0.3048, demand: { flowGpm, operatingPressurePsi }
});
const pipe = (source, target, ft, port = 0) => ({ id: source + target, source, target, port, pipe: true,
    horizontalM: ft * 0.3048, specs: { innerDiameterIn: 0.824, hazenWilliamsC: 150 } });
const close = (value, expected, tolerance = 1e-8) => assert.ok(Number.isFinite(value) && Math.abs(value - expected) < tolerance, value + ' vs ' + expected);
// Independent EPANET Table 3.1 calculation in cubic feet per second, feet of head and feet of diameter.
const loss = (feet, gpm) => 4.727 * feet * (gpm * 231 / 1728 / 60 / 150) ** 1.852 / (0.824 / 12) ** 4.871 * 0.433;
const timer = { id: 't', type: 'controller_timer', maxFlowGpm: 3, outputs: 2 };

test('shared trunk carries both demands and pressure uses the actual flow on each segment', () => {
    const net = network([supply(), timer, { id: 'v', type: 'manifold' }, bed('a', 1), bed('b', 2)],
        [pipe('s','t',398.8845), pipe('t','v',398.8845), pipe('v','a',9.56), pipe('v','b',18.406,1)]);
    const zone = evaluate(net, 't', 0);
    assert.equal(zone.demandGpm, 3);
    close(zone.endpoints.get('b').marginPsi, 6 - loss(797.769,3) - loss(18.406,2), 0.03);
    assert.ok(zone.issues.some(i => i.code === 'negative_margin'));
    assert.ok(!zone.issues.some(i => i.code.endsWith('over_capacity')));
});

test('unbranched runs allocate signed elevation by length and chain relative to the preceding bed', () => {
    for (const sign of [1,-1]) {
        const net = network([supply(50), { id: 'v', type: 'valve' }, bed('a',1,10*sign), bed('b',2,6*sign)],
            [pipe('s','v',30), pipe('v','a',10), pipe('a','b',10)]);
        const z = evaluate(net, 's', 0);
        const [sv, va, ab] = net.edges;
        close((sv.purchaseM + va.purchaseM)/0.3048,50);
        close((sv.installedM + va.installedM)/0.3048,Math.sqrt(1700));
        close(sv.riseM / 0.3048, 7.5*sign);
        close(ab.riseM / 0.3048, -4*sign);
        close(ab.purchaseM / 0.3048, 14);
        close(z.endpoints.get('a').deliveredPressurePsi,50 - loss(Math.sqrt(1700),3) - 4.33*sign,0.005);
        close(z.endpoints.get('b').deliveredPressurePsi - z.endpoints.get('a').deliveredPressurePsi,1.732*sign - loss(Math.sqrt(116),2),0.005);
        assert.equal(z.demandGpm,3);
    }
});

test('one outlet at a time, separate direct demand and level shared trunk', () => {
    const net = network([supply(45), { id:'m',type:'manifold' }, timer, bed('a',2,10), bed('b',2,-5),bed('d',1)],
        [pipe('s','m',40),pipe('m','t',8),pipe('t','a',10),pipe('t','b',10,1),pipe('m','d',10,1)]);
    close(net.edges[0].purchaseM,12.192);
    for (const [id, port, demand] of [['t',0,2],['t',1,2],['s',0,1]]) {
        const z = evaluate(net,id,port);
        assert.equal(z.demandGpm,demand);
        assert.equal(z.endpoints.size,1);
        assert.deepEqual(z.issues,[]);
    }
});

test('regulators limit downstream pressure, unknown inputs and upper bounds remain distinct from zero', () => {
    const spray = { id:'a', type:'microspray', demand:{flowGpm:0.5,operatingPressurePsi:30,maxOperatingPressurePsi:35} };
    const reg = { id:'r', type:'regulator', specs:{minOperatingPressurePsi:25, pressureLossPsi:5, maxOperatingPressurePsi:null} };
    const z = evaluate(network([supply(55,0.4),reg,spray],[pipe('s','r',10),pipe('r','a',30)]),'s',0);
    close(z.endpoints.get('a').marginPsi,-5-loss(30,0.5),0.001);
    assert.ok(z.issues.some(i=>i.code==='source_over_capacity'));
    assert.ok(!z.issues.some(i=>i.code==='over_pressure'));
    const direct = profile => evaluate(network([profile,spray],[pipe('s','a',1)]),'s',0);
    assert.ok(direct(supply(60)).issues.some(i=>i.code==='over_pressure'));
    assert.ok(direct(supply(30,0)).issues.some(i=>i.code==='source_over_capacity'));
    assert.equal(direct(supply(null,null)).endpoints.get('a').marginPsi,null);
    for(const x of ['junk','20 psi','-1','Infinity','2,5.4']) assert.ok(Number.isNaN(parseMeasurement(x)));
    assert.equal(parseMeasurement('2,5'),2.5);
    assert.equal(parseMeasurement(''),null);
    assert.equal(parseMeasurement('0'),0);
    assert.equal(parseMeasurement('-10',true),-10);
});

test('malformed graphs cannot produce trusted pressure margins',()=>{
    for(const extra of [[pipe('b','a',5)],[pipe('s','b',10,1)]]) {
        const z=evaluate(network([supply(),bed('a',1),bed('b',2)],[pipe('s','a',5),pipe('a','b',5),...extra]),'s',0);
        assert.ok(z.issues.some(i=>['loop','multiple_upstream'].includes(i.code)));
        assert.equal(z.endpoints.get('b').marginPsi,null);
    }
});

test('check individual output ratings, exact flow thresholds and bounds in physical order', () => {
    const t = {...timer, outputPorts: [{maxFlowGpm: 1.99}, {maxFlowGpm: 2}]};
    const net = network([supply(35), t, bed('a',2), bed('b',2)],[pipe('s','t',1),pipe('t','a',1),pipe('t','b',1,1)]);
    assert.ok(evaluate(net,'t',0).issues.some(i => i.code === 'outlet_over_capacity'));
    assert.deepEqual(evaluate(net,'t',1).issues,[]);
    const assess = (pressureLossPsi, pressure = 30) => evaluate(network([supply(pressure,2),
        { id:'filter', type:'filter', specs:{ pressureLossPsi, maxOperatingPressurePsi:30 } },
        bed('a',2,0,25)], [{source:'s',target:'filter'},{source:'filter',target:'a'}]),'s');
    close(assess(5).endpoints.get('a').marginPsi,0);
    assert.ok(assess(5.001).issues.some(i=>i.code==='negative_margin'));
    assert.ok(assess(5,30.01).issues.some(i=>i.cellId==='filter' && i.code==='over_pressure'));
    for (const loss of [-0.01, 'junk', Infinity]) {
        const bad = assess(loss);
        assert.equal(bad.endpoints.get('a').marginPsi,null);
        assert.ok(bad.issues.some(i=>i.severity==='unknown'));
    }
});

test('multiple feeds into an elevated bed cannot leave a horizontal-only purchase estimate', () => {
    const second = {...supply(),id:'aux'};
    const net = network([supply(),second,bed('a',1,10)],[pipe('s','a',40),pipe('aux','a',25)]);
    const z = evaluate(net,'s');
    assert.ok(z.issues.some(i => i.code === 'multiple_upstream'));
    for (const edge of net.edges) assert.equal(edge.purchaseM,null);
});

test('a missing flow in one branch makes the load and shared friction unknown', () => {
    const net = network([supply(),{id:'m',type:'manifold'},bed('a',1),bed('b',null)],
        [pipe('s','m',40),pipe('m','a',10),pipe('m','b',12,1)]);
    const z = evaluate(net,'s');
    assert.equal(z.demandGpm,null);
    assert.equal(z.pipes.get('sm').pressureLossPsi,null);
    assert.equal(z.endpoints.get('a').marginPsi,null);
    assert.ok(z.issues.some(i => i.code === 'missing_endpoint_flow'));
});
