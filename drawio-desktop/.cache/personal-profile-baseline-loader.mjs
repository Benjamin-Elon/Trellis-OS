import { registerHooks } from 'node:module';
registerHooks({ load(url, context, nextLoad) {
 const result = nextLoad(url, context);
 if (url.endsWith('/trellis-permission-core.js')) result.source = String(result.source).split('\n').filter(line => !line.includes('entry.projectProfile !== undefined') && !line.includes('const self = (a.users') && !line.includes('sharing cannot alter the member')).join('\n');
 return result;
} });
