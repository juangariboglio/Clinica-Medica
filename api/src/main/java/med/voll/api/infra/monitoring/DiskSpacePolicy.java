package med.voll.api.infra.monitoring;

import java.math.BigInteger;

// T9 de la spec 004 (RF-10). Funcion pura del umbral de disco: decide si el
// espacio libre alcanza el porcentaje minimo. La comparacion es entera y usa
// BigInteger para que un volumen grande no desborde al multiplicar por 100.
public final class DiskSpacePolicy {

    private DiskSpacePolicy() {
    }

    // El borde exacto cumple: libre = 10 % de total con minimo 10 devuelve true.
    public static boolean hayEspacioSuficiente(long totalBytes, long libreBytes, int minimoPorcentaje) {
        if (totalBytes <= 0 || libreBytes < 0) {
            return false;
        }
        BigInteger libre = BigInteger.valueOf(libreBytes).multiply(BigInteger.valueOf(100));
        BigInteger requerido = BigInteger.valueOf(totalBytes).multiply(BigInteger.valueOf(minimoPorcentaje));
        return libre.compareTo(requerido) >= 0;
    }
}
