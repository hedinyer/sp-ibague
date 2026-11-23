import { test, expect, type Page } from "@playwright/test";

const DRAFT_FORM = {
  nombre_completo: "Maria Fernanda Lopez Garcia",
  tipo_identificacion: "cc",
  numero_identificacion: "1234567890",
  fecha_nacimiento: "15/03/1990",
  celular: "3001234567",
  direccion: "Calle 10",
  barrio: "Centro",
  correo: "maria@test.co",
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

/** Indices con trabaja_empresa=true y soltero: empresa=9, ref1=11, ref2=12 */
async function seedHojaDraft(
  page: Page,
  form: typeof DRAFT_FORM,
  formStepIndex: number,
) {
  await page.goto("/hojadevida");
  await page.evaluate(
    ({ form, formStepIndex }) => {
      sessionStorage.setItem(
        "hojadevida-upload-folder",
        "pending/e2e-test-folder",
      );
      sessionStorage.setItem(
        "hojadevida-draft",
        JSON.stringify({
          uploadFolder: "pending/e2e-test-folder",
          resumeStep: "hoja",
          photoUrls: {
            documentFrontUrl: "https://example.com/front.jpg",
            documentBackUrl: "https://example.com/back.jpg",
            selfieUrl: "https://example.com/selfie.jpg",
          },
          form,
          formStepIndex,
        }),
      );
    },
    { form, formStepIndex },
  );
  await page.reload();
}

test.describe("resiliencia hoja de vida", () => {
  test("restaura borrador tras recargar", async ({ page }) => {
    await seedHojaDraft(page, DRAFT_FORM, 0);

    await expect(
      page.getByRole("heading", { name: "Tu nombre completo" }),
    ).toBeVisible();
    await expect(
      page.locator('input[autocomplete="name"]'),
    ).toHaveValue("Maria Fernanda Lopez Garcia");
  });

  test("exige jefe inmediato si trabaja en empresa", async ({ page }) => {
    await seedHojaDraft(
      page,
      { ...DRAFT_FORM, nombre_jefe: "", celular_jefe: "" },
      9,
    );

    await expect(
      page.getByRole("heading", { name: "Datos de tu trabajo" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Siguiente paso/i }).click();
    await expect(
      page.getByText("Escribe nombre y apellido de tu jefe inmediato."),
    ).toBeVisible();
  });

  test("bloquea referencia con el mismo celular del solicitante", async ({
    page,
  }) => {
    await seedHojaDraft(
      page,
      {
        ...DRAFT_FORM,
        referencias: [
          { nombre: "Ana Maria Gomez", celular: "3001234567" },
          { nombre: "Pedro Luis Diaz", celular: "3011111111" },
        ],
      },
      11,
    );

    await expect(
      page.getByRole("heading", { name: "Referencia personal 1" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Siguiente paso/i }).click();
    await expect(
      page.getByText(
        "El celular de la referencia no puede ser el mismo que el tuyo.",
      ),
    ).toBeVisible();
  });

  test("bloquea referencias personales con el mismo celular", async ({
    page,
  }) => {
    await seedHojaDraft(
      page,
      {
        ...DRAFT_FORM,
        referencias: [
          { nombre: "Ana Maria Gomez", celular: "3009876543" },
          { nombre: "Pedro Luis Diaz", celular: "3009876543" },
        ],
      },
      12,
    );

    await expect(
      page.getByRole("heading", { name: "Referencia personal 2" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Enviar mi solicitud/i }).click();
    await expect(
      page.getByText("Las dos referencias deben tener celulares diferentes."),
    ).toBeVisible();
  });

  test("avanza el paso laboral con empresa y jefe válidos", async ({ page }) => {
    await seedHojaDraft(page, DRAFT_FORM, 9);

    await expect(
      page.getByRole("heading", { name: "Datos de tu trabajo" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Siguiente paso/i }).click();
    await expect(
      page.getByRole("heading", { name: "Estado civil" }),
    ).toBeVisible();
  });

  test("muestra error de conexión y conserva borrador al fallar envío", async ({
    page,
  }) => {
    let postCount = 0;
    await page.route("**/*", async (route) => {
      const req = route.request();
      if (req.method() === "POST" && req.url().includes("hojadevida")) {
        postCount++;
        if (postCount <= 3) {
          await route.abort("failed");
          return;
        }
      }
      await route.continue();
    });

    await page.goto("/hojadevida");
    await page.evaluate(
      ({ form }) => {
        sessionStorage.setItem(
          "hojadevida-upload-folder",
          "pending/e2e-submit-test",
        );
        sessionStorage.setItem(
          "hojadevida-draft",
          JSON.stringify({
            uploadFolder: "pending/e2e-submit-test",
            resumeStep: "hoja",
            photoUrls: {
              documentFrontUrl: "https://example.com/front.jpg",
              documentBackUrl: "https://example.com/back.jpg",
              selfieUrl: "https://example.com/selfie.jpg",
            },
            form,
            formStepIndex: 12,
          }),
        );
      },
      { form: DRAFT_FORM },
    );

    await page.reload();
    await page.getByRole("button", { name: /Enviar mi solicitud/i }).click();

    await expect(
      page.getByText(/Sin conexión estable|Tus datos están guardados/i),
    ).toBeVisible({ timeout: 20_000 });

    const draft = await page.evaluate(() =>
      sessionStorage.getItem("hojadevida-draft"),
    );
    expect(draft).toContain("Maria Fernanda Lopez Garcia");
  });
});
