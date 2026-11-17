package med.voll.api.medico;

// CACHE DEL CATALOGO DE MEDICOS (RF-1, RF-2): lectura desde la cache cuando hay
// copia vigente y escritura de copia en el primer miss; cada escritura de datos
// invalida el prefijo "medicos" ANTES de responder. Sin servidor Redis: el
// CacheGateway se simula (degradado = todo null). ObjectMapper REAL porque la
// serializacion de las copias es parte del comportamiento testeado.
import tools.jackson.databind.json.JsonMapper;
import med.voll.api.Especialidad;
import med.voll.api.dto.DTODireccion;
import med.voll.api.infra.auditoria.AuditoriaService;
import med.voll.api.infra.cache.CacheGateway;
import med.voll.api.infra.cache.ClavesCache;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class MedicoServiceTest {

    private final MedicoRepository medicoRepository = mock(MedicoRepository.class);
    private final CacheGateway cache = mock(CacheGateway.class);
    private final AuditoriaService auditoria = mock(AuditoriaService.class);
    private final JsonMapper json = JsonMapper.builder().build();
    private final MedicoService servicio = new MedicoService(medicoRepository, cache, auditoria, json);

    private final DTODireccion direccion = new DTODireccion("calle 1", "centro", "ciudad", "123", "A");
    private final Medico medico = new Medico(new DTORegistroMedico(
            "Ana", "ana@vof.com", "123456", "12.345.678", Especialidad.CARDIOLOGIA, direccion));

    // ---- RF-1: listado de medicos ----

    @Test
    @DisplayName("listado SIN copia en cache: lee la BD y guarda la copia con TTL 600 (RF-1, RF-10)")
    void listadoMiss() {
        when(cache.obtener(ClavesCache.listadoMedicos())).thenReturn(null);
        Pageable porDefecto = PageRequest.of(0, 50);
        when(medicoRepository.findByActivoTrue(porDefecto))
                .thenReturn(new PageImpl<>(List.of(medico), porDefecto, 1));

        Page<DTOListadoMedico> pagina = servicio.listar(porDefecto);

        assertEquals(1, pagina.getContent().size());
        assertEquals("Ana", pagina.getContent().get(0).nombre());

        ArgumentCaptor<String> valor = ArgumentCaptor.forClass(String.class);
        verify(cache).guardar(eq(ClavesCache.listadoMedicos()), valor.capture(), eq(600L));
        // la copia debe ser JSON legible de nuevo
        List<DTOListadoMedico> copia = List.of();
        try {
            var arbol = json.readTree(valor.getValue());
            assertEquals(1, arbol.get("contenido").size());
            assertEquals("Ana", arbol.get("contenido").get(0).get("nombre").asText());
        } catch (Exception e) {
            throw new AssertionError("la copia en cache no es JSON valido", e);
        }
    }

    @Test
    @DisplayName("listado CON copia vigente: sirve desde cache y NO toca la BD (RF-1)")
    void listadoHit() throws Exception {
        var payload = """
                {"contenido":[{"id":1,"nombre":"Ana","especialidad":"CARDIOLOGIA","dni":"12.345.678","email":"ana@vof.com"}],
                 "total":1}
                """;
        when(cache.obtener(ClavesCache.listadoMedicos())).thenReturn(payload);

        Pageable porDefecto = PageRequest.of(0, 50);
        Page<DTOListadoMedico> pagina = servicio.listar(porDefecto);

        assertEquals("Ana", pagina.getContent().get(0).nombre());
        assertEquals(1, pagina.getTotalElements());
        verify(medicoRepository, never()).findByActivoTrue(any(Pageable.class));
    }

    @Test
    @DisplayName("listado con la CACHE DEGRADADA: lee de la BD, sin errores (RF-3)")
    void listadoDegradado() {
        when(cache.estaDisponible()).thenReturn(false);
        Pageable porDefecto = PageRequest.of(0, 50);
        when(medicoRepository.findByActivoTrue(porDefecto))
                .thenReturn(new PageImpl<>(List.of(medico), porDefecto, 1));

        assertEquals(1, servicio.listar(porDefecto).getContent().size());
        verify(medicoRepository).findByActivoTrue(porDefecto);
    }

    @Test
    @DisplayName("listado con paginacion NO por defecto: no se cachea (la clave seria otra)")
    void listadoOtraPaginacion() {
        Pageable otra = PageRequest.of(2, 10, Sort.by("nombre"));
        when(medicoRepository.findByActivoTrue(otra))
                .thenReturn(new PageImpl<>(List.of(medico), otra, 1));

        servicio.listar(otra);

        verify(medicoRepository).findByActivoTrue(otra);
        verify(cache, never()).obtener(any(String.class));
        verify(cache, never()).guardar(any(String.class), any(String.class), anyLong());
    }

    // ---- RF-1: detalle de un medico ----

    @Test
    @DisplayName("detalle SIN copia: lee la BD y guarda la copia (RF-1)")
    void detalleMiss() {
        when(cache.obtener(ClavesCache.detalleMedico(1L))).thenReturn(null);
        when(medicoRepository.getReferenceById(1L)).thenReturn(medico);

        DTORespuestaMedico dto = servicio.detalle(1L);

        assertEquals("Ana", dto.nombre());
        verify(cache).guardar(eq(ClavesCache.detalleMedico(1L)), any(String.class), eq(600L));
    }

    @Test
    @DisplayName("detalle CON copia vigente: sirve desde cache y NO toca la BD (RF-1)")
    void detalleHit() throws Exception {
        var payload = json.writeValueAsString(new DTORespuestaMedico(1L, "Ana", "CARDIOLOGIA",
                "ana@vof.com", "123456", "12.345.678", direccion));
        when(cache.obtener(ClavesCache.detalleMedico(1L))).thenReturn(payload);

        assertEquals("Ana", servicio.detalle(1L).nombre());
        verify(medicoRepository, never()).getReferenceById(anyLong());
    }

    // ---- RF-2: invalidacion en cada escritura ----

    @Test
    @DisplayName("registrar un medico invalida el prefijo 'medicos' (RF-2)")
    void registrarInvalida() {
        when(medicoRepository.save(any(Medico.class))).thenReturn(medico);

        servicio.registrar(new DTORegistroMedico("Ana", "ana@vof.com", "123456", "12.345.678",
                Especialidad.CARDIOLOGIA, direccion));

        verify(cache).invalidarPrefijo("medicos");
        verify(cache).invalidarPrefijo("disponibilidad");
        verify(auditoria).registrar(eq("CREAR"), eq("MEDICO"), any(), eq("Ana"));
    }

    @Test
    @DisplayName("actualizar un medico invalida el prefijo 'medicos' (RF-2)")
    void actualizarInvalida() {
        when(medicoRepository.getReferenceById(1L)).thenReturn(medico);

        servicio.actualizar(new DTOActualizarMedico(1L, "Ana editada", null, "999999",
                null, null, direccion));

        verify(cache).invalidarPrefijo("medicos");
        verify(cache).invalidarPrefijo("disponibilidad");
        verify(auditoria).registrar(eq("ACTUALIZAR"), eq("MEDICO"), any(), any());
    }

    @Test
    @DisplayName("eliminar (baja logica) un medico invalida el prefijo 'medicos' (RF-2)")
    void eliminarInvalida() {
        when(medicoRepository.getReferenceById(1L)).thenReturn(medico);

        servicio.eliminar(1L);

        verify(cache).invalidarPrefijo("medicos");
        verify(cache).invalidarPrefijo("disponibilidad");
        verify(auditoria).registrar(eq("ELIMINAR"), eq("MEDICO"), any(), any());
    }

    @Test
    @DisplayName("de modo degradado la escritura sigue funcionando igual (RF-3)")
    void escrituraDegradada() {
        when(cache.estaDisponible()).thenReturn(false);
        when(medicoRepository.save(any(Medico.class))).thenReturn(medico);

        servicio.registrar(new DTORegistroMedico("Ana", "ana@vof.com", "123456", "12.345.678",
                Especialidad.CARDIOLOGIA, direccion));

        verify(medicoRepository).save(any(Medico.class));
        verify(cache).invalidarPrefijo("medicos"); // el gateway degradado la descarta en silencio
    }
}
