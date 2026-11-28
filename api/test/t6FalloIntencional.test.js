const { describe, it } = require('node:test');
const assert = require('node:assert');

// Test TEMPORAL de la tarea T6: debe fallar a proposito para demostrar que el
// pipeline deja el check en rojo. Se elimina al cerrar la tarea; no forma parte
// de la suite definitiva.
describe('T6 - fallo intencional para verificar el CI', () => {
  it('falla a proposito', () => {
    assert.strictEqual(true, false, 'fallo intencional de T6');
  });
});
