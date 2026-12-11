import {
  ArrowLeft,
  ArrowUpRight,
  Buildings,
  CalendarBlank,
  LinkSimple,
  MapPin,
  Tag,
  UserCircle,
  Users,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmailConfidenceBadge } from "@/components/ui/email-confidence-badge";
import { UnverifiedNotice } from "@/components/ui/unverified-notice";
import { WhyNowPill } from "@/components/ui/why-now-pill";
import { requireUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";
import { buildWhyNowSignals } from "@/lib/whynow";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  "use cache";
  const { id } = await params;
  const company = await getStore().getCompany(id);
  return {
    title: company ? company.name : "Company",
    description: company?.oneLiner,
  };
}

export async function generateStaticParams() {
  const companies = await getStore().listCompanies();
  return companies.map((company) => ({ id: company.id }));
}

function formatVerifiedDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

async function CompanyDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireUser(`/companies/${id}`);
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    notFound();
  }
  const record = await getStore().getCompanyWithFounders(validId.data);

  if (!record) {
    notFound();
  }

  const { company, founders } = record;
  const whyNowItems = buildWhyNowSignals(company);

  return (
    <div className="space-y-6">
      {!company.verifiedAt ? <UnverifiedNotice /> : null}

      <section className="clay-card space-y-5 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="clay-chip-sage inline-flex h-11 w-11 items-center justify-center">
                <Buildings size={22} weight="duotone" aria-hidden="true" />
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  {company.name}
                </h1>
                <p className="text-sm text-[var(--text-secondary)]">
                  {company.oneLiner}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="clay-chip-lilac inline-flex items-center gap-1.5 px-3 py-1 font-medium">
                <Tag size={13} weight="bold" aria-hidden="true" />
                <span>{company.sector}</span>
              </span>
              <span className="clay-pill inline-flex items-center gap-1.5 px-3 py-1 text-[var(--text-secondary)]">
                <span>{company.stage}</span>
              </span>
              <span className="clay-pill inline-flex items-center gap-1.5 px-3 py-1 text-[var(--text-secondary)]">
                <MapPin size={14} weight="duotone" aria-hidden="true" />
                <span>{company.city}</span>
              </span>
              <span className="clay-pill inline-flex items-center gap-1.5 px-3 py-1 text-[var(--text-secondary)]">
                <CalendarBlank size={14} weight="duotone" aria-hidden="true" />
                <span>Founded {company.foundedYear}</span>
              </span>
            </div>

            {whyNowItems.length > 0 ? (
              <div className="pt-1">
                <WhyNowPill
                  items={whyNowItems}
                  companyName={company.name}
                  variant="detail"
                />
              </div>
            ) : null}
          </div>

          <a
            href={company.website}
            target="_blank"
            rel="noopener noreferrer"
            className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold"
          >
            <span>Visit website</span>
            <ArrowUpRight size={15} weight="bold" aria-hidden="true" />
          </a>
        </div>

        <div className="clay-card-soft space-y-1.5 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Why students want to work here
          </p>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {company.whyWanted}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            Source:
          </span>
          <a
            href={company.source}
            target="_blank"
            rel="noopener noreferrer"
            className="clay-focus inline-flex min-h-10 items-center gap-1 break-all font-mono hover:underline sm:min-h-0"
          >
            <LinkSimple size={13} aria-hidden="true" className="shrink-0" />
            <span>{company.source}</span>
          </a>
        </div>

        <details className="clay-card-soft px-4 py-3 text-xs text-[var(--text-secondary)]">
          <summary className="clay-focus flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 font-medium text-[var(--text-primary)] sm:min-h-0">
            <span className="inline-flex items-center gap-1.5">
              <LinkSimple size={13} aria-hidden="true" />
              <span>Sources ({company.sources.length})</span>
            </span>
            <span className="text-[var(--text-muted)]">
              verified {formatVerifiedDate(company.verifiedAt)}
            </span>
          </summary>
          <ul className="mt-3 space-y-1.5 border-t border-[var(--border-clay)] pt-3">
            {company.sources.map((url) => (
              <li key={url}>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="clay-focus inline-flex min-h-10 items-center gap-1 break-all font-mono hover:underline sm:min-h-0"
                >
                  <span>{url}</span>
                  <ArrowUpRight size={12} weight="bold" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </details>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Users size={19} weight="duotone" aria-hidden="true" />
            <span>Founders ({founders.length})</span>
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {founders.map((founder) => (
            <Link
              key={founder.id}
              href={`/people/${founder.id}`}
              className="clay-card clay-focus flex flex-col justify-between gap-4 p-5"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="clay-chip-lilac inline-flex h-9 w-9 shrink-0 items-center justify-center">
                      <UserCircle
                        size={20}
                        weight="duotone"
                        aria-hidden="true"
                      />
                    </span>
                    <div>
                      <p className="font-semibold">{founder.name}</p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {founder.role}
                      </p>
                    </div>
                  </div>
                  <ArrowUpRight
                    size={15}
                    weight="bold"
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-muted)]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="clay-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[var(--text-secondary)]">
                    <MapPin size={12} aria-hidden="true" />
                    <span>{founder.location}</span>
                  </span>
                  <EmailConfidenceBadge
                    confidence={founder.emailConfidence}
                    email={founder.email}
                  />
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function CompanyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="space-y-6">
      <Link
        href="/companies"
        className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
      >
        <ArrowLeft size={14} weight="bold" aria-hidden="true" />
        <span>Back to Companies</span>
      </Link>

      <Suspense
        fallback={
          <div className="clay-card p-8 text-sm text-[var(--text-secondary)]">
            Loading company...
          </div>
        }
      >
        <CompanyDetailContent params={params} />
      </Suspense>
    </div>
  );
}
