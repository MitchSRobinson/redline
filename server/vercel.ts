import { server } from './handler.ts';
import { listener } from './node.ts';
import { storeFrom } from './store.ts';

/**
 * What tools/deploy makes the function on Vercel from. A function that takes Node's request and response is what its
 * launcher has always understood. It also takes `{ fetch }` and GET, POST, ..., but wraps those much as node.ts does.
 */
export default listener(server(storeFrom(process.env)));
