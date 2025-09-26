import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import terser from '@rollup/plugin-terser';

export default {
  input: 'src/json-editor.js',
  output: {
    file: 'dist/json-editor.js',
    format: 'umd',
    name: 'JSONEditor'
  },
  plugins: [
    resolve(),
    commonjs(),
    terser()
  ]
};
