import { CarFront, Sparkles, Truck } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type PricingMode = "fixo" | "a_combinar" | "opcoes";
export type OptionPricingMode = Exclude<PricingMode, "opcoes">;

export type ServiceOption = {
  id: string;
  name: string;
  description: string;
  pricingMode: OptionPricingMode;
  price: number | null;
  durationMinutes: number;
  imageUrl: string | null;
  active: boolean;
  order: number;
};

export type Service = {
  id: string;
  name: string;
  description: string;
  pricingMode: PricingMode;
  price: number | null;
  durationMinutes: number | null;
  imageUrl: string | null;
  options: ServiceOption[];
  Icon: LucideIcon;
  tone: string;
  parentName?: string;
};

type CatalogService = {
  id: unknown;
  name: unknown;
  description: unknown;
  pricingMode: unknown;
  price: unknown;
  durationMinutes: unknown;
  imageUrl: unknown;
  options: unknown;
};

function getOption(value: unknown): ServiceOption | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const pricingMode = item.pricingMode === "a_combinar" ? "a_combinar" : item.pricingMode === "fixo" ? "fixo" : null;
  if (
    typeof item.id !== "string" || typeof item.name !== "string" || !pricingMode ||
    typeof item.durationMinutes !== "number" ||
    (pricingMode === "fixo" && typeof item.price !== "number")
  ) return null;
  return {
    id: item.id,
    name: item.name,
    description: typeof item.description === "string" ? item.description : "",
    pricingMode,
    price: pricingMode === "a_combinar" ? null : item.price as number,
    durationMinutes: item.durationMinutes,
    imageUrl: typeof item.imageUrl === "string" ? item.imageUrl : null,
    active: item.active !== false,
    order: typeof item.order === "number" ? item.order : 0,
  };
}

export function getServiceAppearance(name: string): Pick<Service, "Icon" | "tone"> {
  const normalized = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  if (normalized.includes("carreta")) return { Icon: Truck, tone: "trailer" };
  if (normalized.includes("caminhao") || normalized.includes("caminhonete") || normalized.includes("truck")) {
    return { Icon: Truck, tone: "truck" };
  }
  if (normalized.includes("intern") || normalized.includes("higien")) return { Icon: CarFront, tone: "interior" };
  if (normalized.includes("carro") || normalized.includes("automovel")) return { Icon: CarFront, tone: "car" };
  if (normalized.includes("lavagem") || normalized.includes("limpeza") || normalized.includes("polimento")) {
    return { Icon: Sparkles, tone: "wash" };
  }

  return { Icon: Sparkles, tone: "wash" };
}

export function mapCatalogService(value: unknown): Service | null {
  if (!value || typeof value !== "object") return null;

  const item = value as CatalogService;
  const pricingMode: PricingMode = item.pricingMode === "a_combinar" || item.pricingMode === "opcoes"
    ? item.pricingMode
    : "fixo";
  const options = Array.isArray(item.options) ? item.options.map(getOption).filter((option): option is ServiceOption => option !== null) : [];
  if (typeof item.id !== "string" || typeof item.name !== "string") return null;
  if (pricingMode === "fixo" && (typeof item.price !== "number" || typeof item.durationMinutes !== "number")) return null;
  if (pricingMode === "a_combinar" && typeof item.durationMinutes !== "number") return null;

  return {
    id: item.id,
    name: item.name,
    description: typeof item.description === "string" ? item.description : "",
    pricingMode,
    price: pricingMode === "a_combinar" || pricingMode === "opcoes" ? null : item.price as number,
    durationMinutes: pricingMode === "opcoes" ? null : item.durationMinutes as number,
    imageUrl: typeof item.imageUrl === "string" ? item.imageUrl : null,
    options,
    ...getServiceAppearance(item.name),
  };
}

export function formatPrice(price: number | null) {
  if (price === null) return "Valor a combinar";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(price);
}

export function formatServicePrice(service: Service) {
  if (service.pricingMode === "a_combinar") return "Valor a combinar";
  if (service.pricingMode === "opcoes") {
    const fixedPrices = service.options
      .filter((option) => option.active && option.pricingMode === "fixo" && option.price !== null)
      .map((option) => option.price as number);
    return fixedPrices.length ? `A partir de ${formatPrice(Math.min(...fixedPrices))}` : "Escolha uma opção";
  }
  return formatPrice(service.price);
}

export function resolveBookingService(services: Service[], selectedId: string | null) {
  if (!selectedId) return null;
  const direct = services.find((service) => service.id === selectedId);
  if (direct) return direct.pricingMode === "opcoes" ? null : direct;

  for (const parent of services) {
    const option = parent.options.find((candidate) => candidate.id === selectedId && candidate.active);
    if (!option) continue;
    return {
      id: option.id,
      name: option.name,
      parentName: parent.name,
      description: option.description || parent.description,
      pricingMode: option.pricingMode,
      price: option.price,
      durationMinutes: option.durationMinutes,
      imageUrl: option.imageUrl || parent.imageUrl,
      options: [],
      ...getServiceAppearance(parent.name),
    } satisfies Service;
  }

  return null;
}
