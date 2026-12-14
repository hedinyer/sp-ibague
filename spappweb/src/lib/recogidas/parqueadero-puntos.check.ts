import assert from "node:assert/strict";
import {
  optionsParqueaderosAgrupados,
  bloquesParqueaderosPorCiudad,
  ciudadParqueadero,
} from "./parqueadero-puntos.ts";

const puntos = [
  { id: 7, nombre: "Bodega", slug: "bodega" },
  { id: 2, nombre: "Calle 80", slug: "calle-80" },
  { id: 11, nombre: "Chía", slug: "chia" },
  { id: 1, nombre: "Bera Girardot", slug: "bera-girardot" },
  { id: 12, nombre: "Girardot SG", slug: "girardot-sg" },
  { id: 5, nombre: "Bera Ibagué", slug: "bera-ibague" },
  { id: 6, nombre: "Parqueadero particular", slug: "parqueadero-particular" },
  { id: 3, nombre: "Venecia Bog", slug: "venecia-bog" },
  { id: 4, nombre: "Av Boyacá", slug: "av-boyaca" },
  { id: 7, nombre: "Soluciones Pinilla Bucaramanga", slug: "soluciones-pinilla" },
  { id: 6, nombre: "Bera Bucaramanga", slug: "bera-bucaramanga" },
  { id: 10, nombre: "Lavadero", slug: "lavadero" },
];

assert.equal(ciudadParqueadero("bodega"), "Bucaramanga");
assert.equal(ciudadParqueadero("calle-80"), "Bogotá");
assert.equal(ciudadParqueadero("bogota-calle-80"), "Bogotá");
assert.equal(ciudadParqueadero("chia"), "Chía");
assert.equal(ciudadParqueadero("bera-girardot"), "Girardot");
assert.equal(ciudadParqueadero("bera-ibague"), "Ibagué");
assert.equal(ciudadParqueadero("parqueadero-particular"), "Otros");

const origen = optionsParqueaderosAgrupados(puntos);
assert.deepEqual(
  origen.map((o) => o.label),
  [
    "Bera Bucaramanga",
    "Bodega",
    "Lavadero",
    "Soluciones Pinilla Bucaramanga",
    "Av Boyacá",
    "Calle 80",
    "Venecia Bog",
    "Chía",
    "Bera Girardot",
    "Girardot SG",
    "Bera Ibagué",
    "Parqueadero particular",
  ],
);
assert.equal(origen[0]?.group, "Bucaramanga");
assert.equal(origen[4]?.group, "Bogotá");
assert.equal(origen.at(-1)?.group, "Otros");

const bloques = bloquesParqueaderosPorCiudad(puntos);
assert.deepEqual(
  bloques.map((b) => b.ciudad),
  ["Bucaramanga", "Bogotá", "Chía", "Girardot", "Ibagué", "Otros"],
);
assert.deepEqual(
  bloques[0]?.options.map((o) => o.label),
  [
    "Bera Bucaramanga",
    "Bodega",
    "Lavadero",
    "Soluciones Pinilla Bucaramanga",
  ],
);

const destino = bloquesParqueaderosPorCiudad(puntos, { excludeId: "7" });
assert.ok(!destino.flatMap((b) => b.options).some((o) => o.value === "7"));
assert.ok(destino.flatMap((b) => b.options).some((o) => o.value === "2"));

console.log("parqueadero-puntos.check.ts: ok");
