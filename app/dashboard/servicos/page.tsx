"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  Building2, CalendarClock, CheckCircle2, Clock3, House, Package, Pencil,
  Plus, Search, Settings, ToggleLeft, ToggleRight, Trash2, Wrench, X,
} from "lucide-react";
import chrome from "../dashboard.module.css";
import DashboardActions from "../dashboard-actions";
import CatalogImageField from "../catalog-image-field";
import styles from "./services.module.css";

type PricingMode = "fixo" | "a_combinar" | "opcoes";
type OptionPricingMode = Exclude<PricingMode, "opcoes">;

type ServiceOption = {
  id: string;
  name: string;
  description: string;
  pricingMode: OptionPricingMode;
  price: number | null;
  durationMinutes: number;
  active: boolean;
  order: number;
};

type Service = {
  id: string;
  name: string;
  description: string;
  pricingMode: PricingMode;
  price: number | null;
  durationMinutes: number | null;
  imageUrl: string | null;
  active: boolean;
  options: ServiceOption[];
};
type ServiceFilter = "all" | "active" | "inactive";
type DraftOption = Omit<ServiceOption, "id" | "order"> & { id: string | null };
type Draft = Omit<Service, "id" | "active" | "options"> & { options: DraftOption[] };

const emptyDraft: Draft = { name: "", description: "", pricingMode: "fixo", price: 0, durationMinutes: 60, imageUrl: null, options: [] };
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function blankOption(): DraftOption {
  return { id: null, name: "", description: "", pricingMode: "fixo", price: 0, durationMinutes: 60, active: true };
}

function servicePriceLabel(service: Service) {
  if (service.pricingMode === "a_combinar") return "A combinar";
  if (service.pricingMode === "opcoes") {
    const prices = service.options.filter((option) => option.active && option.pricingMode === "fixo" && option.price !== null).map((option) => option.price as number);
    return prices.length ? `A partir de ${money.format(Math.min(...prices))}` : "A combinar";
  }
  return service.price === null ? "—" : money.format(service.price);
}

function serviceDurationLabel(service: Service) {
  return service.pricingMode === "opcoes" ? "Por opção" : service.durationMinutes ? formatDuration(service.durationMinutes) : "—";
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours && remainingMinutes) return hours + "h " + remainingMinutes + "min";
  if (hours) return hours + "h";
  return remainingMinutes + " min";
}

export default function ServicesPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [companyName, setCompanyName] = useState("Auto CT");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pricingModeLocked, setPricingModeLocked] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [filter, setFilter] = useState<ServiceFilter>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    async function loadServices() {
      try {
        const response = await fetch("/api/admin/services", { cache: "no-store" });
        const result = await response.json() as { services?: Service[]; companyName?: string; message?: string };
        if (!response.ok) throw new Error(result.message || "Não foi possível carregar os serviços.");
        if (!active) return;
        setServices(result.services ?? []);
        setCompanyName(result.companyName || "Auto CT");
      } catch (error) {
        if (active) setPageError(error instanceof Error ? error.message : "Não foi possível carregar os serviços.");
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void loadServices();
    return () => { active = false; };
  }, []);

  const activeServices = services.filter((service) => service.active);
  const serviceDurations = activeServices.flatMap((service) => service.pricingMode === "opcoes"
    ? service.options.filter((option) => option.active).map((option) => option.durationMinutes)
    : service.durationMinutes === null ? [] : [service.durationMinutes]);
  const averageDuration = serviceDurations.length
    ? Math.round(serviceDurations.reduce((total, duration) => total + duration, 0) / serviceDurations.length)
    : 0;
  const visibleServices = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("pt-BR");
    return services.filter((service) => {
      const matchesFilter = filter === "all" || (filter === "active" ? service.active : !service.active);
      const matchesQuery = !query || (service.name + " " + service.description).toLocaleLowerCase("pt-BR").includes(query);
      return matchesFilter && matchesQuery;
    });
  }, [services, filter, search]);

  function openNew() {
    setEditingId(null);
    setPricingModeLocked(false);
    setDraft({ ...emptyDraft });
    setPageError("");
    setModalOpen(true);
  }

  function openEdit(service: Service) {
    setEditingId(service.id);
    setPricingModeLocked(service.pricingMode === "opcoes");
    setDraft({
      name: service.name,
      description: service.description,
      pricingMode: service.pricingMode,
      price: service.price,
      durationMinutes: service.durationMinutes,
      imageUrl: service.imageUrl,
      options: service.options.map((option) => ({
        id: option.id,
        name: option.name,
        description: option.description,
        pricingMode: option.pricingMode,
        price: option.price,
        durationMinutes: option.durationMinutes,
        active: option.active,
      })),
    });
    setPageError("");
    setModalOpen(true);
  }

  function selectPricingMode(pricingMode: PricingMode) {
    setDraft((current) => ({
      ...current,
      pricingMode,
      ...(pricingMode === "opcoes" && current.options.length === 0 ? { options: [blankOption()] } : {}),
    }));
  }

  function updateOption(index: number, changes: Partial<DraftOption>) {
    setDraft((current) => ({
      ...current,
      options: current.options.map((option, optionIndex) => optionIndex === index ? { ...option, ...changes } : option),
    }));
  }

  async function saveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setPageError("");
    try {
      const response = await fetch("/api/admin/services", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(editingId ? { id: editingId } : {}), ...draft }),
      });
      const result = await response.json() as { service?: Service; message?: string };
      if (!response.ok || !result.service) throw new Error(result.message || "Não foi possível salvar o serviço.");
      const saved = result.service;
      setServices((current) => editingId
        ? current.map((service) => service.id === saved.id ? saved : service)
        : [saved, ...current]);
      setModalOpen(false);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Não foi possível salvar o serviço.");
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleService(service: Service) {
    setPageError("");
    try {
      const response = await fetch("/api/admin/services", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: service.id, active: !service.active, action: "status" }),
      });
      const result = await response.json() as { service?: Service; message?: string };
      if (!response.ok || !result.service) throw new Error(result.message || "Não foi possível atualizar o serviço.");
      setServices((current) => current.map((item) => item.id === service.id ? result.service! : item));
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Não foi possível atualizar o serviço.");
    }
  }

  return (
    <div className={[chrome.dashboard, styles.servicesPage].join(" ")}>
      <div className={chrome.honeycombTop} aria-hidden="true" />
      <div className={chrome.honeycombBottom} aria-hidden="true" />
      <aside className={chrome.sidebar} aria-label="Navegação principal">
        <nav className={chrome.navigation}>
          <Link href="/dashboard" className={chrome.navItem} aria-label="Visão geral"><House /></Link>
          <Link href="/dashboard/produtos" className={chrome.navItem} aria-label="Produtos"><Package /></Link>
          <Link href="/dashboard/servicos" className={[chrome.navItem, chrome.navActive].join(" ")} aria-label="Serviços" aria-current="page"><Wrench /></Link>
          <Link href="/dashboard/configuracao" className={chrome.navItem} aria-label="Configurações"><Settings /></Link>
        </nav>
      </aside>

      <main className={chrome.main} aria-busy={isLoading}>
        <div className={chrome.content}>
          <header className={[chrome.topbar, styles.topbar].join(" ")}>
            <Link href="/dashboard" className={[chrome.logoLink, styles.logoLink].join(" ")} aria-label="Auto CT, visão geral">
              <Image src="/assets/Auto%20CT%20transparent%20logo-2.webp" alt="Auto CT Auto Center" width={420} height={210} priority className={chrome.logo} style={{ width: "100%", height: "auto" }} />
            </Link>
            <div className={chrome.topActions}>
              <DashboardActions />
              <div className={chrome.menuAnchor}><div className={chrome.branchButton}><Building2 className={chrome.branchIcon} /><span>{companyName}</span></div></div>
            </div>
          </header>

          <section className={styles.heading}>
            <div><span className={styles.eyebrow}>CATÁLOGO DA UNIDADE</span><h1>Serviços</h1><p>Cadastre serviços com preço fixo, valor a combinar ou opções de atendimento.</p></div>
            <button className={styles.createButton} type="button" onClick={openNew}><Plus aria-hidden="true" />Cadastrar serviço</button>
          </section>

          {isLoading && <p className={chrome.srOnly} role="status">Carregando serviços...</p>}
          <section className={styles.summary} aria-label="Resumo dos serviços" aria-busy={isLoading}>
            {isLoading ? [0, 1, 2].map((item) => (
              <article key={item} className={styles.summaryCard} aria-hidden="true">
                <span className={`${chrome.skeletonBlock} ${styles.skeletonSummaryIcon}`} />
                <div className={styles.skeletonSummaryContent}>
                  <span className={`${chrome.skeletonBlock} ${styles.skeletonSummaryLabel}`} />
                  <span className={`${chrome.skeletonBlock} ${styles.skeletonSummaryValue}`} />
                  <span className={`${chrome.skeletonBlock} ${styles.skeletonSummaryMeta}`} />
                </div>
              </article>
            )) : <>
            <article className={styles.summaryCard}><Wrench aria-hidden="true" /><div><span>Serviços ativos</span><strong>{activeServices.length}</strong><small>disponíveis no aplicativo</small></div></article>
            <article className={styles.summaryCard}><CalendarClock aria-hidden="true" /><div><span>Serviços cadastrados</span><strong>{services.length}</strong><small>ativos e inativos</small></div></article>
            <article className={styles.summaryCard}><Clock3 aria-hidden="true" /><div><span>Duração média</span><strong>{formatDuration(averageDuration)}</strong><small>entre as opções ativas</small></div></article>
            </>}
          </section>

          <section className={styles.catalogPanel} aria-label="Lista de serviços">
            <div className={styles.toolbar}>
              <div className={styles.filters} role="group" aria-label="Filtrar serviços">
                {([["all", "Todos"], ["active", "Ativos"], ["inactive", "Inativos"]] as const).map(([value, label]) => (
                  <button key={value} type="button" className={filter === value ? styles.selectedFilter : ""} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
                ))}
              </div>
              <label className={styles.search}><Search aria-hidden="true" /><span className={styles.srOnly}>Buscar serviço</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar serviço..." /></label>
            </div>

            {pageError && !modalOpen && <p className={styles.error} role="alert">{pageError}</p>}
            {isLoading && <div className={styles.tableScroll} aria-hidden="true"><table className={styles.table}>
              <thead><tr><th>Serviço</th><th>Preço</th><th>Duração</th><th>Status</th><th>Ações</th></tr></thead>
              <tbody>{[0, 1, 2, 3].map((item) => (
                <tr key={item}>
                  <td><div className={styles.serviceName}><span className={`${styles.serviceIcon} ${chrome.skeletonBlock}`} /><div><span className={`${chrome.skeletonBlock} ${styles.skeletonServiceName}`} /><span className={`${chrome.skeletonBlock} ${styles.skeletonServiceDetail}`} /></div></div></td>
                  <td><span className={`${chrome.skeletonBlock} ${styles.skeletonTableValue}`} /></td>
                  <td><span className={`${chrome.skeletonBlock} ${styles.skeletonTableValue}`} /></td>
                  <td><span className={`${chrome.skeletonBlock} ${styles.skeletonTableStatus}`} /></td>
                  <td><div className={styles.rowActions}><span className={`${chrome.skeletonBlock} ${styles.skeletonTableAction}`} /><span className={`${chrome.skeletonBlock} ${styles.skeletonTableAction}`} /></div></td>
                </tr>
              ))}</tbody>
            </table></div>}
            {!isLoading && !pageError && visibleServices.length === 0 && <div className={styles.emptyState}><Wrench aria-hidden="true" /><strong>{services.length ? "Nenhum serviço encontrado" : "Nenhum serviço cadastrado"}</strong><span>{services.length ? "Tente mudar os filtros ou a busca." : "Cadastre os serviços para que fiquem disponíveis no aplicativo."}</span></div>}

            {visibleServices.length > 0 && <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead><tr><th>Serviço</th><th>Preço</th><th>Duração</th><th>Status</th><th>Ações</th></tr></thead>
                <tbody>{visibleServices.map((service) => (
                  <tr key={service.id} className={!service.active ? styles.inactiveRow : ""}>
                    <td><div className={styles.serviceName}><span className={styles.serviceIcon} style={service.imageUrl ? { backgroundImage: "url(" + JSON.stringify(service.imageUrl) + ")" } : undefined}>{!service.imageUrl && <Wrench aria-hidden="true" />}</span><div><strong>{service.name}</strong><small>{service.pricingMode === "opcoes" ? `${service.options.length} opções de atendimento` : service.description || "Sem descrição"}</small></div></div></td>
                    <td className={styles.price}>{servicePriceLabel(service)}</td>
                    <td><span className={styles.duration}><Clock3 aria-hidden="true" />{serviceDurationLabel(service)}</span></td>
                    <td><span className={[styles.status, service.active ? styles.activeStatus : styles.inactiveStatus].join(" ")}><CheckCircle2 aria-hidden="true" />{service.active ? "Ativo" : "Inativo"}</span></td>
                    <td><div className={styles.rowActions}>
                      <button type="button" aria-label={"Editar " + service.name} title="Editar serviço" onClick={() => openEdit(service)}><Pencil aria-hidden="true" /></button>
                      <button type="button" aria-label={(service.active ? "Desativar " : "Ativar ") + service.name} title={service.active ? "Desativar serviço" : "Ativar serviço"} onClick={() => void toggleService(service)}>{service.active ? <ToggleRight aria-hidden="true" /> : <ToggleLeft aria-hidden="true" />}</button>
                    </div></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>}
          </section>
        </div>
      </main>

      {modalOpen && typeof document !== "undefined" && createPortal(
        <div className={styles.modalOverlay} onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) setModalOpen(false); }}>
          <section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="service-modal-title">
            <header className={styles.modalHeader}>
              <div><span className={styles.modalIcon}><Wrench aria-hidden="true" /></span><div><h2 id="service-modal-title">{editingId ? "Editar serviço" : "Cadastrar serviço"}</h2><p>Defina o preço ou cadastre opções para o cliente escolher.</p></div></div>
              <button type="button" aria-label="Fechar" onClick={() => setModalOpen(false)} disabled={isSaving}><X aria-hidden="true" /></button>
            </header>
            <form onSubmit={saveService} className={styles.form}>
              <label><span>Nome do serviço</span><input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} maxLength={120} required autoFocus placeholder="Ex.: Lavagem completa" /></label>
              <label><span>Descrição <small>(opcional)</small></span><textarea value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} maxLength={5000} rows={3} placeholder="Explique o que está incluído no serviço" /></label>
              <CatalogImageField bucket="servicos" imageUrl={draft.imageUrl} onChange={(imageUrl) => setDraft((current) => ({ ...current, imageUrl }))} disabled={isSaving} />
              <div className={styles.modeToggles}>
                <label className={styles.modeToggle}>
                  <span><strong>Valor a combinar</strong><small>O preço será informado pela unidade.</small></span>
                  <span className={styles.switchControl}><input type="checkbox" checked={draft.pricingMode === "a_combinar"} disabled={pricingModeLocked} onChange={(event) => selectPricingMode(event.target.checked ? "a_combinar" : "fixo")} /><i aria-hidden="true" /></span>
                </label>
                <label className={styles.modeToggle}>
                  <span><strong>Este serviço tem opções</strong><small>Ex.: lavagem simples e lavagem completa.</small></span>
                  <span className={styles.switchControl}><input type="checkbox" checked={draft.pricingMode === "opcoes"} disabled={pricingModeLocked} onChange={(event) => selectPricingMode(event.target.checked ? "opcoes" : "fixo")} /><i aria-hidden="true" /></span>
                </label>
              </div>
              {pricingModeLocked && <p className={styles.formHint}>Este serviço continua como um grupo de opções. Você pode editar ou desativar cada opção; para outro modelo, cadastre um novo serviço.</p>}

              {draft.pricingMode === "fixo" && <div className={styles.formRow}>
                <label><span>Preço</span><div className={styles.inputWithPrefix}><b>R$</b><input type="number" min="0" max="9999999999.99" step="0.01" value={draft.price ?? ""} onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value === "" ? null : Number(event.target.value) }))} required /></div></label>
                <label><span>Duração</span><div className={styles.inputWithSuffix}><input type="number" min="15" max="480" step="1" value={draft.durationMinutes ?? 60} onChange={(event) => setDraft((current) => ({ ...current, durationMinutes: Number(event.target.value) }))} required /><b>min</b></div></label>
              </div>}

              {draft.pricingMode === "a_combinar" && <label><span>Duração estimada</span><div className={styles.inputWithSuffix}><input type="number" min="15" max="480" step="1" value={draft.durationMinutes ?? 60} onChange={(event) => setDraft((current) => ({ ...current, durationMinutes: Number(event.target.value) }))} required /><b>min</b></div></label>}

              {draft.pricingMode === "opcoes" && <section className={styles.optionsEditor} aria-labelledby="options-title">
                <div className={styles.optionsHeader}><div><strong id="options-title">Opções de atendimento</strong><small>O cliente escolhe uma antes de selecionar o horário.</small></div><button type="button" onClick={() => setDraft((current) => ({ ...current, options: [...current.options, blankOption()] }))} disabled={draft.options.length >= 20 || isSaving}><Plus aria-hidden="true" />Adicionar</button></div>
                {draft.options.map((option, index) => (
                  <article className={`${styles.optionCard} ${!option.active ? styles.optionInactive : ""}`} key={option.id ?? `new-${index}`}>
                    <header><strong>Opção {index + 1}</strong><label className={styles.optionActive}><input type="checkbox" checked={option.active} disabled={option.active && draft.options.filter((item) => item.active).length <= 1} onChange={(event) => updateOption(index, { active: event.target.checked })} /><span>Disponível</span></label><button type="button" aria-label={`Remover opção ${index + 1}`} title="Remover opção" disabled={option.active && draft.options.filter((item) => item.active).length <= 1} onClick={() => setDraft((current) => ({ ...current, options: current.options.filter((_, optionIndex) => optionIndex !== index) }))}><Trash2 aria-hidden="true" /></button></header>
                    <label><span>Nome da opção</span><input value={option.name} onChange={(event) => updateOption(index, { name: event.target.value })} maxLength={120} required placeholder="Ex.: Lavagem simples" /></label>
                    <label><span>Descrição <small>(opcional)</small></span><input value={option.description} onChange={(event) => updateOption(index, { description: event.target.value })} maxLength={5000} placeholder="O que está incluído nesta opção" /></label>
                    <label className={styles.optionQuoteToggle}><input type="checkbox" checked={option.pricingMode === "a_combinar"} onChange={(event) => updateOption(index, { pricingMode: event.target.checked ? "a_combinar" : "fixo", price: event.target.checked ? null : option.price ?? 0 })} /><span>Valor a combinar</span></label>
                    <div className={styles.formRow}>
                      {option.pricingMode === "fixo" && <label><span>Preço</span><div className={styles.inputWithPrefix}><b>R$</b><input type="number" min="0" max="9999999999.99" step="0.01" value={option.price ?? ""} onChange={(event) => updateOption(index, { price: event.target.value === "" ? null : Number(event.target.value) })} required /></div></label>}
                      <label><span>Duração</span><div className={styles.inputWithSuffix}><input type="number" min="15" max="480" step="1" value={option.durationMinutes} onChange={(event) => updateOption(index, { durationMinutes: Number(event.target.value) })} required /><b>min</b></div></label>
                    </div>
                  </article>
                ))}
              </section>}
              {pageError && <p className={styles.error} role="alert">{pageError}</p>}
              <footer className={styles.formActions}><button type="button" className={styles.cancelButton} onClick={() => setModalOpen(false)} disabled={isSaving}>Cancelar</button><button type="submit" className={styles.saveButton} disabled={isSaving}>{isSaving ? "Salvando..." : editingId ? "Salvar alterações" : "Cadastrar serviço"}</button></footer>
            </form>
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}
