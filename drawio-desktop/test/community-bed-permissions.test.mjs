import test from 'node:test';
import assert from 'node:assert/strict';
import { permissions as core } from '../src/main/trellis-permission-policy.js';

const key = id => JSON.stringify(['page',id]);
const grant = (...users) => JSON.stringify(users.map(userId => ({ userId, preset: 'gardener' })));
const store = { usersEnabled: true, users: ['owner','east','west','helper','visitor'].map(id => ({ id })) };
const rect = (x,y,width,height) => JSON.stringify({x,y,width,height});
const cell = (id,parent,attributes,geometry,style = '') => ({
    pageId:'page',id,key:key(id),parent:parent && key(parent),attributes,vertex:true,geometry,style
});
function garden({east = ['east','helper'], west = ['west'], overlap = false, plotAccess = true} = {}) {
    return core.snapshot({store,plotAccess,cells:[
        cell('garden',null,{garden_module:'1',trellis_owner_user_id:'owner'}),
        cell('one','garden',{garden_bed:'1',trellis_access_grants_json:grant(...east)}, rect(0,0,100,100)),
        cell('two','garden',{garden_bed:'1',trellis_access_grants_json:grant(...west)},rect(overlap?0:150,0,100,100)),
        cell('A','garden',{tiler_group:'1',trellis_owner_user_id:'east',linkedTo:'water,mixed',trellis_planting_bed:key('one')},rect(10,10,60,60)),
        cell('B','garden',{tiler_group:'1',trellis_owner_user_id:'west',linkedTo:'mixed'},rect(160,10,60,60)),
        cell('board','garden',{board_key:'KANBAN_BOARD'}),
        cell('lane','board',{lane_key:'TODO'}),
        cell('done','board',{lane_key:'DONE'}),
        cell('water','lane',{kanban_card:'1',linkedTo:'A'}),
        cell('mixed','lane',{kanban_card:'1',linkedTo:'A,B'}),
        cell('manual','lane',{kanban_card:'1',linkedTo:'one'}),
        cell('unrelated','lane',{kanban_card:'1'})
    ]});
}
function edit(state,id,patch,attrs={}) {
    const prior = state.cells[key(id)];
    return core.snapshot({...state,cells:Object.values(state.cells).map(c => c !== prior ? c :
        {...c,...patch,attributes:{...c.attributes,...attrs}})});
}
const allowed = (before,after,actor='helper',policy=before) => core.validateTransition(before,after,actor,100,{policy}).allowed;
const can = (state,user,action,id) => core.authorize(state,user,action,key(id),100).allowed;

test('project ownership leaves garden, bed and task grants scoped to the assigned area', () => {
    const base = garden();
    const shared = core.snapshot({
        store: { ...store, projectOwnership: 1, users: [...store.users, { id: 'coord' }].map(user => ({ ...user, admin: user.id === 'owner', portableIdentityId: user.id })) },
        plotAccess: true,
        cells: Object.values(base.cells).map(cell => {
            if (cell.id === 'garden') return { ...cell, attributes: { garden_module: '1', trellis_access_grants_json: JSON.stringify([{ userId: 'visitor', preset: 'visitor' }]) } };
            if (cell.id !== 'one') return cell;
            const grants = JSON.parse(cell.attributes.trellis_access_grants_json);
            return { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([...grants, { userId: 'coord', preset: 'coordinator' }]) } };
        })
    });
    assert.equal(can(shared, 'owner', 'managePlanting', 'B'), true);
    assert.equal(can(shared, 'coord', 'manageScopeGrants', 'one'), true);
    assert.equal(can(shared, 'coord', 'manageScopeGrants', 'two'), false);
    assert.equal(can(shared, 'coord', 'manage_inventory', 'garden'), false);
    assert.equal(can(shared, 'helper', 'managePlanting', 'A'), true);
    assert.equal(can(shared, 'helper', 'managePlanting', 'B'), false);
    assert.equal(can(shared, 'helper', 'moveTask', 'water'), true);
    assert.equal(can(shared, 'helper', 'moveTask', 'mixed'), false);
    assert.equal(can(shared, 'visitor', 'edit', 'garden'), false);
    assert.equal(can(shared, 'visitor', 'managePlanting', 'A'), false);
    assert.equal(allowed(shared, edit(shared, 'garden', {}, { trellis_owner_user_id: 'owner' }), 'owner'), false);
});

test('assigned partners cultivate every planting, with no control over structures, grants or neighbors', () => {
    const base = garden();
    for (const actor of ['east','helper']) {
        assert.ok(can(base,actor,'managePlanting','A'));
        assert.ok(allowed(base,edit(base,'A',{}, {spacing_cm:'15'}),actor));
        for (const id of ['garden','one','two','board','lane','B']) {
            for (const action of ['edit','move','delete','manageScopeGrants','transferOwnership'])
                assert.equal(can(base,actor,action,id),false,action+' '+id);
        }
    }
    assert.equal(can(base,'visitor','managePlanting','A'),false);
    assert.equal(can(base,'west','managePlanting','B'),true);
    assert.equal(allowed(base,edit(base,'A',{}, {trellis_owner_user_id:'helper'})),false);
    assert.equal(allowed(base,edit(base,'one',{}, {trellis_access_grants_json:grant('visitor')})),false);
});

test('a move needs both plots, a real destination and page-qualified links', () => {
    const base = garden(), both = garden({west:['helper','west']});
    const move = state => edit(state,'A',{geometry:rect(155,20,50,50)},{trellis_planting_bed:key('two')});
    assert.equal(allowed(base,move(base)),false);
    assert.equal(allowed(base,move(base),'west'),false);
    assert.equal(allowed(both,move(both)),true);
    assert.equal(allowed(base,edit(base,'A',{geometry:rect(150,0,50,50)})),false);
    assert.equal(allowed(base,edit(base,'A',{}, {trellis_planting_bed:'["other","one"]'})),false);
    assert.equal(allowed(base,edit(base,'B',{geometry:rect(10,10,40,40)},{trellis_planting_bed:key('one')})),false);
    assert.equal(can(garden({overlap:true}),'helper','managePlanting','A'),false);
    const ambiguous = edit(garden({overlap:true}),'A',{}, {trellis_planting_bed:''});
    const review = core.authorize(ambiguous,'east','managePlanting',key('A'),100);
    assert.equal(review.allowed,false);
    assert.match(review.reason,/organizer/);
});

test('rotated legacy beds use visual crop locations and reject split footprints', () => {
    const base = edit(garden(),'one',{geometry:rect(0,35,100,30),style:'rotation=90;'});
    const crop = edit(base,'A',{geometry:rect(0,-20,100,140)},{trellis_planting_bed:''});
    const tiles = x => core.snapshot({store,cells:[...Object.values(crop.cells),
        cell('p','A',{plant_tiler:'1',auto:'1'},rect(45,25,10,10)),
        cell('q','A',{plant_tiler:'1',auto:'1'},rect(x,100,10,10))]});
    assert.equal(can(tiles(45),'helper','managePlanting','A'),true);
    assert.equal(can(tiles(5),'helper','managePlanting','A'),false);
});

test('summary-only plantings resolve from the fitted frame and respect manual offsets', () => {
    const summary = edit(garden(),'A',{geometry:rect(-10,-29,120,139)},
        {lod_collapsed:'1',veg_diameter_cm:'20',allowed_overhang_pct:'30'});
    assert.equal(can(summary,'helper','managePlanting','A'),true);
    const outside = edit(summary,'A',{}, {lod_layout_snapshot_v1:JSON.stringify({
        v:1,tiles:[{x:160,y:30,w:18,h:18}]
    })});
    assert.equal(can(outside,'helper','managePlanting','A'),false);
});

test('links restored by history and pending team assignments require prior authority', () => {
    const base = garden();
    const linked = edit(base,'B',{}, {trellis_planting_bed:key('two'),spacing_cm:'12'});
    assert.ok(allowed(base,linked,'west'));
    assert.ok(allowed(linked,base,'west'));
    const team = edit(base,'one',{}, {trellis_access_grants_json:JSON.stringify([
        {preset:'gardener',subjectType:'team',teamId:'team'}
    ])});
    const active = core.snapshot({...team,cells:Object.values(team.cells),memberships:{helper:['team']}});
    const draft = edit(active,'A',{}, {spacing_cm:'15'});
    assert.ok(allowed(active,draft));
    assert.equal(allowed(active,draft,'helper',team),false);
    assert.equal(allowed(team,draft,'helper',team),false);
});

test('manual and generated tasks require every source before and after the change', () => {
    const base = garden(), both = garden({west:['helper','west']});
    for (const id of ['manual','water']) {
        assert.equal(allowed(base,edit(base,id,{parent:key('done')},{completed:'1',title:'Done'})),true);
        assert.equal(allowed(base,edit(base,id,{}, {linkedTo:'one,two'})),false);
        assert.equal(can(base,'helper','delete',id),true);
    }
    assert.equal(allowed(base,edit(base,'unrelated',{}, {linkedTo:'one'})),false);
    assert.equal(allowed(base,edit(base,'mixed',{}, {linkedTo:'A'})),false);
    assert.equal(can(base,'helper','editTaskDetails','mixed'),false);
    assert.equal(can(both,'helper','editTaskDetails','mixed'),true);
    assert.equal(allowed(base,edit(base,'manual',{parent:key('garden')})),false);
});

test('revocation invalidates creator rights, pending saves and replay against a stale policy', () => {
    const base = garden(), revoked = garden({east:['helper']});
    const draft = edit(base,'A',{}, {plant_name:'Mint'});
    assert.ok(allowed(base,draft,'east'));
    assert.equal(allowed(base,draft,'east',revoked),false);
    assert.equal(allowed(draft,base,'east',revoked),false);
    assert.equal(can(revoked,'east','delete','A'),false);
    assert.equal(can(revoked,'east','editTaskDetails','water'),false);
    assert.equal(can(garden({plotAccess:false}),'helper','managePlanting','A'),false);
});
