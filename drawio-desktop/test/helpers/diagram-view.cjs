/** Serialized into a native editor fixture. Use the application's view switch before authoring. */
module.exports = async function enterDiagramView(graph) {
    const view = graph.__trellisGeographic;
    if (!view?.active()) return;
    const selector = document.createElement('div');
    const dispose = view.mount(selector);
    try {
        const diagram = Array.from(selector.querySelectorAll('button')).find(button => button.textContent === 'Diagram');
        if (!diagram) throw Error('The Diagram control is missing.');
        diagram.click();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (view.active()) throw Error('The editor did not switch to Diagram view.');
    } finally { dispose(); }
};
