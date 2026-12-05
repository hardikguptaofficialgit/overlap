export interface PlaceholderPerson {
  id: string;
  name: string;
  role: string;
  company: string;
  city: string;
  stage: string;
  reason: string;
  email: string;
  experience: {
    title: string;
    org: string;
    period: string;
    note: string;
  }[];
  backgroundNotes: string[];
}

export const PLACEHOLDER_PEOPLE: PlaceholderPerson[] = [
  {
    id: "aarav-mehta",
    name: "Aarav Mehta",
    role: "Co-founder & CTO",
    company: "KathaPay",
    city: "Bengaluru",
    stage: "Seed",
    reason: "Ex-payments infra; hiring early full-stack engineers",
    email: "aarav@kathapay.example",
    experience: [
      {
        title: "Co-founder & CTO",
        org: "KathaPay",
        period: "2024 - Present",
        note: "Building merchant reconciliation APIs for mid-market Indian SaaS.",
      },
      {
        title: "Staff Software Engineer",
        org: "FinStack India",
        period: "2020 - 2024",
        note: "Led UPI settlement reliability and ledger tooling.",
      },
    ],
    backgroundNotes: [
      "B.Tech CSE, IIIT Hyderabad",
      "Writes about ledger correctness and TypeScript backends",
    ],
  },
  {
    id: "diya-nair",
    name: "Diya Nair",
    role: "Founder",
    company: "SetuGrid",
    city: "Mumbai",
    stage: "Pre-Seed",
    reason: "Shared climate-data tooling interest and OSS work",
    email: "diya@setugrid.example",
    experience: [
      {
        title: "Founder",
        org: "SetuGrid",
        period: "2025 - Present",
        note: "Telemetry and dispatch workflows for commercial rooftop fleets.",
      },
      {
        title: "Product Engineer",
        org: "GridSense",
        period: "2021 - 2025",
        note: "Shipped real-time outage dashboards for industrial microgrids.",
      },
    ],
    backgroundNotes: [
      "Maintains small geospatial TypeScript utilities",
      "Previously mentored campus hardware-software teams",
    ],
  },
  {
    id: "kabir-sharma",
    name: "Kabir Sharma",
    role: "Co-founder & CEO",
    company: "VartaFlow",
    city: "Gurugram",
    stage: "Series A",
    reason: "Worked in B2B logistics; values product-minded builders",
    email: "kabir@vartaflow.example",
    experience: [
      {
        title: "Co-founder & CEO",
        org: "VartaFlow",
        period: "2023 - Present",
        note: "Voice-first ops coordination for regional freight networks.",
      },
      {
        title: "Head of Product",
        org: "DakshFreight",
        period: "2019 - 2023",
        note: "Scaled carrier onboarding from 40 to 1,800 fleets.",
      },
    ],
    backgroundNotes: [
      "Active angel in developer-tooling cohorts",
      "Frequently responds to concise 4-line product notes",
    ],
  },
];

export interface PlaceholderDraft {
  id: string;
  recipientName: string;
  recipientRole: string;
  company: string;
  subject: string;
  body: string;
}

export const PLACEHOLDER_DRAFT: PlaceholderDraft = {
  id: "draft-1",
  recipientName: "Aarav Mehta",
  recipientRole: "Co-founder & CTO",
  company: "KathaPay",
  subject: "Ledger reconciliation edge cases + helping out at KathaPay",
  body: `Hi Aarav,

I read your post on idempotent UPI settlement retries and noticed KathaPay is tackling merchant reconciliation for SaaS teams.

Over the past year I built a TypeScript webhook ledger and cut duplicate payout incidents in half for a small billing project. Would love to share a short teardown or explore if there is room for an early product engineer on your team.

Best,
Your Name`,
};

export interface PlaceholderTrackItem {
  id: string;
  person: string;
  company: string;
  role: string;
  status: "Drafted" | "Scheduled" | "Replied";
  updatedAt: string;
}

export const PLACEHOLDER_TRACK_ITEMS: PlaceholderTrackItem[] = [
  {
    id: "t-1",
    person: "Aarav Mehta",
    company: "KathaPay",
    role: "Co-founder & CTO",
    status: "Drafted",
    updatedAt: "Today",
  },
  {
    id: "t-2",
    person: "Diya Nair",
    company: "SetuGrid",
    role: "Founder",
    status: "Scheduled",
    updatedAt: "Yesterday",
  },
  {
    id: "t-3",
    person: "Kabir Sharma",
    company: "VartaFlow",
    role: "Co-founder & CEO",
    status: "Replied",
    updatedAt: "3 days ago",
  },
];
