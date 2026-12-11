import { resolveSenderName } from "@/lib/ai/provider";
import { canonicalizeCity, canonicalizeEducation } from "@/lib/extract";
import { matchPerson } from "@/lib/match";
import type {
  Company,
  DraftSentence,
  DraftTone,
  Fact,
  MatchReason,
  Person,
  Profile,
} from "@/lib/types";
import { type AllowedFact, buildAllowedFacts } from "./facts";

export interface PreviousDraftRef {
  subject: string;
  sentAt?: string | null;
}

export interface GenerateTemplateInput {
  profile: Profile | null;
  sessionUserName?: string | null;
  facts: Fact[];
  person: Person;
  company: Company;
  tone: DraftTone;
  seed?: number;
  allowedFacts?: AllowedFact[];
  isFollowUp?: boolean;
  previousDraft?: PreviousDraftRef | null;
}

export interface GeneratedTemplateDraft {
  subject: string;
  sentences: DraftSentence[];
  body: string;
}

function pickVariant<T>(variants: T[], seed: number, offset = 0): T {
  const index = Math.abs(seed + offset) % variants.length;
  return variants[index]!;
}

function sanitizeNoEmDash(text: string): string {
  return text.replace(/[—–]/g, ", ").replace(/\s+,/g, ",").replace(/\s+/g, " ").trim();
}

function stripTrailingPeriod(text: string): string {
  return text.replace(/[.!?]+$/, "").trim();
}

function lowercaseLeading(text: string): string {
  if (!text) return "";
  // Preserve acronyms (e.g. "AI", "UPI", "B2B", "API", "SaaS")
  if (/^[A-Z]{2,}/.test(text)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function firstNameOf(fullName: string): string {
  const cleaned = fullName.trim();
  if (!cleaned) return "there";
  return cleaned.split(/\s+/)[0] ?? "there";
}

function dedupeIds(ids: Array<string | undefined | null>): string[] {
  return Array.from(
    new Set(ids.filter((id): id is string => Boolean(id && id.trim())))
  );
}

function findUserFactId(
  allowedFacts: AllowedFact[],
  value: string,
  preferredKind?: string
): string | undefined {
  const target = value.trim().toLowerCase();
  const byKind = allowedFacts.find(
    (f) =>
      (f.role === "user_fact" || f.role === "user_sector") &&
      (!preferredKind || f.factKind === preferredKind) &&
      f.value.trim().toLowerCase() === target
  );
  if (byKind) return byKind.id;
  return allowedFacts.find(
    (f) =>
      (f.role === "user_fact" || f.role === "user_sector") &&
      f.value.trim().toLowerCase() === target
  )?.id;
}

function findTargetFactIdsForReason(
  reason: MatchReason,
  allowedFacts: AllowedFact[],
  companyId: string,
  person: Person
): string[] {
  void companyId;
  const ids: Array<string | undefined> = [];

  if (reason.kind === "education") {
    const targetKey = canonicalizeEducation(reason.personFact);
    const eduFact = allowedFacts.find(
      (f) =>
        f.role === "person_education" &&
        canonicalizeEducation(f.value) === targetKey
    );
    ids.push(eduFact?.id);
  } else if (reason.kind === "company") {
    const expFact = allowedFacts.find(
      (f) =>
        f.role === "person_experience" &&
        f.value.toLowerCase() === reason.personFact.toLowerCase()
    );
    const companyNameFact = allowedFacts.find((f) => f.role === "company_name");
    ids.push(expFact?.id ?? companyNameFact?.id);
  } else if (reason.kind === "location") {
    const targetKey = canonicalizeCity(reason.personFact);
    const locFact = allowedFacts.find(
      (f) =>
        (f.role === "person_location" || f.role === "company_city") &&
        canonicalizeCity(f.value) === targetKey
    );
    ids.push(locFact?.id);
  } else if (reason.kind === "skill") {
    const personLower = reason.personFact.toLowerCase();
    const matchTarget = allowedFacts.find(
      (f) =>
        (f.role === "person_experience" ||
          f.role === "person_role" ||
          f.role === "person_interest" ||
          f.role === "company_oneliner" ||
          f.role === "company_sector") &&
        (f.text.toLowerCase().includes(reason.userFact.toLowerCase()) ||
          personLower.includes(f.value.toLowerCase()))
    );
    ids.push(
      matchTarget?.id ??
        allowedFacts.find((f) => f.role === "company_oneliner")?.id ??
        allowedFacts.find((f) => f.role === "company_sector")?.id
    );
  } else if (reason.kind === "interest") {
    const interestFact = allowedFacts.find(
      (f) =>
        f.role === "person_interest" &&
        f.value.toLowerCase() === reason.personFact.toLowerCase()
    );
    const fallbackFact =
      allowedFacts.find((f) => f.role === "company_oneliner") ??
      allowedFacts.find((f) => f.role === "company_sector");
    ids.push(interestFact?.id ?? fallbackFact?.id);
  } else if (reason.kind === "sector") {
    ids.push(allowedFacts.find((f) => f.role === "company_sector")?.id);
  }

  // Fallback for person context if target wasn't matched cleanly
  if (ids.filter(Boolean).length === 0 && person.name) {
    ids.push(allowedFacts.find((f) => f.role === "company_name")?.id);
  }

  return dedupeIds(ids);
}

function buildOverlapSentence(
  reason: MatchReason,
  company: Company,
  allowedFacts: AllowedFact[],
  person: Person,
  seed: number
): DraftSentence {
  const userFactId = findUserFactId(allowedFacts, reason.userFact);
  const targetFactIds = findTargetFactIdsForReason(
    reason,
    allowedFacts,
    company.id,
    person
  );
  const companyNameId = allowedFacts.find((f) => f.role === "company_name")?.id;
  const companySectorId = allowedFacts.find(
    (f) => f.role === "company_sector"
  )?.id;

  const factIds = dedupeIds([
    userFactId,
    ...targetFactIds,
    companyNameId,
    companySectorId,
  ]);

  let text: string;
  switch (reason.kind) {
    case "education":
      text = pickVariant(
        [
          `I also studied at ${reason.userFact} and have been following ${company.name} in ${company.sector}.`,
          `Fellow ${reason.userFact} student here, and I have been closely tracking ${company.name} in ${company.sector}.`,
          `Seeing another ${reason.userFact} alum building ${company.name} in ${company.sector} caught my attention.`,
        ],
        seed
      );
      break;
    case "company":
      text = pickVariant(
        [
          `Having worked at ${reason.userFact} as well, I have been following how you are building ${company.name}.`,
          `I spent time at ${reason.userFact} too, which made ${company.name}'s work in ${company.sector} stand out to me.`,
          `With my background at ${reason.userFact}, I have been following ${company.name}'s journey in ${company.sector}.`,
        ],
        seed
      );
      break;
    case "location":
      text = pickVariant(
        [
          `I am in ${reason.userFact} too and have been following what ${company.name} is building in ${company.sector}.`,
          `Based in ${reason.userFact} as well, I have been keeping a close eye on ${company.name} in ${company.sector}.`,
          `From ${reason.userFact} myself, I have been tracking ${company.name}'s work in ${company.sector}.`,
        ],
        seed
      );
      break;
    case "skill":
      text = pickVariant(
        [
          `I work closely with ${reason.userFact} and saw how relevant that stack is to ${company.name} in ${company.sector}.`,
          `My work in ${reason.userFact} connects directly to what ${company.name} is building in ${company.sector}.`,
          `I build with ${reason.userFact} day to day, which drew me to ${company.name}'s engineering in ${company.sector}.`,
        ],
        seed
      );
      break;
    case "interest":
      text = pickVariant(
        [
          `I share your interest in ${reason.userFact} and have been following ${company.name} in ${company.sector}.`,
          `Seeing our shared interest in ${reason.userFact} made me look closer at ${company.name} in ${company.sector}.`,
          `Because I also spend time on ${reason.userFact}, ${company.name}'s work in ${company.sector} caught my eye.`,
        ],
        seed
      );
      break;
    case "sector":
    default:
      text = pickVariant(
        [
          `I am focused on ${company.sector} and have been following ${company.name} closely.`,
          `Since I am looking to work in ${company.sector}, ${company.name} stood out immediately.`,
          `${company.sector} is a core focus for me, and I have been following ${company.name}'s progress.`,
        ],
        seed
      );
      break;
  }

  return {
    text: sanitizeNoEmDash(text),
    factIds,
    neutral: false,
  };
}

function pickBestUserClaimSentence(
  profile: Profile | null,
  allowedFacts: AllowedFact[],
  company: Company,
  tone: DraftTone,
  seed: number
): DraftSentence | null {
  const proofFact = allowedFacts.find((f) => f.role === "user_proof");
  const companyFact = allowedFacts.find(
    (f) => f.role === "user_fact" && f.factKind === "company"
  );
  const eduFact = allowedFacts.find(
    (f) => f.role === "user_fact" && f.factKind === "education"
  );
  const skillFacts = allowedFacts
    .filter((f) => f.role === "user_fact" && f.factKind === "skill")
    .slice(0, 2);

  if (proofFact && profile?.proofOfWork?.trim()) {
    const cleanProof = stripTrailingPeriod(
      sanitizeNoEmDash(profile.proofOfWork.trim())
    );
    const intro =
      tone === "bold"
        ? pickVariant(
            [
              `Recently, ${lowercaseLeading(cleanProof)}.`,
              `One concrete piece of work I shipped: ${lowercaseLeading(cleanProof)}.`,
              `On the execution side, ${lowercaseLeading(cleanProof)}.`,
            ],
            seed,
            1
          )
        : pickVariant(
            [
              `In my recent work, ${lowercaseLeading(cleanProof)}.`,
              `Lately I have been shipping projects where ${lowercaseLeading(cleanProof)}.`,
              `A bit on my side: ${lowercaseLeading(cleanProof)}.`,
            ],
            seed,
            1
          );
    return {
      text: sanitizeNoEmDash(intro),
      factIds: [proofFact.id],
      neutral: false,
    };
  }

  if (companyFact && skillFacts.length > 0) {
    const skillsText = skillFacts.map((s) => s.value).join(" and ");
    const ids = dedupeIds([companyFact.id, ...skillFacts.map((s) => s.id)]);
    const text =
      tone === "bold"
        ? pickVariant(
            [
              `At ${companyFact.value}, I worked hands-on with ${skillsText} and can ramp up quickly on similar systems.`,
              `I previously worked at ${companyFact.value} using ${skillsText}, so I can contribute from week one.`,
              `With experience at ${companyFact.value} in ${skillsText}, I can take ownership of product work early.`,
            ],
            seed,
            1
          )
        : pickVariant(
            [
              `I previously worked at ${companyFact.value} with ${skillsText} and enjoy building reliable product features.`,
              `My background includes working at ${companyFact.value} with ${skillsText}.`,
              `I have spent time at ${companyFact.value} building with ${skillsText}.`,
            ],
            seed,
            1
          );
    return {
      text: sanitizeNoEmDash(text),
      factIds: ids,
      neutral: false,
    };
  }

  if (eduFact && skillFacts.length > 0) {
    const skillsText = skillFacts.map((s) => s.value).join(" and ");
    const ids = dedupeIds([eduFact.id, ...skillFacts.map((s) => s.id)]);
    const text = pickVariant(
      [
        `I am at ${eduFact.value} building projects with ${skillsText}.`,
        `Alongside studying at ${eduFact.value}, I regularly build with ${skillsText}.`,
        `From ${eduFact.value}, I have focused on hands-on work in ${skillsText}.`,
      ],
      seed,
      1
    );
    return {
      text: sanitizeNoEmDash(text),
      factIds: ids,
      neutral: false,
    };
  }

  if (skillFacts.length > 0) {
    const skillsText = skillFacts.map((s) => s.value).join(" and ");
    const ids = skillFacts.map((s) => s.id);
    const text = pickVariant(
      [
        `I build regularly with ${skillsText} and care about shipping clean, practical software.`,
        `My main technical focus has been ${skillsText}.`,
        `I have hands-on experience building with ${skillsText}.`,
      ],
      seed,
      1
    );
    return {
      text: sanitizeNoEmDash(text),
      factIds: ids,
      neutral: false,
    };
  }

  if (companyFact) {
    return {
      text: sanitizeNoEmDash(
        `I previously worked at ${companyFact.value} and would love to bring that energy to ${company.name}.`
      ),
      factIds: dedupeIds([
        companyFact.id,
        allowedFacts.find((f) => f.role === "company_name")?.id,
      ]),
      neutral: false,
    };
  }

  if (eduFact) {
    return {
      text: sanitizeNoEmDash(
        `I am currently at ${eduFact.value} and looking to contribute at an early-stage team like ${company.name}.`
      ),
      factIds: dedupeIds([
        eduFact.id,
        allowedFacts.find((f) => f.role === "company_name")?.id,
      ]),
      neutral: false,
    };
  }

  return null;
}

/**
 * Generates a deterministic, India-appropriate cold email draft for one tone
 * ("short" | "warm" | "bold") and variation seed, citing only verified allowed fact IDs.
 */
export function generateTemplateDraft({
  profile,
  sessionUserName,
  facts,
  person,
  company,
  tone,
  seed = 0,
  allowedFacts: providedAllowedFacts,
  isFollowUp = false,
  previousDraft = null,
}: GenerateTemplateInput): GeneratedTemplateDraft {
  const allowedFacts =
    providedAllowedFacts ??
    buildAllowedFacts({ profile, facts, person, company, sessionUserName });

  const profileFacts = facts.filter(
    (f) => f.personId === null && f.companyId === null
  );
  const matchResult = matchPerson(
    {
      facts: profileFacts,
      targetSectors: profile?.targetSectors ?? [],
    },
    { person, company }
  );

  const firstName = firstNameOf(person.name);
  const resolvedSender = resolveSenderName(profile?.name, sessionUserName);
  const senderName = resolvedSender ? firstNameOf(resolvedSender) : "";

  const companyNameId = allowedFacts.find((f) => f.role === "company_name")?.id;
  const companyOneLinerId = allowedFacts.find(
    (f) => f.role === "company_oneliner"
  )?.id;
  const companySectorId = allowedFacts.find(
    (f) => f.role === "company_sector"
  )?.id;
  const companyCityId = allowedFacts.find((f) => f.role === "company_city")?.id;
  const companyStageId = allowedFacts.find(
    (f) => f.role === "company_stage"
  )?.id;

  if (isFollowUp) {
    const prevSubject = previousDraft?.subject?.trim()
      ? sanitizeNoEmDash(previousDraft.subject.trim())
      : "";
    const followUpSubject = prevSubject
      ? /^re:/i.test(prevSubject)
        ? prevSubject
        : `Re: ${prevSubject}`
      : `Following up: ${company.name}`;

    const greeting: DraftSentence = {
      text: `Hi ${firstName},`,
      factIds: [],
      neutral: true,
    };

    const topReason = matchResult.reasons[0];
    const proofFact = allowedFacts.find((f) => f.role === "user_proof");
    let nudgeSentence: DraftSentence;

    if (topReason) {
      const userFactId = findUserFactId(allowedFacts, topReason.userFact);
      const targetFactIds = findTargetFactIdsForReason(
        topReason,
        allowedFacts,
        company.id,
        person
      );
      const singleFactIds = dedupeIds([
        userFactId,
        ...targetFactIds,
        companyNameId,
      ]);

      let nudgeText: string;
      switch (topReason.kind) {
        case "education":
          nudgeText = `Just nudging my earlier note on ${company.name}, since our shared ${topReason.userFact} background made me keen to connect.`;
          break;
        case "company":
          nudgeText = `Just nudging my earlier note on ${company.name}, given my prior time at ${topReason.userFact}.`;
          break;
        case "location":
          nudgeText = `Just nudging my earlier note on ${company.name}, since I am also based in ${topReason.userFact}.`;
          break;
        case "skill":
          nudgeText = `Just nudging my earlier note on ${company.name}, as I build regularly with ${topReason.userFact}.`;
          break;
        case "interest":
          nudgeText = `Just nudging my earlier note on ${company.name}, given our shared interest in ${topReason.userFact}.`;
          break;
        case "sector":
        default:
          nudgeText = `Just nudging my earlier note on ${company.name}, since I am focused on ${company.sector}.`;
          break;
      }

      nudgeSentence = {
        text: sanitizeNoEmDash(nudgeText),
        factIds: singleFactIds,
        neutral: false,
      };
    } else if (proofFact && profile?.proofOfWork?.trim()) {
      const cleanProof = stripTrailingPeriod(
        sanitizeNoEmDash(profile.proofOfWork.trim())
      );
      nudgeSentence = {
        text: sanitizeNoEmDash(
          `Just nudging my earlier note on ${company.name}, where ${lowercaseLeading(cleanProof)}.`
        ),
        factIds: dedupeIds([proofFact.id, companyNameId]),
        neutral: false,
      };
    } else {
      nudgeSentence = {
        text: sanitizeNoEmDash(
          `Just nudging my earlier note on ${company.name}'s work in ${company.sector}.`
        ),
        factIds: dedupeIds([companyNameId, companySectorId]),
        neutral: false,
      };
    }

    const noPressure: DraftSentence = {
      text: pickVariant(
        [
          "No pressure at all if your week is packed, just keeping this near the top in case timing works better soon.",
          "Completely understand if things are busy right now, so no pressure at all on a reply.",
          "If timing is not right this week, no worries at all, happy to reconnect whenever things open up.",
        ],
        seed
      ),
      factIds: [],
      neutral: true,
    };

    const followUpSignOff: DraftSentence = {
      text: senderName ? `Best, ${senderName}` : "Best,",
      factIds: [],
      neutral: true,
    };

    const followUpSentences = [
      greeting,
      nudgeSentence,
      noPressure,
      followUpSignOff,
    ];
    return {
      subject: sanitizeNoEmDash(followUpSubject),
      sentences: followUpSentences,
      body: formatSentencesToBody(followUpSentences),
    };
  }

  const cleanOneLiner = stripTrailingPeriod(
    sanitizeNoEmDash(company.oneLiner)
  );
  const hasOverlap = matchResult.reasons.length > 0;
  const topReason = matchResult.reasons[0];
  const userClaimSentence = pickBestUserClaimSentence(
    profile,
    allowedFacts,
    company,
    tone,
    seed
  );

  // Neutral greeting slot
  const greeting: DraftSentence = {
    text: pickVariant(
      [`Hi ${firstName},`, `Hello ${firstName},`, `Hey ${firstName},`],
      seed
    ),
    factIds: [],
    neutral: true,
  };

  // Neutral closing / sign-off slot
  const signOffText = senderName
    ? pickVariant(
        [`Best, ${senderName}`, `Thanks, ${senderName}`, `Regards, ${senderName}`],
        seed,
        2
      )
    : pickVariant(["Best,", "Thanks,", "Regards,"], seed, 2);

  const signOff: DraftSentence = {
    text: signOffText,
    factIds: [],
    neutral: true,
  };

  const sentences: DraftSentence[] = [];
  let subject = "";

  if (tone === "short") {
    // 3-4 sentences, direct ask
    subject = hasOverlap && topReason
      ? pickVariant(
          [
            `${company.name} + ${topReason.userFact}`,
            `Quick note on ${company.name}`,
            `${topReason.userFact} / ${company.name}`,
          ],
          seed
        )
      : pickVariant(
          [
            `Quick note on ${company.name}`,
            `Interested in ${company.name} (${company.sector})`,
            `Short note on your work in ${company.sector}`,
          ],
          seed
        );

    sentences.push(greeting);

    if (hasOverlap && topReason) {
      sentences.push(
        buildOverlapSentence(topReason, company, allowedFacts, person, seed)
      );
      if (userClaimSentence) {
        sentences.push(userClaimSentence);
      }
    } else {
      sentences.push({
        text: sanitizeNoEmDash(
          pickVariant(
            [
              `I am writing a short note because ${company.name}'s work in ${company.sector} (${lowercaseLeading(cleanOneLiner)}) stood out to me.`,
              `I have been following ${company.name}'s work in ${company.sector} and wanted to send a quick note.`,
              `Your focus at ${company.name} on ${lowercaseLeading(cleanOneLiner)} caught my eye while exploring ${company.sector} teams.`,
            ],
            seed
          )
        ),
        factIds: dedupeIds([companyNameId, companySectorId, companyOneLinerId]),
        neutral: false,
      });
      if (userClaimSentence) {
        sentences.push(userClaimSentence);
      }
    }

    sentences.push({
      text: pickVariant(
        [
          "Would you be open to a quick 10-minute chat this week?",
          "Could we speak for a quick 10 minutes this week about how I might help?",
          "Do you have 10 minutes this week for a brief call?",
        ],
        seed,
        1
      ),
      factIds: [],
      neutral: true,
    });

    // Keep short strictly 3-4 sentences: merge sign-off only when 3 sentences so far
    if (sentences.length < 4) {
      sentences.push(signOff);
    }
  } else if (tone === "warm") {
    // Friendly, 5-6 sentences, curiosity
    subject = hasOverlap && topReason
      ? pickVariant(
          [
            `Curious about ${company.name} (${topReason.userFact})`,
            `Following ${company.name}'s work in ${company.sector}`,
            `Quick hello from ${topReason.userFact}`,
          ],
          seed
        )
      : pickVariant(
          [
            `Curious about what you are building at ${company.name}`,
            `Following ${company.name} in ${company.sector}`,
            `Quick question on ${company.name}`,
          ],
          seed
        );

    sentences.push(greeting);

    // Sentence 2: genuine curiosity about company & problem
    sentences.push({
      text: sanitizeNoEmDash(
        pickVariant(
          [
            `I have been following ${company.name} and liked how clearly you focus on ${lowercaseLeading(cleanOneLiner)}.`,
            `What you are building at ${company.name} around ${lowercaseLeading(cleanOneLiner)} stood out while I was reading up on ${company.sector} startups.`,
            `I came across ${company.name} in ${company.sector} and found your focus on ${lowercaseLeading(cleanOneLiner)} thoughtful.`,
          ],
          seed
        )
      ),
      factIds: dedupeIds([companyNameId, companyOneLinerId, companySectorId]),
      neutral: false,
    });

    // Sentence 3: true overlap OR honest no-overlap sector curiosity
    if (hasOverlap && topReason) {
      sentences.push(
        buildOverlapSentence(topReason, company, allowedFacts, person, seed)
      );
    } else {
      sentences.push({
        text: sanitizeNoEmDash(
          pickVariant(
            [
              `We do not have a shared background on paper, yet ${company.sector} is a space I genuinely want to learn and build in.`,
              `Even though our paths have not crossed yet, I enjoy digging into ${company.sector} products in ${company.city}.`,
              `I have been exploring early-stage ${company.sector} teams, and ${company.stage} companies like ${company.name} feel like the best place to learn fast.`,
            ],
            seed,
            1
          )
        ),
        factIds: dedupeIds([
          companySectorId,
          companyCityId,
          companyStageId,
          companyNameId,
        ]),
        neutral: false,
      });
    }

    // Sentence 4: grounded user background OR honest sector interest
    if (userClaimSentence) {
      sentences.push(userClaimSentence);
    } else {
      sentences.push({
        text: sanitizeNoEmDash(
          `I am especially curious how ${company.name} approaches early product trade-offs in ${company.sector}.`
        ),
        factIds: dedupeIds([companyNameId, companySectorId]),
        neutral: false,
      });
    }

    // Sentence 5: friendly curiosity ask (neutral)
    sentences.push({
      text: pickVariant(
        [
          "If you have a few minutes this week, I would love to hear how your team is thinking about the next few months and where someone eager to ship could help.",
          "Would you be up for a brief 15-minute chat sometime this week to share what your team is prioritizing next?",
          "If you are open to a short chat this week, I would really enjoy learning what problem matters most to your team right now.",
        ],
        seed,
        2
      ),
      factIds: [],
      neutral: true,
    });

    // Sentence 6: warm sign-off
    sentences.push(signOff);
  } else {
    // bold: confident, specific ask, one clear claim from user facts
    subject = hasOverlap && topReason
      ? pickVariant(
          [
            `Contributing at ${company.name} (${topReason.userFact})`,
            `10-minute chat on helping ${company.name}`,
            `${topReason.userFact} and ${company.name}`,
          ],
          seed
        )
      : pickVariant(
          [
            `10-minute chat on contributing at ${company.name}`,
            `Helping ${company.name} ship in ${company.sector}`,
            `Direct note for ${company.name}`,
          ],
          seed
        );

    sentences.push(greeting);

    // Sentence 2: direct hook
    if (hasOverlap && topReason) {
      sentences.push(
        buildOverlapSentence(topReason, company, allowedFacts, person, seed)
      );
    } else {
      sentences.push({
        text: sanitizeNoEmDash(
          pickVariant(
            [
              `I have been following ${company.name} (${company.stage}, ${company.city}) and want to work on ${lowercaseLeading(cleanOneLiner)}.`,
              `${company.name}'s focus on ${lowercaseLeading(cleanOneLiner)} in ${company.sector} is the exact kind of problem I want to work on.`,
              `I am targeting ${company.sector} teams and ${company.name} stood out for ${lowercaseLeading(cleanOneLiner)}.`,
            ],
            seed
          )
        ),
        factIds: dedupeIds([
          companyNameId,
          companyStageId,
          companyCityId,
          companyOneLinerId,
          companySectorId,
        ]),
        neutral: false,
      });
    }

    // Sentence 3: one clear claim from user facts (or honest sector note when user has none)
    if (userClaimSentence) {
      sentences.push(userClaimSentence);
    } else {
      sentences.push({
        text: sanitizeNoEmDash(
          `I am focused on ${company.sector} and ready to take on execution work from day one.`
        ),
        factIds: dedupeIds([companySectorId]),
        neutral: false,
      });
    }

    // Sentence 4: specific confident ask
    sentences.push({
      text: pickVariant(
        [
          "Can we do a quick 10-minute call on Thursday or Friday to discuss where I could take work off your plate?",
          "Would you be open to a focused 10-minute call this week so I can share how I could contribute right away?",
          "Are you free for a 10-minute call this week to see if my background fits what you need next?",
        ],
        seed,
        1
      ),
      factIds: [],
      neutral: true,
    });

    // Sentence 5: sign-off
    sentences.push(signOff);
  }

  const body = formatSentencesToBody(sentences);

  return {
    subject: sanitizeNoEmDash(subject),
    sentences,
    body,
  };
}

/** Formats generated sentences into a readable email body with greeting/sign-off spacing. */
export function formatSentencesToBody(sentences: DraftSentence[]): string {
  if (sentences.length === 0) return "";
  if (sentences.length === 1) return sentences[0]!.text;
  if (sentences.length === 2) return `${sentences[0]!.text}\n\n${sentences[1]!.text}`;

  const first = sentences[0]!.text;
  const last = sentences[sentences.length - 1]!.text;
  const isLastSignOff = /^(?:best|thanks|thank you|regards|warm regards|cheers)/i.test(
    last
  );

  if (isLastSignOff) {
    const middle = sentences
      .slice(1, -1)
      .map((s) => s.text)
      .join(" ");
    return `${first}\n\n${middle}\n\n${last}`;
  }

  const rest = sentences
    .slice(1)
    .map((s) => s.text)
    .join(" ");
  return `${first}\n\n${rest}`;
}
