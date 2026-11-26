"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Clock3, X } from "lucide-react";
import MobileTabBar from "./mobile-tab-bar";
import { formatPrice, formatServicePrice, mapCatalogService } from "./services";
import type { Service, ServiceOption } from "./services";
import styles from "./home.module.css";
import skeleton from "./skeleton.module.css";

export default function ApplicationHomePage() {
  const router = useRouter();
  const [services, setServices] = useState<Service[]>([]);
  const [companyName, setCompanyName] = useState("Auto CT");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [serviceForOptions, setServiceForOptions] = useState<Service | null>(null);

  useEffect(() => {
    let active = true;

    async function loadServices() {
      try {
        const response = await fetch("/api/app/catalog", { cache: "no-store" });
        const result = await response.json() as { services?: unknown[]; config?: { name?: string }; message?: string };
        if (!response.ok) throw new Error(result.message || "Não foi possível carregar os serviços.");
        if (!active) return;
        setServices((result.services ?? []).map(mapCatalogService).filter((item): item is Service => item !== null));
        if (typeof result.config?.name === "string" && result.config.name.trim()) setCompanyName(result.config.name);
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Não foi possível carregar os serviços.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadServices();
    return () => { active = false; };
  }, []);

  function chooseService(service: Service) {
    if (service.pricingMode === "opcoes") {
      setServiceForOptions(service);
      return;
    }
    startBooking(service.id);
  }

  function startBooking(serviceId: string) {
    try { window.sessionStorage.setItem("auto-ct-selected-service", serviceId); } catch {}
    router.push("/aplicativo/agendamento");
  }

  function chooseOption(option: ServiceOption) {
    setServiceForOptions(null);
    startBooking(option.id);
  }

  return (
    <div className={styles.canvas}>
      <main className={styles.app}>
        <header className={styles.brandHero}>
          <span className={styles.heroArc} aria-hidden="true" />
          <div className={styles.logoWrap}>
            <Image
              src="/assets/Auto%20CT%20transparent%20logo-2.webp"
              alt="Auto CT Auto Center"
              width={420}
              height={210}
              priority
              className={styles.logo}
              style={{ width: "100%", height: "auto" }}
            />
          </div>
        </header>

        <div className={styles.content}>
          <section className={styles.welcome} aria-labelledby="welcome-title">
            <h1 id="welcome-title">Bem-vindo!</h1>
            <p>Escolha um serviço na {companyName} e agende seu horário.</p>
          </section>

          <section className={styles.servicesSection} aria-labelledby="services-title">
            <h2 id="services-title">Nossos serviços</h2>
            {loading ? (
              <>
                <p className={skeleton.srOnly} role="status">Carregando serviços...</p>
                <div className={styles.serviceList} aria-hidden="true">
                  {[0, 1, 2].map((item) => (
                    <article className={styles.serviceCard} key={item}>
                      <span className={`${styles.serviceThumb} ${styles.skeletonThumb} ${skeleton.skeleton}`} />
                      <div className={styles.skeletonServiceInfo}>
                        <span className={`${styles.skeletonName} ${skeleton.skeleton}`} />
                        <span className={`${styles.skeletonPrice} ${skeleton.skeleton}`} />
                      </div>
                      <span className={`${styles.skeletonBookButton} ${skeleton.skeleton}`} />
                    </article>
                  ))}
                </div>
              </>
            ) : error ? (
              <div className={styles.loadError} role="alert">
                <p>{error}</p>
                <button type="button" onClick={() => window.location.reload()}>Tentar novamente</button>
              </div>
            ) : services.length ? (
              <div className={styles.serviceList}>
                {services.map((service) => (
                  <article className={styles.serviceCard} key={service.id}>
                    <div
                      className={[styles.serviceThumb, service.imageUrl ? styles.servicePhoto : styles[service.tone]].join(" ")}
                      style={service.imageUrl ? { backgroundImage: "url(" + JSON.stringify(service.imageUrl) + ")" } : undefined}
                      aria-hidden="true"
                    >
                      {!service.imageUrl && <service.Icon strokeWidth={1.65} />}
                    </div>
                    <div className={styles.serviceInfo}>
                      <h3>{service.name}</h3>
                      <strong className={service.pricingMode === "opcoes" ? styles.longPriceLabel : ""}>{formatServicePrice(service)}</strong>
                    </div>
                    <button type="button" className={styles.bookButton} aria-label={service.pricingMode === "opcoes" ? `Escolher opção de ${service.name}` : `Agendar ${service.name}`} onClick={() => chooseService(service)}>
                      {service.pricingMode === "opcoes" ? "Escolher" : "Agendar"}
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <p className={styles.loadMessage}>Nenhum serviço está disponível para agendamento agora.</p>
            )}
          </section>
        </div>

        <MobileTabBar active="home" />
      </main>
      {serviceForOptions && typeof document !== "undefined" && createPortal(
        <div className={styles.optionModalOverlay} onMouseDown={(event) => { if (event.target === event.currentTarget) setServiceForOptions(null); }}>
          <section className={styles.optionModal} role="dialog" aria-modal="true" aria-labelledby="service-option-title">
            <header className={styles.optionModalHeader}>
              <div><span>ESCOLHA DO SERVIÇO</span><h2 id="service-option-title">{serviceForOptions.name}</h2><p>Selecione uma opção para continuar ao agendamento.</p></div>
              <button type="button" aria-label="Fechar" onClick={() => setServiceForOptions(null)}><X aria-hidden="true" /></button>
            </header>
            <div className={styles.optionChoices}>
              {serviceForOptions.options.filter((option) => option.active).map((option) => (
                <button className={styles.optionChoice} key={option.id} type="button" onClick={() => chooseOption(option)}>
                  <span className={styles.optionChoiceInfo}>
                    <strong>{option.name}</strong>
                    <small><Clock3 aria-hidden="true" />{option.durationMinutes} min{option.description ? ` · ${option.description}` : ""}</small>
                  </span>
                  <span className={styles.optionChoicePrice}>{formatPrice(option.price)}<ChevronRight aria-hidden="true" /></span>
                </button>
              ))}
            </div>
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}
