import assert from "node:assert";
import {
  buildDireccionNotificaciones,
  emptyHojaVidaForm,
  hojaVidaFormSchema,
  hojaVidaFormToJson,
  parseHojaVidaForm,
  patchContratoDataFromHoja,
  type HojaVidaFormData,
} from "./hoja-vida-schema.ts";
import {
  blocksNewDocumentSubmission,
  formatBirthDateInput,
  isFullName,
  isHojaVidaComplete,
  jefeCelularConflict,
  referenciaCelularConflict,
  samePhone,
} from "./hoja-vida-validation.ts";

const base: HojaVidaFormData = {
  nombre_completo: "Juan Perez Lopez",
  tipo_identificacion: "cc",
  numero_identificacion: "1234567890",
  fecha_nacimiento: "01/01/1990",
  celular: "3001234567",
  direccion: "Calle 1",
  barrio: "Centro",
  correo: "a@b.co",
  trabaja_empresa: true,
  nombre_empresa: "Empresa SA",
  telefono_empresa: "",
  direccion_empresa: "",
  nombre_jefe: "Carlos Andres Ruiz",
  celular_jefe: "3105556677",
  independiente: null,
  habilidad: "",
  estado_civil: "soltero",
  nombre_conyuge: "",
  celular_conyuge: "",
  referencias: [
    { nombre: "Ana Maria Gomez", celular: "3009876543" },
    { nombre: "Pedro Luis Diaz", celular: "3011111111" },
  ],
};

assert.strictEqual(isFullName("Juan Perez"), true);
assert.strictEqual(isFullName("Juan"), false);
assert.strictEqual(formatBirthDateInput("15031990"), "15/03/1990");
assert.strictEqual(isHojaVidaComplete(base), true);

assert.strictEqual(
  isHojaVidaComplete({ ...base, trabaja_empresa: false, habilidad: "" }),
  false,
);
assert.strictEqual(
  isHojaVidaComplete({
    ...base,
    trabaja_empresa: false,
    independiente: true,
    nombre_empresa: "",
    nombre_jefe: "",
    celular_jefe: "",
  }),
  true,
);
assert.strictEqual(
  isHojaVidaComplete({ ...base, nombre_jefe: "", celular_jefe: "" }),
  false,
);
assert.strictEqual(
  isHojaVidaComplete({ ...base, nombre_jefe: "Carlos", celular_jefe: "3105556677" }),
  false,
);
assert.strictEqual(
  isHojaVidaComplete({
    ...base,
    referencias: [
      { nombre: "Ana Maria Gomez", celular: "3001234567" },
      { nombre: "Pedro Luis Diaz", celular: "3011111111" },
    ],
  }),
  false,
);
assert.strictEqual(
  isHojaVidaComplete({
    ...base,
    referencias: [
      { nombre: "Ana Maria Gomez", celular: "3009876543" },
      { nombre: "Pedro Luis Diaz", celular: "3009876543" },
    ],
  }),
  false,
);
assert.strictEqual(
  isHojaVidaComplete({
    ...base,
    referencias: [
      { nombre: "Ana Maria Gomez", celular: "3105556677" },
      { nombre: "Pedro Luis Diaz", celular: "3011111111" },
    ],
  }),
  false,
);
assert.strictEqual(
  isHojaVidaComplete({ ...base, celular_jefe: "3001234567" }),
  false,
);

assert.strictEqual(samePhone("3001234567", "3001234567"), true);
assert.strictEqual(samePhone("3001234567", "573001234567"), true);
assert.strictEqual(samePhone("300-123-4567", "3001234567"), true);
assert.strictEqual(samePhone("3001234567", "3011111111"), false);
assert.strictEqual(samePhone("123", "123"), false);

assert.strictEqual(
  referenciaCelularConflict(
    {
      ...base,
      referencias: [
        { nombre: "Ana Maria Gomez", celular: "3001234567" },
        { nombre: "Pedro Luis Diaz", celular: "3011111111" },
      ],
    },
    0,
  ),
  "El celular de la referencia no puede ser el mismo que el tuyo.",
);
assert.strictEqual(
  referenciaCelularConflict(
    {
      ...base,
      referencias: [
        { nombre: "Ana Maria Gomez", celular: "3009876543" },
        { nombre: "Pedro Luis Diaz", celular: "3009876543" },
      ],
    },
    1,
  ),
  "Las dos referencias deben tener celulares diferentes.",
);
assert.strictEqual(
  referenciaCelularConflict(
    {
      ...base,
      referencias: [
        { nombre: "Ana Maria Gomez", celular: "3105556677" },
        { nombre: "Pedro Luis Diaz", celular: "3011111111" },
      ],
    },
    0,
  ),
  "El celular de la referencia no puede ser el mismo que el del jefe.",
);
assert.strictEqual(referenciaCelularConflict(base, 0), null);
assert.strictEqual(referenciaCelularConflict(base, 1), null);

assert.strictEqual(
  jefeCelularConflict({ ...base, celular_jefe: "3001234567" }),
  "El celular del jefe no puede ser el mismo que el tuyo.",
);
assert.strictEqual(
  jefeCelularConflict({ ...base, celular_jefe: "3009876543" }),
  "El celular del jefe no puede repetir el de una referencia personal.",
);
assert.strictEqual(jefeCelularConflict(base), null);

const parsedLegacy = parseHojaVidaForm({
  nombre_completo: "Legacy User Test",
  tipo_identificacion: "cc",
  numero_identificacion: "1",
  fecha_nacimiento: "01/01/1990",
  celular: "3000000000",
  direccion: "Calle",
  barrio: "Barrio",
  correo: "l@t.co",
  trabaja_empresa: true,
  nombre_empresa: "Acme",
  telefono_empresa: "601",
  direccion_empresa: "",
  independiente: null,
  habilidad: "",
  estado_civil: "soltero",
  nombre_conyuge: "",
  celular_conyuge: "",
  referencias: [
    { nombre: "Ana Maria Gomez", celular: "3009876543" },
    { nombre: "Pedro Luis Diaz", celular: "3011111111" },
  ],
});
assert.strictEqual(parsedLegacy.nombre_jefe, "");
assert.strictEqual(parsedLegacy.celular_jefe, "");
assert.strictEqual(isHojaVidaComplete(parsedLegacy), false);

const roundTrip = parseHojaVidaForm(hojaVidaFormToJson(base));
assert.deepStrictEqual(roundTrip, base);
assert.strictEqual(isHojaVidaComplete(roundTrip), true);

const zodOk = hojaVidaFormSchema.safeParse(base);
assert.strictEqual(zodOk.success, true);
const zodEmpty = hojaVidaFormSchema.safeParse(emptyHojaVidaForm());
assert.strictEqual(zodEmpty.success, true);
assert.ok("nombre_jefe" in emptyHojaVidaForm());
assert.ok("celular_jefe" in emptyHojaVidaForm());

assert.strictEqual(
  blocksNewDocumentSubmission({ estado_solicitud: "pendiente", betado: false }),
  "Ya tienes una solicitud en proceso.",
);
assert.strictEqual(blocksNewDocumentSubmission(null), null);

assert.strictEqual(
  buildDireccionNotificaciones(base),
  "Calle 1, barrio Centro",
);
const patched = patchContratoDataFromHoja(
  { moto_placa: "ABC123", nombre_contratante: "Viejo" },
  base,
);
assert.strictEqual(patched.nombre_contratante, "Juan Perez Lopez");
assert.strictEqual(patched.cedula_contratante, "1234567890");
assert.strictEqual(patched.tipo_documento_contratante, "cc");
assert.strictEqual(patched.direccion_notificaciones, "Calle 1, barrio Centro");
assert.strictEqual(patched.moto_placa, "ABC123");

console.log("hoja-vida.check OK");
