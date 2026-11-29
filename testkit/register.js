// Loaded with `node --import` (see the npm scripts). Lets Node resolve the browser's absolute module
// URLs (for example "/shared/exposure.js") so the real front-end code can be imported by tests.
import { register } from 'node:module';

register('./loader.js', import.meta.url);
