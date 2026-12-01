// Bundles the Raydium SDK and web3.js for the browser. Rerun after changing their versions.
import { build } from 'esbuild';
await build({
  entryPoints: ['vendor-src/launch-entry.js'], outfile: 'site/js/vendor/launch.js',
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'eof',
  inject: ['vendor-src/shim.js'], define: { global: 'globalThis' }, logLevel: 'info'
});
