const { describe, it } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T7 de la spec 004: Actuator como unica dependencia nueva (excepcion registrada
// en docs/constitution.md) y build-info para la fecha de build.
const pom = readFileSync(join(process.cwd(), 'pom.xml'), 'utf8');

function bloqueDeDependencia(artifactId) {
  const bloques = pom.match(/<dependency>[\s\S]*?<\/dependency>/g) || [];
  return bloques.find((bloque) => bloque.includes(`<artifactId>${artifactId}</artifactId>`));
}

describe('T7 - Actuator y build-info', () => {
  it('declara spring-boot-starter-actuator una sola vez', () => {
    const apariciones = pom.match(/<artifactId>spring-boot-starter-actuator<\/artifactId>/g) || [];
    assert.strictEqual(apariciones.length, 1, 'debe declarar Actuator exactamente una vez');
    assert.ok(bloqueDeDependencia('spring-boot-starter-actuator'), 'debe estar en <dependencies>');
  });

  it('deja que el BOM de Spring Boot fije la version de Actuator', () => {
    const bloque = bloqueDeDependencia('spring-boot-starter-actuator');
    assert.doesNotMatch(bloque, /<version>/, 'no debe fijar version a mano');
  });

  it('registra la excepcion a la constitucion en el propio pom', () => {
    const comentario = pom.indexOf('spec 004');
    const dependencia = pom.indexOf('<artifactId>spring-boot-starter-actuator</artifactId>');
    assert.ok(comentario !== -1, 'debe documentar la excepcion');
    assert.ok(comentario < dependencia, 'el comentario debe acompanar a la dependencia');
  });

  it('no agrega otras dependencias de monitoreo', () => {
    for (const artifactId of [
      'micrometer-registry-prometheus',
      'spring-boot-starter-actuator-test',
      'spring-boot-admin-starter-client',
    ]) {
      assert.strictEqual(
        bloqueDeDependencia(artifactId),
        undefined,
        `no debe agregar ${artifactId}`
      );
    }
  });

  it('genera build-info con spring-boot-maven-plugin', () => {
    const inicio = pom.indexOf('<artifactId>spring-boot-maven-plugin</artifactId>');
    assert.notStrictEqual(inicio, -1, 'debe existir el plugin de Spring Boot');
    const bloquePlugin = pom.slice(inicio, pom.indexOf('</plugin>', inicio));
    assert.match(bloquePlugin, /<goal>build-info<\/goal>/, 'debe ejecutar el goal build-info');
    assert.match(bloquePlugin, /<executions>/, 'build-info debe ir en executions');
  });
});

// T8 de la spec 004: exposicion cerrada y cuerpo minimo de health/info.
const applicationProperties = readFileSync(
  join(process.cwd(), 'src', 'main', 'resources', 'application.properties'),
  'utf8'
);

function propiedades(texto) {
  const mapa = {};
  for (const linea of texto.split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith('#') || limpia.startsWith('!') || limpia.startsWith('//')) {
      continue;
    }
    const separador = limpia.indexOf('=');
    if (separador === -1) continue;
    mapa[limpia.slice(0, separador).trim()] = limpia.slice(separador + 1).trim();
  }
  return mapa;
}

describe('T8 - exposicion cerrada y cuerpo minimo', () => {
  const props = propiedades(applicationProperties);

  it('expone solo health, info y metrics', () => {
    const expuestos = (props['management.endpoints.web.exposure.include'] || '')
      .split(',')
      .map((nombre) => nombre.trim())
      .filter(Boolean)
      .sort();
    assert.deepStrictEqual(expuestos, ['health', 'info', 'metrics']);
  });

  it('no expone endpoints sensibles ni el indice de Actuator', () => {
    const expuestos = (props['management.endpoints.web.exposure.include'] || '')
      .split(',')
      .map((nombre) => nombre.trim());
    for (const prohibido of ['*', 'env', 'beans', 'heapdump', 'threaddump', 'loggers', 'caches']) {
      assert.ok(!expuestos.includes(prohibido), `no debe exponer ${prohibido}`);
    }
  });

  it('desactiva el discovery para no publicar el indice', () => {
    assert.strictEqual(props['management.endpoints.web.discovery.enabled'], 'false');
  });

  it('health sin detalles ni componentes', () => {
    assert.strictEqual(props['management.endpoint.health.show-details'], 'never');
    assert.strictEqual(props['management.endpoint.health.show-components'], 'never');
  });

  it('desactiva los grupos de probes para que el cuerpo no traiga groups', () => {
    assert.strictEqual(props['management.endpoint.health.probes.enabled'], 'false');
  });

  it('info acotada: build si, env y git no', () => {
    assert.strictEqual(props['management.info.build.enabled'], 'true');
    assert.strictEqual(props['management.info.env.enabled'], 'false');
    assert.strictEqual(props['management.info.git.enabled'], 'false');
  });

  it('mantiene el nombre de la aplicacion acotado', () => {
    assert.strictEqual(props['spring.application.name'], 'api');
  });
});

describe('T10 - indicador de disco y Redis fuera del agregado', () => {
  const props = propiedades(applicationProperties);

  it('deshabilita el indicador de Redis para que nunca cambie el agregado', () => {
    assert.strictEqual(props['management.health.redis.enabled'], 'false');
  });
});
