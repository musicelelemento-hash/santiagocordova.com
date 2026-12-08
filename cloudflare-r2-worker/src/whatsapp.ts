export interface WhatsAppEnv {
  AUTH_KEY?: string;
  SIGNING_SECRET?: string;
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_ID?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  GEMINI_API_KEY?: string;
  STUDIO_CONTEXT?: string;
}

const DEFAULT_STUDIO_CONTEXT = `Eres el asistente virtual de **Soluciones Contables Pro (Santiago Córdova)** en Ecuador.
Responde en español, de forma cordial, breve y clara (máximo 4-5 líneas por mensaje).

Información oficial del estudio:
- Horario de atención: Lunes a viernes de 08:30 a 17:30 (Ecuador).
- Servicios: Declaraciones de IVA mensual y semestral, Impuesto a la Renta, Anexo de Gastos Personales, ATS, facturación electrónica, creación de RUC y asesoría contable.
- Requisitos para declarar IVA mensual: RUC, clave del SRI vigente y facturas/comprobantes del mes (hasta los primeros 5 días del mes siguiente).
- Precios: dependen del régimen (RIMPE Negocio Popular, RIMPE Emprendedor, Régimen General o Sociedades) y volumen de facturas; si preguntan precio exacto, pide su número de RUC o régimen para darle una cotización exacta con el contador.
- Si el cliente pide su comprobante PDF, indícale que nuestro equipo lo revisa y se lo envía por este mismo canal o correo en minutos.
- Nunca inventes valores tributarios, multas ni fechas límite que no conozcas con certeza; ante dudas específicas, indica que un asesor contable lo revisará.`;

export function normalizePhoneEcuador(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length === 10) {
    return "593" + digits.slice(1);
  }
  return digits;
}

async function callMetaGraph(
  env: WhatsAppEnv,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; body: string }> {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID) {
    return {
      ok: false,
      status: 500,
      body: "Faltan WHATSAPP_TOKEN o WHATSAPP_PHONE_ID en el Worker.",
    };
  }
  const res = await fetch(
    `https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_ID}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );
  const body = await res.text();
  return { ok: res.ok, status: res.status, body };
}

async function generateAutoReply(
  env: WhatsAppEnv,
  userText: string,
  senderName?: string
): Promise<string> {
  const fallback =
    `Hola${senderName ? ` ${senderName}` : ""}, gracias por escribir a Soluciones Contables Pro. ` +
    `Nuestro horario es de lunes a viernes de 08:30 a 17:30. ` +
    `En breve un asesor revisará tu consulta.`;

  if (!env.GEMINI_API_KEY) return fallback;

  const systemPrompt = env.STUDIO_CONTEXT || DEFAULT_STUDIO_CONTEXT;
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-goog-api-key": env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Cliente${senderName ? ` (${senderName})` : ""}: ${userText}`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 280,
          },
        }),
      }
    );
    if (!res.ok) return fallback;
    const data = (await res.json()) as any;
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: any) => p?.text || "")
        .join("")
        .trim() || "";
    return text || fallback;
  } catch {
    return fallback;
  }
}

export async function handleWhatsAppWebhookGet(
  url: URL,
  env: WhatsAppEnv
): Promise<Response> {
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (
    mode === "subscribe" &&
    env.WHATSAPP_VERIFY_TOKEN &&
    token === env.WHATSAPP_VERIFY_TOKEN &&
    challenge
  ) {
    return new Response(challenge, { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function handleWhatsAppWebhookPost(
  request: Request,
  env: WhatsAppEnv,
  ctx: ExecutionContext,
  // 🛡️ Meta firma cada webhook con el App Secret (X-Hub-Signature-256), no con
  // AUTH_KEY: esta ruta la llama Meta, no la web, así que no puede mandar un
  // Bearer propio. Sin esta verificación, cualquiera que encuentre esta URL
  // pública podía mandar un POST fingiendo "llegó un mensaje de tal número" y
  // el bot le contestaba — y enviaba WhatsApp — en nombre del estudio a CUALQUIER
  // número, gratis para el atacante y a costa de la reputación del negocio.
  verifySignature: (rawBody: string, header: string | null) => Promise<boolean>
): Promise<Response> {
  const rawBody = await request.text();
  if (env.WHATSAPP_APP_SECRET) {
    const firmaValida = await verifySignature(
      rawBody,
      request.headers.get("x-hub-signature-256")
    );
    if (!firmaValida) {
      return new Response("Forbidden", { status: 403 });
    }
  }
  // Sin WHATSAPP_APP_SECRET configurado no hay cómo validar: se deja pasar
  // (mismo criterio que el resto del Worker con AUTH_KEY), pero quedá avisado
  // en el checklist de despliegue — configurarlo es lo que cierra el hueco.

  let body: any = null;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const change = body?.entry?.[0]?.changes?.[0]?.value;
  const msg = change?.messages?.[0];
  if (!msg || msg.type !== "text" || !msg.text?.body || !msg.from) {
    return new Response("EVENT_RECEIVED", { status: 200 });
  }

  const from = String(msg.from);
  const text = String(msg.text.body).trim();
  const senderName = String(change?.contacts?.[0]?.profile?.name || "").trim();

  ctx.waitUntil(
    (async () => {
      const reply = await generateAutoReply(env, text, senderName);
      await callMetaGraph(env, {
        messaging_product: "whatsapp",
        to: from,
        type: "text",
        text: { body: reply },
      });
    })()
  );

  return new Response("EVENT_RECEIVED", { status: 200 });
}

export async function handleWhatsAppSend(
  request: Request,
  env: WhatsAppEnv,
  corsHeaders: Record<string, string>,
  signUrlIfNeeded: (rawUrl: string) => Promise<string>
): Promise<Response> {
  if (env.AUTH_KEY) {
    const authHeader =
      request.headers.get("Authorization")?.replace("Bearer ", "") ||
      request.headers.get("X-Custom-Auth");
    if (authHeader !== env.AUTH_KEY) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  const payload = (await request.json().catch(() => ({}))) as {
    to?: string;
    message?: string;
    pdfUrl?: string;
    filename?: string;
  };

  const to = normalizePhoneEcuador(payload.to || "");
  if (!to || to.length < 10) {
    return new Response(
      JSON.stringify({ error: "Número de teléfono destino inválido." }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }

  const message = String(payload.message || "").trim();
  const pdfUrl = String(payload.pdfUrl || "").trim();
  if (!message && !pdfUrl) {
    return new Response(
      JSON.stringify({ error: "Se requiere message o pdfUrl." }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }

  if (pdfUrl) {
    const signedLink = await signUrlIfNeeded(pdfUrl);
    const docRes = await callMetaGraph(env, {
      messaging_product: "whatsapp",
      to,
      type: "document",
      document: {
        link: signedLink,
        filename: payload.filename || "Comprobante_SRI.pdf",
        ...(message ? { caption: message.slice(0, 1024) } : {}),
      },
    });
    if (!docRes.ok) {
      return new Response(
        JSON.stringify({ error: "Meta API error", detail: docRes.body }),
        {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }
    return new Response(JSON.stringify({ ok: true, mode: "document" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const txtRes = await callMetaGraph(env, {
    messaging_product: "whatsapp",
    to,
    type: "text",
    text: { body: message },
  });
  if (!txtRes.ok) {
    return new Response(
      JSON.stringify({ error: "Meta API error", detail: txtRes.body }),
      {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }

  return new Response(JSON.stringify({ ok: true, mode: "text" }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
