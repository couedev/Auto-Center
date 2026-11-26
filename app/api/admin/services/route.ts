import { apiJson, getAdminContext } from "@/lib/supabase/admin";
import { catalogImagePath, isCatalogImageUrl } from "@/lib/supabase/catalog-images";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/app";

type PricingMode = "fixo" | "a_combinar" | "opcoes";
type OptionPricingMode = Exclude<PricingMode, "opcoes">;

type ServiceInput = {
  id?: unknown;
  name?: unknown;
  description?: unknown;
  pricingMode?: unknown;
  price?: unknown;
  durationMinutes?: unknown;
  imageUrl?: unknown;
  active?: unknown;
  options?: unknown;
  action?: unknown;
};

type OptionInput = {
  id: string | null;
  name: string;
  description: string;
  pricingMode: OptionPricingMode;
  price: number | null;
  durationMinutes: number;
  active: boolean;
};

type ServiceRow = {
  id: string;
  nome: string;
  descricao: string | null;
  preco: number | string | null;
  duracao_minutos: number | null;
  imagem_url: string | null;
  ativo: boolean;
  servico_pai_id: string | null;
  modelo_precificacao: PricingMode;
  ordem: number;
};
type AdminContext = Awaited<ReturnType<typeof getAdminContext>>;
type AdminSupabase = Extract<AdminContext, { ok: true }>["supabase"];

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validDuration(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 15 && value <= 480;
}

function validPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 9_999_999_999.99;
}

function toOption(option: ServiceRow) {
  return {
    id: option.id,
    name: option.nome,
    description: option.descricao ?? "",
    pricingMode: option.modelo_precificacao as OptionPricingMode,
    price: option.preco === null ? null : Number(option.preco),
    durationMinutes: Number(option.duracao_minutos),
    active: option.ativo,
    order: option.ordem,
  };
}

function toService(service: ServiceRow, options: ServiceRow[] = []) {
  return {
    id: service.id,
    name: service.nome,
    description: service.descricao ?? "",
    pricingMode: service.modelo_precificacao,
    price: service.preco === null ? null : Number(service.preco),
    durationMinutes: service.duracao_minutos === null ? null : Number(service.duracao_minutos),
    imageUrl: service.imagem_url,
    active: service.ativo,
    options: options.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt-BR")).map(toOption),
  };
}

function readService(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const body = payload as ServiceInput;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const pricingMode = (body.pricingMode ?? "fixo") as PricingMode;
  const imageUrl = body.imageUrl;

  if (
    name.length < 2 || name.length > 120 || description.length > 5000 ||
    !["fixo", "a_combinar", "opcoes"].includes(pricingMode) ||
    (imageUrl !== undefined && !isCatalogImageUrl(imageUrl, "servicos")) ||
    (body.active !== undefined && typeof body.active !== "boolean")
  ) return null;

  if (pricingMode === "fixo" && (!validPrice(body.price) || !validDuration(body.durationMinutes))) return null;
  if (pricingMode === "a_combinar" && !validDuration(body.durationMinutes)) return null;

  let options: OptionInput[] = [];
  if (pricingMode === "opcoes") {
    if (!Array.isArray(body.options) || body.options.length < 1 || body.options.length > 20) return null;
    options = [];
    const optionNames = new Set<string>();
    const optionIds = new Set<string>();
    for (const value of body.options) {
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      const option = value as Record<string, unknown>;
      const optionName = typeof option.name === "string" ? option.name.trim() : "";
      const optionDescription = typeof option.description === "string" ? option.description.trim() : "";
      const optionMode = option.pricingMode as OptionPricingMode;
      const optionId = option.id;
      const active = option.active === undefined ? true : option.active;
      if (
        optionName.length < 2 || optionName.length > 120 || optionDescription.length > 5000 ||
        !["fixo", "a_combinar"].includes(optionMode) ||
        (optionId !== undefined && optionId !== null && !validId(optionId)) ||
        (active !== true && active !== false) || !validDuration(option.durationMinutes) ||
        (optionMode === "fixo" && !validPrice(option.price))
      ) return null;
      const normalizedName = optionName.toLocaleLowerCase("pt-BR");
      if (optionNames.has(normalizedName) || (typeof optionId === "string" && optionIds.has(optionId))) return null;
      optionNames.add(normalizedName);
      if (typeof optionId === "string") optionIds.add(optionId);
      options.push({
        id: typeof optionId === "string" ? optionId : null,
        name: optionName,
        description: optionDescription,
        pricingMode: optionMode,
        price: optionMode === "fixo" ? option.price as number : null,
        durationMinutes: option.durationMinutes,
        active,
      });
    }
    if (!options.some((option) => option.active)) return null;
  }

  return {
    name,
    description: description || null,
    pricingMode,
    price: pricingMode === "fixo" ? body.price as number : null,
    durationMinutes: pricingMode === "opcoes" ? null : body.durationMinutes as number,
    imageUrl: imageUrl as string | null | undefined,
    active: body.active as boolean | undefined,
    options,
  };
}

async function loadServiceRows(supabase: AdminSupabase) {
  const { data, error } = await supabase
    .from("catalogo")
    .select("id,nome,descricao,preco,duracao_minutos,imagem_url,ativo,servico_pai_id,modelo_precificacao,ordem")
    .eq("tipo", "servico")
    .order("criado_em", { ascending: false });
  return { rows: (data ?? []) as ServiceRow[], error };
}

export async function GET() {
  const context = await getAdminContext();
  if (!context.ok) return context.response;

  try {
    const [catalogResult, settingsResult] = await Promise.all([
      loadServiceRows(context.supabase),
      context.supabase.from("configuracoes").select("nome_empresa").eq("id", 1).maybeSingle(),
    ]);
    if (catalogResult.error || settingsResult.error) {
      return apiJson({ message: "Não foi possível carregar os serviços." }, 503);
    }

    const children = catalogResult.rows.filter((row) => row.servico_pai_id !== null);
    const services = catalogResult.rows
      .filter((row) => row.servico_pai_id === null)
      .map((row) => toService(row, children.filter((child) => child.servico_pai_id === row.id)));

    return apiJson({ services, companyName: settingsResult.data?.nome_empresa ?? "Auto CT" });
  } catch {
    return apiJson({ message: "Não foi possível carregar os serviços." }, 503);
  }
}

export async function POST(request: Request) {
  const context = await getAdminContext();
  if (!context.ok) return context.response;

  let payload: unknown;
  try { payload = await request.json(); }
  catch { return apiJson({ message: "Confira os dados do serviço." }, 400); }

  const service = readService(payload);
  if (!service) return apiJson({ message: "Confira nome, preço, duração e opções do serviço." }, 400);

  try {
    const { data, error } = await context.supabase
      .from("catalogo")
      .insert({
        nome: service.name,
        tipo: "servico",
        descricao: service.description,
        preco: service.price,
        estoque: 0,
        duracao_minutos: service.durationMinutes,
        imagem_url: service.imageUrl ?? null,
        modelo_precificacao: service.pricingMode,
        ativo: true,
      })
      .select("id,nome,descricao,preco,duracao_minutos,imagem_url,ativo,servico_pai_id,modelo_precificacao,ordem")
      .single();

    if (error || !data) return apiJson({ message: "Não foi possível salvar o serviço." }, 503);
    const parent = data as ServiceRow;

    let savedOptions: ServiceRow[] = [];
    if (service.options.length) {
      const { data: optionsData, error: optionsError } = await context.supabase.from("catalogo").insert(service.options.map((option, order) => ({
        nome: option.name,
        tipo: "servico",
        descricao: option.description || null,
        servico_pai_id: parent.id,
        ordem: order,
        modelo_precificacao: option.pricingMode,
        preco: option.price,
        estoque: 0,
        duracao_minutos: option.durationMinutes,
        ativo: option.active,
      }))).select("id,nome,descricao,preco,duracao_minutos,imagem_url,ativo,servico_pai_id,modelo_precificacao,ordem");

      if (optionsError) {
        await context.supabase.from("catalogo").delete().eq("id", parent.id);
        return apiJson({ message: "Não foi possível salvar as opções do serviço." }, 503);
      }
      savedOptions = (optionsData ?? []) as ServiceRow[];
    }

    return apiJson({ service: toService(parent, savedOptions) }, 201);
  } catch {
    return apiJson({ message: "Não foi possível salvar o serviço." }, 503);
  }
}

export async function PATCH(request: Request) {
  const context = await getAdminContext();
  if (!context.ok) return context.response;

  let payload: unknown;
  try { payload = await request.json(); }
  catch { return apiJson({ message: "Confira os dados do serviço." }, 400); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return apiJson({ message: "Confira os dados do serviço." }, 400);
  }

  const body = payload as ServiceInput;
  if (!validId(body.id)) return apiJson({ message: "Serviço inválido." }, 400);
  const statusOnly = body.action === "status" && typeof body.active === "boolean";
  const service = statusOnly ? null : readService(payload);
  if (!statusOnly && !service) return apiJson({ message: "Confira nome, preço, duração e opções do serviço." }, 400);

  try {
    const { data: existingData, error: existingError } = await context.supabase
      .from("catalogo")
      .select("id,nome,descricao,preco,duracao_minutos,imagem_url,ativo,servico_pai_id,modelo_precificacao,ordem")
      .eq("id", body.id)
      .eq("tipo", "servico")
      .is("servico_pai_id", null)
      .maybeSingle();
    if (existingError) return apiJson({ message: "Não foi possível atualizar o serviço." }, 503);
    if (!existingData) return apiJson({ message: "Serviço não encontrado." }, 404);
    const existing = existingData as ServiceRow;

    const { rows: allRows, error: rowsError } = await loadServiceRows(context.supabase);
    if (rowsError) return apiJson({ message: "Não foi possível carregar as opções do serviço." }, 503);
    const existingOptions = allRows.filter((row) => row.servico_pai_id === existing.id);
    if (!statusOnly && service!.options.some((option) => option.id && !existingOptions.some((row) => row.id === option.id))) {
      return apiJson({ message: "Uma das opções enviadas não pertence a este serviço." }, 400);
    }

    if (statusOnly) {
      const { data, error } = await context.supabase.from("catalogo")
        .update({ ativo: body.active as boolean })
        .eq("id", existing.id)
        .select("id,nome,descricao,preco,duracao_minutos,imagem_url,ativo,servico_pai_id,modelo_precificacao,ordem")
        .single();
      if (error || !data) return apiJson({ message: "Não foi possível atualizar o serviço." }, 503);
      return apiJson({ service: toService(data as ServiceRow, existingOptions) });
    }

    if (existing.modelo_precificacao === "opcoes" && service!.pricingMode !== "opcoes") {
      return apiJson({ message: "Este serviço já possui opções. Edite ou desative as opções para manter o histórico dos agendamentos." }, 409);
    }

    const { data, error } = await context.supabase.from("catalogo")
      .update({
        nome: service!.name,
        descricao: service!.description,
        preco: service!.price,
        duracao_minutos: service!.durationMinutes,
        modelo_precificacao: service!.pricingMode,
        ...(service!.imageUrl === undefined ? {} : { imagem_url: service!.imageUrl }),
        ...(service!.active === undefined ? {} : { ativo: service!.active }),
      })
      .eq("id", existing.id)
      .select("id,nome,descricao,preco,duracao_minutos,imagem_url,ativo,servico_pai_id,modelo_precificacao,ordem")
      .single();
    if (error || !data) return apiJson({ message: "Não foi possível atualizar o serviço." }, 503);
    const updatedParent = data as ServiceRow;

    if (service!.pricingMode === "opcoes") {
      const submittedIds = new Set(service!.options.flatMap((option) => option.id ? [option.id] : []));
      const optionsToSave = service!.options.map((option, order) => ({
        ...(option.id ? { id: option.id } : {}),
        nome: option.name,
        tipo: "servico",
        descricao: option.description || null,
        servico_pai_id: existing.id,
        ordem: order,
        modelo_precificacao: option.pricingMode,
        preco: option.price,
        estoque: 0,
        duracao_minutos: option.durationMinutes,
        ativo: option.active,
      }));
      const omittedOptions = existingOptions.filter((option) => !submittedIds.has(option.id));
      const rowsToSave = [
        ...optionsToSave,
        ...omittedOptions.map((option) => ({
          id: option.id,
          nome: option.nome,
          tipo: "servico",
          descricao: option.descricao,
          servico_pai_id: existing.id,
          ordem: option.ordem,
          modelo_precificacao: option.modelo_precificacao,
          preco: option.preco,
          estoque: 0,
          duracao_minutos: option.duracao_minutos,
          ativo: false,
        })),
      ];
      const { error: optionsError } = await context.supabase.from("catalogo").upsert(rowsToSave, { onConflict: "id" });
      if (optionsError) {
        await context.supabase.from("catalogo").update({
          nome: existing.nome,
          descricao: existing.descricao,
          preco: existing.preco,
          duracao_minutos: existing.duracao_minutos,
          imagem_url: existing.imagem_url,
          ativo: existing.ativo,
          modelo_precificacao: existing.modelo_precificacao,
        }).eq("id", existing.id);
        return apiJson({ message: "Não foi possível salvar as opções do serviço." }, 503);
      }
    }

    const oldImagePath = catalogImagePath(existing.imagem_url, "servicos");
    if (oldImagePath && oldImagePath !== catalogImagePath(updatedParent.imagem_url, "servicos")) {
      try { await createPrivilegedSupabaseClient().storage.from("servicos").remove([oldImagePath]); } catch {}
    }

    const { rows } = await loadServiceRows(context.supabase);
    return apiJson({ service: toService(updatedParent, rows.filter((row) => row.servico_pai_id === existing.id)) });
  } catch {
    return apiJson({ message: "Não foi possível atualizar o serviço." }, 503);
  }
}
