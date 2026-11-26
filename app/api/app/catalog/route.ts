import { apiJson } from "@/lib/supabase/admin";
import { DEFAULT_TIME_ZONE, isValidTimeZone } from "@/lib/app/time";
import { createPublicSupabaseClient } from "@/lib/supabase/app";

export async function GET() {
  try {
    const supabase = createPublicSupabaseClient();
    const [{ data: catalog, error: catalogError }, { data: settings, error: settingsError }] = await Promise.all([
      supabase
        .from("catalogo")
        .select("id,nome,descricao,preco,duracao_minutos,imagem_url,servico_pai_id,modelo_precificacao,ordem,ativo")
        .eq("tipo", "servico")
        .eq("ativo", true)
        .order("ordem", { ascending: true })
        .order("nome", { ascending: true }),
      supabase.rpc("configuracao_publica"),
    ]);

    if (catalogError || settingsError) {
      return apiJson({ message: "Não foi possível carregar os dados do aplicativo." }, 503);
    }

    const config = settings && typeof settings === "object" ? settings as Record<string, unknown> : {};
    const serviceRows = catalog ?? [];
    const optionRows = serviceRows.filter((item) => item.servico_pai_id !== null);
    const services = serviceRows
      .filter((item) => item.servico_pai_id === null)
      .map((item) => ({
        id: item.id,
        name: item.nome,
        description: item.descricao ?? "",
        pricingMode: item.modelo_precificacao,
        price: item.preco === null ? null : Number(item.preco),
        durationMinutes: item.duracao_minutos === null ? null : Number(item.duracao_minutos),
        imageUrl: item.imagem_url,
        options: optionRows
          .filter((option) => option.servico_pai_id === item.id)
          .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt-BR"))
          .map((option) => ({
            id: option.id,
            name: option.nome,
            description: option.descricao ?? "",
            pricingMode: option.modelo_precificacao,
            price: option.preco === null ? null : Number(option.preco),
            durationMinutes: Number(option.duracao_minutos),
            imageUrl: option.imagem_url,
            active: option.ativo,
            order: option.ordem,
          })),
      }))
      .filter((item) =>
        typeof item.id === "string" && typeof item.name === "string" &&
        (item.pricingMode !== "opcoes" || item.options.length > 0),
      );

    return apiJson({
      services,
      config: {
        name: typeof config.nome_empresa === "string" ? config.nome_empresa : "Auto CT",
        logoUrl: typeof config.logo_url === "string" ? config.logo_url : null,
        timezone: isValidTimeZone(config.fuso_horario) ? config.fuso_horario : DEFAULT_TIME_ZONE,
        whatsappEnabled: config.whatsapp_ativo === true,
        whatsappNumber: typeof config.whatsapp_numero === "string" ? config.whatsapp_numero : null,
      },
    });
  } catch {
    return apiJson({ message: "A conexão com o Supabase não está configurada." }, 503);
  }
}
