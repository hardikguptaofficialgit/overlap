import Image from "next/image";

export const HOW_IT_WORKS_STEPS = [
  {
    step: "1",
    title: "Drop your CV",
    description:
      "Paste your resume or upload a PDF, then answer three quick questions.",
    imageSrc: "/cards/card-cv.webp",
    tileClass: "clay-tile-sage",
  },
  {
    step: "2",
    title: "See grounded overlap matches",
    description:
      "Review startup founders ranked by shared schools, past companies, stack, or city.",
    imageSrc: "/cards/card-matches.webp",
    tileClass: "clay-tile-lilac",
  },
  {
    step: "3",
    title: "Send a fact-checked draft yourself",
    description:
      "Refine a concise cold note backed by your CV and send it from your own inbox.",
    imageSrc: "/cards/card-send.webp",
    tileClass: "clay-tile-sky",
  },
] as const;

export const FEATURE_CARDS = [
  {
    title: "Grounded overlap matches",
    description:
      "Matches founders only on verifiable context from your CV and answers, with click-through sources.",
    imageSrc: "/cards/card-grounded.webp",
    tileClass: "clay-tile-sage",
  },
  {
    title: "Fact-checked drafts in 3 tones",
    description:
      "Switch between short, warm, and bold drafts with sentence checks against your saved facts.",
    imageSrc: "/cards/card-drafts.webp",
    tileClass: "clay-tile-lilac",
  },
  {
    title: "Email confidence",
    description:
      "Pattern guesses paired with live DNS MX lookups and honest catch-all limits before you write.",
    imageSrc: "/cards/card-confidence.webp",
    tileClass: "clay-tile-sky",
  },
  {
    title: "Follow-up board",
    description:
      "Track drafted, sent, and replied notes in one place with day-3 and day-7 follow-up nudges.",
    imageSrc: "/cards/card-board.webp",
    tileClass: "clay-tile-butter",
  },
] as const;

function LandingCardTile({
  imageSrc,
  tileClass,
}: {
  imageSrc: string;
  tileClass: string;
}) {
  return (
    <span
      className={`${tileClass} inline-flex h-26 w-26 shrink-0 items-center justify-center rounded-2xl`}
    >
      <Image
        src={imageSrc}
        alt=""
        width={80}
        height={80}
        className="h-20 w-20 object-contain"
      />
    </span>
  );
}

/** Three-step "How it works" cards on the public landing page. */
export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-24 space-y-5 sm:space-y-6"
    >
      <div className="space-y-1.5">
        <h2
          id="how-it-works-heading"
          className="scroll-mt-24 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl"
        >
          How it works
        </h2>
        <p className="text-base text-[var(--text-secondary)]">
          Three quick steps from your resume to a ready-to-send note.
        </p>
      </div>

      <ol className="grid grid-cols-1 items-stretch gap-4 sm:gap-5 md:grid-cols-3">
        {HOW_IT_WORKS_STEPS.map(
          ({ step, title, description, imageSrc, tileClass }) => (
            <li
              key={step}
              className="clay-card flex h-full flex-col gap-4 p-5 sm:p-6"
            >
              <div className="flex items-start justify-between gap-3">
                <LandingCardTile imageSrc={imageSrc} tileClass={tileClass} />
                <span className="text-sm font-medium text-[var(--text-secondary)]">
                  Step {step}
                </span>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                  {title}
                </h3>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
                  {description}
                </p>
              </div>
            </li>
          )
        )}
      </ol>
    </section>
  );
}

/** Four-card "What is inside" feature grid on the public landing page. */
export function FeaturesSection() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="scroll-mt-24 space-y-5 sm:space-y-6"
    >
      <div className="space-y-1.5">
        <h2
          id="features-heading"
          className="scroll-mt-24 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl"
        >
          What is inside
        </h2>
        <p className="text-base text-[var(--text-secondary)]">
          Built to keep every cold email specific, honest, and easy to track.
        </p>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 sm:gap-5">
        {FEATURE_CARDS.map(({ title, description, imageSrc, tileClass }) => (
          <article
            key={title}
            className="clay-card flex h-full flex-col gap-4 p-5 sm:p-6"
          >
            <LandingCardTile imageSrc={imageSrc} tileClass={tileClass} />
            <div className="space-y-1.5">
              <h3 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                {title}
              </h3>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
                {description}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
