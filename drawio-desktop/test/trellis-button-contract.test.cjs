/** Guard construction sites as well as rendered fixtures, including detached and lazily built controls. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const parser = require('@babel/parser'), traverse = require('@babel/traverse').default; // NEW
const webapp = path.resolve(__dirname, '../drawio/src/main/webapp'); // NEW
const plugins = path.join(webapp, 'plugins/garden_planner_plugins'); // NEW
const { exceptions } = require('./helpers/button-contract.cjs'); // NEW
const createsButton = tag => tag?.value === 'button' || tag?.type === 'ConditionalExpression' && (createsButton(tag.consequent) || createsButton(tag.alternate)); // CHANGE: conditional status chips and picker rows are also real button constructors.

test('every explicit Trellis button construction is styled or declares a documented special control', () => { // NEW
    const files = [...fs.readdirSync(plugins).filter(name => name.endsWith('.js')).map(name => path.join(plugins, name)), ...fs.readdirSync(path.join(webapp, 'js')).filter(name => /^trellis-.*\.js$/.test(name)).map(name => path.join(webapp, 'js', name))]; // NEW
    const missing = []; let count = 0; // NEW
    for (const file of files) { // NEW
        const source = fs.readFileSync(file, 'utf8'), ast = parser.parse(source, { sourceType: 'unambiguous' }); // NEW
        traverse(ast, { CallExpression(p) { // NEW
            const n = p.node, callee = source.slice(n.callee.start, n.callee.end); // NEW
            if (!(createsButton(n.arguments[0]) && /(?:createElement|element|node|makeEl|createEl)$/.test(callee) || callee === 'mxUtils.button')) return; // CHANGE
            count++; // NEW
            const declaration = p.findParent(item => item.isVariableDeclarator() || item.isAssignmentExpression()); // NEW
            const target = declaration && (declaration.node.id || declaration.node.left); // NEW
            let references = target?.type === 'Identifier' ? declaration.scope.getBinding(target.name)?.referencePaths || [] : []; // NEW
            // Assignments to closure-owned toolbar controls share the declaration binding. // NEW
            if (!references.length && target?.type === 'Identifier') references = p.scope.getBinding(target.name)?.referencePaths || []; // NEW
            const parentCall = p.parentPath; // NEW
            const styledResult = (parentCall.isCallExpression() || parentCall.isOptionalCallExpression()) && /apply\w*ButtonStyle$/.test(source.slice(parentCall.node.callee.start, parentCall.node.callee.end)); // NEW
            let styledMember = false; // NEW
            if (target?.type === 'MemberExpression') p.getFunctionParent().traverse({ 'CallExpression|OptionalCallExpression'(call) { if (/apply\w*ButtonStyle$/.test(source.slice(call.node.callee.start, call.node.callee.end)) && call.node.arguments.some(arg => source.slice(arg.start, arg.end) === source.slice(target.start, target.end))) styledMember = true; } }); // NEW
            const classified = styledResult || styledMember || references.some(ref => { // NEW
                const call = ref.parentPath; // NEW
                if ((call.isCallExpression() || call.isOptionalCallExpression()) && call.node.arguments.includes(ref.node) && /(?:apply\w*ButtonStyle|applyButtonStyle|style\w*Button|styleTrellisButton)$/.test(source.slice(call.node.callee.start, call.node.callee.end))) return true; // NEW
                const assignment = ref.findParent(item => item.isAssignmentExpression()); // NEW
                if (!assignment || assignment.node.left.start !== ref.node.start) return false; // NEW
                const left = source.slice(assignment.node.left.start, assignment.node.left.end); // NEW
                return /\.dataset\.trellisButtonException$/.test(left) && exceptions.has(assignment.node.right.value); // NEW
            }); // NEW
            if (!classified) missing.push(path.basename(file) + ':' + n.loc.start.line + ' ' + (target?.name || callee)); // NEW
        }, AssignmentExpression(p) { // CHANGE: component classes must not erase a factory's semantic classes.
            const n = p.node, left = n.left; // CHANGE
            if (n.operator !== '=' || left.type !== 'MemberExpression' || left.property.name !== 'className' || left.object.type !== 'Identifier') return; // CHANGE
            const init = p.scope.getBinding(left.object.name)?.path.node.init; // CHANGE
            if (init?.type !== 'CallExpression') return; // CHANGE
            const factory = source.slice(init.callee.start, init.callee.end); // CHANGE
            if (factory === 'mxUtils.button' || !/(?:button|Button|Btn)$/.test(factory) || source.slice(n.right.start, n.right.end).includes('.className')) return; // CHANGE
            missing.push(path.basename(file) + ':' + n.loc.start.line + ' overwrites semantic classes on ' + left.object.name); // CHANGE
        } }); // CHANGE
    } // NEW
    assert.ok(count > 150, 'The audit must cover the complete Trellis construction inventory'); // NEW
    assert.deepEqual(missing, [], 'Unclassified button constructors:\n' + missing.join('\n')); // NEW
}); // NEW
