"use client";

import Link from "next/link";

export type CajaTabBarItem = {
  key: string;
  label: string;
  /** Número a la vista (Pendientes): avisa sin tener que entrar. */
  count?: number;
  /** Con `href` es un link (páginas de detalle, Cheques); sin él, un botón. */
  href?: string;
};

/**
 * Pestañas de Caja (v214): todas a lo ancho, cada una tan ancha como su
 * nombre, con la activa subrayada; entran a 375px sin scroll horizontal (en
 * una pantalla más angosta, scrollean en vez de cortar el nombre). Bajo 400 px,
 * letra y espacios un poco más chicos: con «Pendientes 99+» no entraban (v290). La usan `CajaTabs`
 * (botones, en `/caja`) y `CajaSectionNav` (links, en las páginas de detalle).
 */
export function CajaTabBar({
  items,
  active,
  onSelect,
}: {
  items: CajaTabBarItem[];
  active: string;
  onSelect?: (key: string) => void;
}) {
  return (
    <nav aria-label="Secciones de Caja" className="-mx-1 flex overflow-x-auto border-b border-foreground/10 px-1">
      {items.map((item) => {
        const isActive = item.key === active;
        const className = `relative flex h-11 flex-auto shrink-0 items-center justify-center gap-0.5 whitespace-nowrap px-1 text-[12.5px] font-medium transition-colors min-[400px]:gap-1 min-[400px]:px-1.5 min-[400px]:text-[13px] ${
          isActive ? "text-foreground" : "text-foreground/55 hover:text-foreground/80"
        }`;
        const content = (
          <>
            <span>{item.label}</span>
            {item.count ? (
              <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-none text-white">
                {item.count > 99 ? "99+" : item.count}
              </span>
            ) : null}
            {isActive && <span aria-hidden className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-foreground" />}
          </>
        );
        return item.href ? (
          <Link key={item.key} href={item.href} aria-current={isActive ? "page" : undefined} className={className}>
            {content}
          </Link>
        ) : (
          <button
            key={item.key}
            type="button"
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelect?.(item.key)}
            className={className}
          >
            {content}
          </button>
        );
      })}
    </nav>
  );
}

/** Sub-pestañas (dentro de una pestaña): pastillas chicas, con el número entre paréntesis. */
export function CajaSubTabBar({
  items,
  active,
  onSelect,
}: {
  items: CajaTabBarItem[];
  active: string;
  onSelect?: (key: string) => void;
}) {
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {items.map((item) => {
        const isActive = item.key === active;
        const className = `inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors ${
          isActive
            ? "bg-foreground text-background"
            : "border border-foreground/15 text-foreground/65 hover:border-foreground/30"
        }`;
        const content = (
          <>
            {item.label}
            {item.count != null && (
              <span className={isActive ? "text-background/70" : "text-foreground/45"}>{item.count}</span>
            )}
          </>
        );
        return item.href ? (
          <Link key={item.key} href={item.href} aria-current={isActive ? "page" : undefined} className={className}>
            {content}
          </Link>
        ) : (
          <button
            key={item.key}
            type="button"
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelect?.(item.key)}
            className={className}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
