import startupsDataset from "../data/startups.json";
import type { ExtractedFact, FactKind, ProfileAnswers } from "./types";

const MAX_FACT_LENGTH = 120;

interface DictionaryEntry {
  canonical: string;
  patterns: RegExp[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function boundaryPattern(phrase: string, caseSensitive = false): RegExp {
  const escaped = escapeRegExp(phrase);
  return new RegExp(
    `(?<![a-zA-Z0-9])${escaped}(?![a-zA-Z0-9])`,
    caseSensitive ? "" : "i"
  );
}

function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function cleanFactValue(raw: string): string {
  let cleaned = normalizeSpace(raw)
    .replace(/^[-•*·▪◦\d.)\s]+(?=[A-Za-z0-9])/, "")
    .replace(/^[,;:|/]+|[,;:|/]+$/g, "")
    .trim();

  if (cleaned.length > MAX_FACT_LENGTH) {
    const sliced = cleaned.slice(0, MAX_FACT_LENGTH);
    const lastSpace = sliced.lastIndexOf(" ");
    cleaned = (lastSpace > 60 ? sliced.slice(0, lastSpace) : sliced).trim();
  }
  return cleaned;
}

function dedupeFacts(facts: ExtractedFact[]): ExtractedFact[] {
  const seen = new Set<string>();
  const result: ExtractedFact[] = [];
  for (const fact of facts) {
    const value = cleanFactValue(fact.value);
    if (value.length < 2) continue;
    const key = `${fact.kind}::${value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      kind: fact.kind,
      value,
      source: fact.source,
    });
  }
  return result;
}

function entry(
  canonical: string,
  aliases: Array<string | { term: string; caseSensitive?: boolean }>
): DictionaryEntry {
  return {
    canonical,
    patterns: aliases.map((alias) =>
      typeof alias === "string"
        ? boundaryPattern(alias, false)
        : boundaryPattern(alias.term, Boolean(alias.caseSensitive))
    ),
  };
}

/** Dictionary of Indian and global colleges/universities for deterministic matching. */
export const EDUCATION_DICTIONARY: DictionaryEntry[] = [
  // IITs
  entry("IIT Bombay", ["IIT Bombay", "Indian Institute of Technology Bombay", { term: "IITB", caseSensitive: true }]),
  entry("IIT Delhi", ["IIT Delhi", "Indian Institute of Technology Delhi", { term: "IITD", caseSensitive: true }]),
  entry("IIT Madras", ["IIT Madras", "Indian Institute of Technology Madras", { term: "IITM", caseSensitive: true }]),
  entry("IIT Kanpur", ["IIT Kanpur", "Indian Institute of Technology Kanpur", { term: "IITK", caseSensitive: true }]),
  entry("IIT Kharagpur", ["IIT Kharagpur", "Indian Institute of Technology Kharagpur", { term: "IITKGP", caseSensitive: true }]),
  entry("IIT Roorkee", ["IIT Roorkee", "Indian Institute of Technology Roorkee", { term: "IITR", caseSensitive: true }]),
  entry("IIT Guwahati", ["IIT Guwahati", "Indian Institute of Technology Guwahati", { term: "IITG", caseSensitive: true }]),
  entry("IIT Hyderabad", ["IIT Hyderabad", "Indian Institute of Technology Hyderabad", { term: "IITH", caseSensitive: true }]),
  entry("IIT BHU", ["IIT BHU", "IIT (BHU) Varanasi", "IIT Varanasi", "Indian Institute of Technology (BHU) Varanasi"]),
  entry("IIT Indore", ["IIT Indore", "Indian Institute of Technology Indore"]),
  entry("IIT Patna", ["IIT Patna", "Indian Institute of Technology Patna"]),
  entry("IIT Mandi", ["IIT Mandi", "Indian Institute of Technology Mandi"]),
  entry("IIT Ropar", ["IIT Ropar", "Indian Institute of Technology Ropar"]),
  entry("IIT Gandhinagar", ["IIT Gandhinagar", "Indian Institute of Technology Gandhinagar"]),
  entry("IIT Jodhpur", ["IIT Jodhpur", "Indian Institute of Technology Jodhpur"]),
  entry("IIT Bhubaneswar", ["IIT Bhubaneswar", "Indian Institute of Technology Bhubaneswar"]),
  entry("IIT Dhanbad", ["IIT Dhanbad", "IIT (ISM) Dhanbad", "ISM Dhanbad"]),
  entry("IIT Tirupati", ["IIT Tirupati", "Indian Institute of Technology Tirupati"]),
  entry("IIT Palakkad", ["IIT Palakkad", "Indian Institute of Technology Palakkad"]),
  entry("IIT Dharwad", ["IIT Dharwad", "Indian Institute of Technology Dharwad"]),
  entry("IIT Bhilai", ["IIT Bhilai", "Indian Institute of Technology Bhilai"]),
  entry("IIT Goa", ["IIT Goa", "Indian Institute of Technology Goa"]),
  entry("IIT Jammu", ["IIT Jammu", "Indian Institute of Technology Jammu"]),

  // NITs
  entry("NIT Trichy", ["NIT Trichy", "NIT Tiruchirappalli", "National Institute of Technology Tiruchirappalli", "National Institute of Technology Trichy"]),
  entry("NIT Surathkal", ["NIT Surathkal", "NIT Karnataka", "NITK", "National Institute of Technology Karnataka"]),
  entry("NIT Warangal", ["NIT Warangal", "NITW", "National Institute of Technology Warangal"]),
  entry("NIT Rourkela", ["NIT Rourkela", "National Institute of Technology Rourkela"]),
  entry("NIT Calicut", ["NIT Calicut", "National Institute of Technology Calicut"]),
  entry("MNNIT Allahabad", ["MNNIT Allahabad", "NIT Allahabad", "Motilal Nehru National Institute of Technology"]),
  entry("MNIT Jaipur", ["MNIT Jaipur", "NIT Jaipur", "Malaviya National Institute of Technology"]),
  entry("VNIT Nagpur", ["VNIT Nagpur", "NIT Nagpur", "Visvesvaraya National Institute of Technology"]),
  entry("NIT Kurukshetra", ["NIT Kurukshetra", "National Institute of Technology Kurukshetra"]),
  entry("NIT Durgapur", ["NIT Durgapur", "National Institute of Technology Durgapur"]),
  entry("NIT Silchar", ["NIT Silchar", "National Institute of Technology Silchar"]),
  entry("NIT Hamirpur", ["NIT Hamirpur", "National Institute of Technology Hamirpur"]),
  entry("NIT Jalandhar", ["NIT Jalandhar", "Dr. B R Ambedkar National Institute of Technology"]),
  entry("NIT Raipur", ["NIT Raipur", "National Institute of Technology Raipur"]),
  entry("SVNIT Surat", ["SVNIT Surat", "NIT Surat", "Sardar Vallabhbhai National Institute of Technology"]),
  entry("MANIT Bhopal", ["MANIT Bhopal", "NIT Bhopal", "Maulana Azad National Institute of Technology"]),
  entry("NIT Patna", ["NIT Patna", "National Institute of Technology Patna"]),
  entry("NIT Jamshedpur", ["NIT Jamshedpur", "National Institute of Technology Jamshedpur"]),

  // IIITs
  entry("IIIT Hyderabad", ["IIIT Hyderabad", "IIIT-H", "IIITH", "International Institute of Information Technology Hyderabad"]),
  entry("IIIT Bangalore", ["IIIT Bangalore", "IIIT-B", "IIITB", "International Institute of Information Technology Bangalore"]),
  entry("IIIT Delhi", ["IIIT Delhi", "IIIT-D", "IIITD", "Indraprastha Institute of Information Technology Delhi"]),
  entry("IIIT Allahabad", ["IIIT Allahabad", "IIIT-A", "IIITA", "Indian Institute of Information Technology Allahabad"]),
  entry("IIITM Gwalior", ["IIITM Gwalior", "ABV-IIITM Gwalior", "IIIT Gwalior"]),
  entry("IIITDM Jabalpur", ["IIITDM Jabalpur", "IIIT Jabalpur"]),
  entry("IIITDM Kancheepuram", ["IIITDM Kancheepuram", "IIIT Kancheepuram"]),
  entry("IIIT Pune", ["IIIT Pune"]),
  entry("IIIT Lucknow", ["IIIT Lucknow"]),
  entry("IIIT Vadodara", ["IIIT Vadodara"]),
  entry("IIIT Kota", ["IIIT Kota"]),

  // BITS & Indian Engineering / Private / State Universities
  entry("BITS Pilani", ["BITS Pilani", "Birla Institute of Technology and Science, Pilani", "Birla Institute of Technology and Science Pilani"]),
  entry("BITS Goa", ["BITS Goa", "BITS Pilani Goa", "BITS Pilani K K Birla Goa Campus"]),
  entry("BITS Hyderabad", ["BITS Hyderabad", "BITS Pilani Hyderabad"]),
  entry("VIT Vellore", ["VIT Vellore", "Vellore Institute of Technology", { term: "VIT", caseSensitive: true }]),
  entry("SRM Institute of Science and Technology", ["SRM Institute of Science and Technology", "SRM University", "SRMIST"]),
  entry("Manipal Institute of Technology", ["Manipal Institute of Technology", "Manipal University", "MAHE", "Manipal Academy of Higher Education"]),
  entry("KIIT University", ["KIIT University", "KIIT", "Kalinga Institute of Industrial Technology"]),
  entry("Thapar Institute", ["Thapar Institute of Engineering and Technology", "Thapar University", "TIET Patiala"]),
  entry("RV College of Engineering", ["RV College of Engineering", "RVCE"]),
  entry("BMS College of Engineering", ["BMS College of Engineering", "BMSCE"]),
  entry("PES University", ["PES University", "PESIT"]),
  entry("MS Ramaiah Institute of Technology", ["MS Ramaiah Institute of Technology", "MSRIT"]),
  entry("COEP Technological University", ["COEP", "College of Engineering Pune", "COEP Technological University"]),
  entry("VJTI Mumbai", ["VJTI", "Veermata Jijabai Technological Institute"]),
  entry("ICT Mumbai", ["ICT Mumbai", "Institute of Chemical Technology Mumbai"]),
  entry("Jadavpur University", ["Jadavpur University"]),
  entry("Anna University", ["Anna University", "CEG Guindy"]),
  entry("DTU", ["Delhi Technological University", { term: "DTU", caseSensitive: true }, "Delhi College of Engineering"]),
  entry("NSUT", ["Netaji Subhas University of Technology", { term: "NSUT", caseSensitive: true }, { term: "NSIT", caseSensitive: true }]),
  entry("IGDTUW", [{ term: "IGDTUW", caseSensitive: true }, "Indira Gandhi Delhi Technical University for Women"]),
  entry("DA-IICT", ["DA-IICT", "DAIICT", "Dhirubhai Ambani Institute of Information and Communication Technology"]),
  entry("LNMIIT", ["LNMIIT", "LNM Institute of Information Technology"]),
  entry("Shiv Nadar University", ["Shiv Nadar University"]),
  entry("Ashoka University", ["Ashoka University"]),
  entry("Plaksha University", ["Plaksha University"]),
  entry("IIEST Shibpur", ["IIEST Shibpur", "Indian Institute of Engineering Science and Technology Shibpur"]),
  entry("NMIMS", ["NMIMS", "Narsee Monjee Institute of Management Studies"]),
  entry("Symbiosis", ["Symbiosis International University", "Symbiosis Institute of Technology", "SIBM Pune"]),
  entry("Christ University", ["Christ University"]),
  entry("Wilson College, Mumbai", ["Wilson College, Mumbai", "Wilson College"]),
  entry("Amrita Vishwa Vidyapeetham", ["Amrita Vishwa Vidyapeetham", "Amrita University"]),
  entry("PSG College of Technology", ["PSG College of Technology", "PSG Tech"]),
  entry("SSN College of Engineering", ["SSN College of Engineering"]),

  // IIMs & Management
  entry("IIM Ahmedabad", ["IIM Ahmedabad", { term: "IIMA", caseSensitive: true }, "Indian Institute of Management Ahmedabad"]),
  entry("IIM Bangalore", ["IIM Bangalore", { term: "IIMB", caseSensitive: true }, "Indian Institute of Management Bangalore"]),
  entry("IIM Calcutta", ["IIM Calcutta", { term: "IIMC", caseSensitive: true }, "Indian Institute of Management Calcutta"]),
  entry("IIM Lucknow", ["IIM Lucknow", { term: "IIML", caseSensitive: true }, "Indian Institute of Management Lucknow"]),
  entry("IIM Kozhikode", ["IIM Kozhikode", { term: "IIMK", caseSensitive: true }, "Indian Institute of Management Kozhikode"]),
  entry("IIM Indore", ["IIM Indore", { term: "IIMI", caseSensitive: true }, "Indian Institute of Management Indore"]),
  entry("XLRI Jamshedpur", ["XLRI", "XLRI Jamshedpur"]),
  entry("MDI Gurgaon", ["MDI Gurgaon", "Management Development Institute"]),
  entry("SPJIMR", ["SPJIMR", "S. P. Jain Institute of Management and Research"]),
  entry("FMS Delhi", ["FMS Delhi", "Faculty of Management Studies Delhi"]),
  entry("ISB Hyderabad", ["ISB Hyderabad", "Indian School of Business", { term: "ISB", caseSensitive: true }]),

  // DU Colleges & Central Universities
  entry("University of Delhi", ["University of Delhi", "Delhi University"]),
  entry("St. Stephen's College", ["St. Stephen's College", "St Stephen's College"]),
  entry("SRCC", [{ term: "SRCC", caseSensitive: true }, "Shri Ram College of Commerce"]),
  entry("Hindu College", ["Hindu College"]),
  entry("Hansraj College", ["Hansraj College"]),
  entry("Miranda House", ["Miranda House"]),
  entry("Lady Shri Ram College", ["Lady Shri Ram College", { term: "LSR", caseSensitive: true }]),
  entry("Kirori Mal College", ["Kirori Mal College", "KMC Delhi"]),
  entry("Ramjas College", ["Ramjas College"]),
  entry("Sri Venkateswara College", ["Sri Venkateswara College"]),
  entry("Shaheed Sukhdev College of Business Studies", ["Shaheed Sukhdev College of Business Studies", { term: "SSCBS", caseSensitive: true }]),
  entry("Gargi College", ["Gargi College"]),
  entry("Jesus and Mary College", ["Jesus and Mary College"]),
  entry("University of Mumbai", ["University of Mumbai", "Mumbai University"]),
  entry("Savitribai Phule Pune University", ["Savitribai Phule Pune University", "Pune University"]),
  entry("University of Calcutta", ["University of Calcutta", "Calcutta University"]),
  entry("Banaras Hindu University", ["Banaras Hindu University", { term: "BHU", caseSensitive: true }]),
  entry("Aligarh Muslim University", ["Aligarh Muslim University", { term: "AMU", caseSensitive: true }]),
  entry("Jamia Millia Islamia", ["Jamia Millia Islamia"]),

  // Global Universities
  entry("Stanford University", ["Stanford University", { term: "Stanford", caseSensitive: true }]),
  entry("MIT", ["Massachusetts Institute of Technology", { term: "MIT", caseSensitive: true }]),
  entry("Harvard University", ["Harvard University", "Harvard Business School", "Harvard"]),
  entry("UC Berkeley", ["UC Berkeley", "University of California, Berkeley", "University of California Berkeley"]),
  entry("Carnegie Mellon University", ["Carnegie Mellon University", "Carnegie Mellon", { term: "CMU", caseSensitive: true }]),
  entry("University of Oxford", ["University of Oxford", "Oxford University"]),
  entry("University of Cambridge", ["University of Cambridge", "Cambridge University"]),
  entry("Imperial College London", ["Imperial College London"]),
  entry("ETH Zurich", ["ETH Zurich", "ETH Zürich"]),
  entry("National University of Singapore", ["National University of Singapore", { term: "NUS", caseSensitive: true }]),
  entry("Nanyang Technological University", ["Nanyang Technological University", "NTU Singapore"]),
  entry("Georgia Tech", ["Georgia Institute of Technology", "Georgia Tech"]),
  entry("UIUC", [{ term: "UIUC", caseSensitive: true }, "University of Illinois Urbana-Champaign"]),
  entry("Cornell University", ["Cornell University", "Cornell Tech"]),
  entry("Columbia University", ["Columbia University"]),
  entry("University of Michigan", ["University of Michigan"]),
  entry("University of Toronto", ["University of Toronto"]),
  entry("University of Waterloo", ["University of Waterloo"]),
  entry("Caltech", ["Caltech", "California Institute of Technology"]),
  entry("Princeton University", ["Princeton University"]),
  entry("Yale University", ["Yale University"]),
  entry("University of Pennsylvania", ["University of Pennsylvania", "UPenn", "Wharton"]),
  entry("New York University", ["New York University", { term: "NYU", caseSensitive: true }]),
  entry("UCLA", [{ term: "UCLA", caseSensitive: true }, "University of California, Los Angeles"]),
  entry("University of Washington", ["University of Washington"]),
  entry("UT Austin", ["UT Austin", "University of Texas at Austin"]),
  entry("London School of Economics", ["London School of Economics", { term: "LSE", caseSensitive: true }]),
  entry("McGill University", ["McGill University", "McGill"]),
];

/** ~125 tech and product skills with case-insensitive, word-boundary safe aliases. */
export const SKILL_DICTIONARY: DictionaryEntry[] = [
  // Languages
  entry("TypeScript", ["TypeScript", { term: "TS", caseSensitive: true }]),
  entry("JavaScript", ["JavaScript", "ECMAScript", { term: "JS", caseSensitive: true }]),
  entry("Python", ["Python"]),
  entry("Go", ["Golang", { term: "Go", caseSensitive: true }]),
  entry("Rust", ["Rust"]),
  entry("Java", ["Java"]),
  entry("C++", ["C++", "CPP"]),
  entry("C#", ["C#", "C-Sharp"]),
  entry("Kotlin", ["Kotlin"]),
  entry("Swift", ["Swift"]),
  entry("Ruby", ["Ruby"]),
  entry("PHP", ["PHP"]),
  entry("Scala", ["Scala"]),
  entry("SQL", ["SQL"]),
  entry("Bash", ["Bash", "Shell Scripting"]),
  entry("HTML", ["HTML", "HTML5"]),
  entry("CSS", ["CSS", "CSS3"]),
  entry("Solidity", ["Solidity"]),

  // Frontend & Mobile
  entry("React", ["React", "React.js", "ReactJS"]),
  entry("Next.js", ["Next.js", "NextJS", "Next js"]),
  entry("Vue.js", ["Vue.js", "VueJS", { term: "Vue", caseSensitive: true }]),
  entry("Angular", ["Angular", "AngularJS"]),
  entry("Svelte", ["Svelte", "SvelteKit"]),
  entry("Tailwind CSS", ["Tailwind CSS", "TailwindCSS", "Tailwind"]),
  entry("Redux", ["Redux", "Redux Toolkit"]),
  entry("React Native", ["React Native"]),
  entry("Flutter", ["Flutter"]),
  entry("GraphQL", ["GraphQL"]),
  entry("Apollo", ["Apollo GraphQL", "Apollo Client"]),
  entry("Vite", [{ term: "Vite", caseSensitive: true }]),
  entry("Webpack", ["Webpack"]),
  entry("Playwright", ["Playwright"]),
  entry("Cypress", ["Cypress"]),
  entry("Jest", ["Jest"]),
  entry("Vitest", ["Vitest"]),

  // Backend & APIs
  entry("Node.js", ["Node.js", "NodeJS", "Node js", { term: "Node", caseSensitive: true }]),
  entry("Express.js", ["Express.js", "ExpressJS", { term: "Express", caseSensitive: true }]),
  entry("NestJS", ["NestJS", "Nest.js"]),
  entry("Fastify", ["Fastify"]),
  entry("Django", ["Django"]),
  entry("Flask", ["Flask"]),
  entry("FastAPI", ["FastAPI"]),
  entry("Spring Boot", ["Spring Boot"]),
  entry("Ruby on Rails", ["Ruby on Rails", { term: "Rails", caseSensitive: true }]),
  entry("gRPC", ["gRPC"]),
  entry("REST APIs", ["REST API", "REST APIs", "RESTful", "RESTful APIs"]),
  entry("WebSockets", ["WebSockets", "WebSocket"]),
  entry("Microservices", ["Microservices"]),
  entry("tRPC", ["tRPC"]),
  entry("Prisma", ["Prisma"]),
  entry("Drizzle ORM", ["Drizzle ORM", "Drizzle"]),

  // Databases & Search
  entry("PostgreSQL", ["PostgreSQL", "Postgres"]),
  entry("MySQL", ["MySQL"]),
  entry("SQLite", ["SQLite"]),
  entry("MongoDB", ["MongoDB", "Mongo"]),
  entry("Redis", ["Redis"]),
  entry("DynamoDB", ["DynamoDB"]),
  entry("Cassandra", ["Cassandra"]),
  entry("ClickHouse", ["ClickHouse"]),
  entry("Supabase", ["Supabase"]),
  entry("Firebase", ["Firebase", "Firestore"]),
  entry("Elasticsearch", ["Elasticsearch"]),
  entry("Pinecone", ["Pinecone"]),
  entry("pgvector", ["pgvector"]),
  entry("Neon", [{ term: "Neon", caseSensitive: true }]),

  // Cloud, DevOps & Infra
  entry("AWS", ["AWS", "Amazon Web Services"]),
  entry("GCP", ["GCP", "Google Cloud", "Google Cloud Platform"]),
  entry("Azure", ["Azure", "Microsoft Azure"]),
  entry("Docker", ["Docker"]),
  entry("Kubernetes", ["Kubernetes", "K8s"]),
  entry("Terraform", ["Terraform"]),
  entry("Linux", ["Linux"]),
  entry("Git", ["Git"]),
  entry("GitHub Actions", ["GitHub Actions"]),
  entry("CI/CD", ["CI/CD", "CI CD"]),
  entry("Nginx", ["Nginx"]),
  entry("Cloudflare", ["Cloudflare", "Cloudflare Workers"]),
  entry("Vercel", ["Vercel"]),
  entry("Kafka", ["Kafka", "Apache Kafka"]),
  entry("RabbitMQ", ["RabbitMQ"]),
  entry("Prometheus", ["Prometheus"]),
  entry("Grafana", ["Grafana"]),
  entry("Datadog", ["Datadog"]),
  entry("Sentry", ["Sentry"]),
  entry("Serverless", ["Serverless"]),

  // Data, AI & ML
  entry("Machine Learning", ["Machine Learning", { term: "ML", caseSensitive: true }]),
  entry("Deep Learning", ["Deep Learning"]),
  entry("PyTorch", ["PyTorch"]),
  entry("TensorFlow", ["TensorFlow"]),
  entry("scikit-learn", ["scikit-learn", "sklearn"]),
  entry("Pandas", ["Pandas"]),
  entry("NumPy", ["NumPy"]),
  entry("LLMs", ["LLM", "LLMs", "Large Language Model", "Large Language Models"]),
  entry("RAG", [{ term: "RAG", caseSensitive: true }, "Retrieval Augmented Generation", "Retrieval-Augmented Generation"]),
  entry("NLP", [{ term: "NLP", caseSensitive: true }, "Natural Language Processing"]),
  entry("Computer Vision", ["Computer Vision", { term: "OpenCV", caseSensitive: false }]),
  entry("LangChain", ["LangChain"]),
  entry("Hugging Face", ["Hugging Face", "HuggingFace"]),
  entry("OpenAI API", ["OpenAI API", "OpenAI"]),
  entry("Vector Databases", ["Vector Database", "Vector Databases", "Vector DB"]),
  entry("Fine-tuning", ["Fine-tuning", "Fine tuning"]),
  entry("Data Engineering", ["Data Engineering"]),
  entry("Apache Spark", ["Apache Spark", "PySpark", { term: "Spark", caseSensitive: true }]),
  entry("Airflow", ["Airflow", "Apache Airflow"]),
  entry("dbt", ["dbt"]),
  entry("Snowflake", ["Snowflake"]),
  entry("BigQuery", ["BigQuery"]),

  // Product, Design & Analytics
  entry("Product Management", ["Product Management", "Product Manager"]),
  entry("Product Strategy", ["Product Strategy"]),
  entry("Product Analytics", ["Product Analytics"]),
  entry("Figma", ["Figma"]),
  entry("UI/UX", ["UI/UX", "UX Design", "UI Design", "UX Research"]),
  entry("User Research", ["User Research"]),
  entry("A/B Testing", ["A/B Testing", "AB Testing", "Experimentation"]),
  entry("Growth", ["Growth Hacking", "Growth Engineering", "Product-Led Growth", "PLG"]),
  entry("SEO", [{ term: "SEO", caseSensitive: true }]),
  entry("Mixpanel", ["Mixpanel"]),
  entry("Amplitude", ["Amplitude"]),
  entry("PostHog", ["PostHog"]),
  entry("Segment", [{ term: "Segment", caseSensitive: true }]),
  entry("Power BI", ["Power BI"]),
  entry("Tableau", ["Tableau"]),
  entry("Excel", ["Microsoft Excel", { term: "Excel", caseSensitive: true }]),
  entry("Jira", ["Jira"]),
  entry("Notion", [{ term: "Notion", caseSensitive: true }]),
  entry("Linear", [{ term: "Linear", caseSensitive: true }]),
];

export const CITY_DICTIONARY: DictionaryEntry[] = [
  entry("Bengaluru", ["Bengaluru", "Bangalore"]),
  entry("Mumbai", ["Mumbai", "Bombay"]),
  entry("New Delhi", ["New Delhi"]),
  entry("Delhi", ["Delhi"]),
  entry("Gurugram", ["Gurugram", "Gurgaon"]),
  entry("Noida", ["Noida"]),
  entry("Hyderabad", ["Hyderabad"]),
  entry("Pune", ["Pune"]),
  entry("Chennai", ["Chennai"]),
  entry("Kolkata", ["Kolkata"]),
  entry("Ahmedabad", ["Ahmedabad"]),
  entry("Jaipur", ["Jaipur"]),
  entry("Chandigarh", ["Chandigarh"]),
  entry("Kochi", ["Kochi"]),
  entry("Indore", ["Indore"]),
  entry("Bhubaneswar", ["Bhubaneswar"]),
  entry("San Francisco", ["San Francisco"]),
  entry("New York", ["New York"]),
  entry("London", ["London"]),
  entry("Singapore", ["Singapore"]),
];

export const STARTUP_NAMES: string[] = startupsDataset.startups.map((s) => s.name);

export const CASE_SENSITIVE_STARTUPS = new Set(["Slice", "Porter", "boAt", "Setu"]);

const DEGREE_OR_INSTITUTE_RE =
  /(?:\b(?:B\.?\s?Tech|B\.?\s?E\.?|B\.?\s?Sc\.?|B\.?\s?Com\.?|BBA|MBA|M\.?\s?Tech|M\.?\s?E\.?|M\.?\s?Sc\.?|Ph\.?\s?D\.?|Bachelor(?:'s)?|Master(?:'s)?|University|College|Institute)\b|\b(?:B\.A\.?|BA)\b)/i;

const UPPERCASE_DEGREE_GUARD_RE = /\b(?:BA|B\.A\.)\b/;

const EXPERIENCE_HEADER_RE =
  /^(?:#{1,4}\s*)?(?:work\s+experience|professional\s+experience|internship\s+experience|internships?|experience|employment|work\s+history|career)\s*:?$/i;

const OTHER_SECTION_HEADER_RE =
  /^(?:#{1,4}\s*)?(?:education|academic(?:\s+background)?|skills?|technical\s+skills|projects?|achievements?|awards?|publications?|certifications?|interests?|hobbies|languages?|summary|profile|objective|extracurriculars?|volunteering|positions\s+of\s+responsibility)\s*:?$/i;

const INTEREST_SECTION_HEADER_RE =
  /^(?:#{1,4}\s*)?(?:interests?|hobbies|areas\s+of\s+interest|extracurriculars?)\s*:?$/i;

const ROLE_KEYWORDS_RE =
  /\b(?:intern|internship|engineer|developer|programmer|analyst|manager|designer|associate|lead|fellow|founder|co-founder|cofounder|consultant|researcher|architect|scientist|specialist|trainee|mentee|ambassador|coordinator|head|vp|director|member|contributor)\b/i;

const DATE_FRAGMENT_RE =
  /^(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*\d{2,4}|\d{4}|present|current|ongoing|remote|hybrid|onsite|full[- ]time|part[- ]time|contract)(?:\s*[-–—to]+\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*\d{2,4}|\d{4}|present|current|ongoing))?$/i;

const ACTION_BULLET_START_RE =
  /^(?:built|developed|designed|implemented|led|managed|worked|created|improved|reduced|increased|architected|collaborated|automated|deployed|shipped|wrote|maintained|scaled|launched|analyzed|researched|optimized|integrated|migrated|tested)\b/i;

const AT_ORG_RE =
  /\b(?:intern(?:ed|ship)?|worked|working|engineer|developer|analyst|associate|fellow|researcher|designer|manager|lead|software|product|data|ml|backend|frontend|fullstack|full-stack)?\s*\bat\s+([A-Z][A-Za-z0-9&.'-]*(?:\s+(?:[A-Z][A-Za-z0-9&.'-]*|AI|ML|Labs|Technologies|Tech|Systems|Payments|Pay|Health|Capital|HQ|Inc|Pvt|Ltd|of|and|&)){0,3})/g;

const NON_ORG_AFTER_AT = new Set([
  "scale",
  "home",
  "risk",
  "most",
  "least",
  "first",
  "last",
  "night",
  "present",
  "work",
  "college",
  "university",
  "school",
  "institute",
  "hackathon",
  "hackathons",
]);

const CITY_NAME_SET = new Set(
  CITY_DICTIONARY.flatMap((entry) =>
    [entry.canonical.toLowerCase()]
  ).concat(["bangalore", "gurgaon", "bombay", "india"])
);

function matchesAnyPattern(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function splitInterestTokens(raw: string): string[] {
  return raw
    .split(/(?:,|\n|;|\band\b)/i)
    .map((part) => cleanFactValue(part))
    .filter((part) => part.length >= 2);
}

function cleanEducationLine(line: string): string {
  return cleanFactValue(
    line
      .replace(/\|?\s*(?:CGPA|GPA|Percentage|Score)\s*:?\s*[\d./%]+.*$/i, "")
      .replace(/\(\s*(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|present|expected)\s*\)/gi, "")
      .replace(/\b(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|present|expected)\b/gi, "")
  );
}

function hasDegreeOrSchoolKeyword(line: string): boolean {
  if (!DEGREE_OR_INSTITUTE_RE.test(line)) return false;
  // Ensure lowercase "ba" in normal words isn't caught if only BA matched
  const withoutBa = line.replace(/\b(?:B\.A\.?|BA)\b/g, "");
  if (withoutBa !== line && UPPERCASE_DEGREE_GUARD_RE.test(line)) {
    return true;
  }
  const strippedCheck = line.replace(/\b(?:ba|b\.a\.)\b/gi, "");
  return DEGREE_OR_INSTITUTE_RE.test(strippedCheck);
}

function stripDatesAndParen(segment: string): string {
  return cleanFactValue(
    segment
      .replace(/\((?:[^()]*\d{4}[^()]*|remote|hybrid|onsite|internship)\)/gi, "")
      .replace(
        /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*\d{2,4}\s*[-–—]\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*\d{2,4}|present|current)\b/gi,
        ""
      )
      .replace(/\b(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|present|current)\b/gi, "")
  );
}

function looksLikeCompanyName(candidate: string): boolean {
  if (!candidate || candidate.length < 2 || candidate.length > 70) return false;
  if (DATE_FRAGMENT_RE.test(candidate)) return false;
  if (ACTION_BULLET_START_RE.test(candidate)) return false;
  if (ROLE_KEYWORDS_RE.test(candidate) && candidate.split(/\s+/).length <= 4) {
    return false;
  }
  if (CITY_NAME_SET.has(candidate.toLowerCase())) return false;
  if (NON_ORG_AFTER_AT.has(candidate.toLowerCase())) return false;
  // Avoid extracting plain lowercase sentences
  if (/^[a-z]/.test(candidate) && candidate.split(/\s+/).length > 3) return false;
  // Avoid matching school lines inside experience
  if (EDUCATION_DICTIONARY.some((edu) => matchesAnyPattern(candidate, edu.patterns))) {
    return false;
  }
  return /[A-Za-z]/.test(candidate);
}

function extractCompanyFromExperienceLine(rawLine: string): string | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  const isBullet = /^[-•*·▪◦]/.test(trimmed);
  const line = trimmed.replace(/^[-•*·▪◦]+\s*/, "").trim();
  if (!line || line.length > 120) return null;
  if (isBullet && ACTION_BULLET_START_RE.test(line)) return null;
  if (line.split(/\s+/).length > 14 && /[.!?]$/.test(line)) return null;

  // Pattern: "Role at Company"
  const atMatch = line.match(/^.+?\s+at\s+([^|,–—-]+?)(?:\s*[|,–—(].*)?$/i);
  if (atMatch && atMatch[1]) {
    const candidate = stripDatesAndParen(atMatch[1]);
    if (looksLikeCompanyName(candidate)) return candidate;
  }

  // Split on common resume header delimiters
  const parts = line
    .split(/\s*(?:\||—|–|\s-\s|·|@)\s*/)
    .map((p) => stripDatesAndParen(p))
    .filter((p) => p.length > 0 && !DATE_FRAGMENT_RE.test(p) && !CITY_NAME_SET.has(p.toLowerCase()));

  if (parts.length >= 2) {
    const nonRoleParts = parts.filter((part) => !ROLE_KEYWORDS_RE.test(part));
    if (nonRoleParts.length === 1 && looksLikeCompanyName(nonRoleParts[0])) {
      return nonRoleParts[0];
    }
    // Check comma inside first part e.g. "Software Intern, Acme Corp"
    for (const part of parts) {
      if (part.includes(",")) {
        const subparts = part.split(",").map((s) => stripDatesAndParen(s));
        const subNonRole = subparts.filter(
          (s) => s && !ROLE_KEYWORDS_RE.test(s) && !CITY_NAME_SET.has(s.toLowerCase())
        );
        if (subNonRole.length === 1 && looksLikeCompanyName(subNonRole[0])) {
          return subNonRole[0];
        }
      }
    }
    const candidate = nonRoleParts[0];
    if (candidate && looksLikeCompanyName(candidate)) {
      return candidate;
    }
  }

  // Comma-separated single line: "Backend Intern, Razorpay" or "Acme Labs, Mumbai"
  if (line.includes(",") && !isBullet) {
    const subparts = line
      .split(",")
      .map((s) => stripDatesAndParen(s))
      .filter((s) => s && !DATE_FRAGMENT_RE.test(s) && !CITY_NAME_SET.has(s.toLowerCase()));
    const nonRole = subparts.filter((s) => !ROLE_KEYWORDS_RE.test(s));
    if (nonRole.length === 1 && looksLikeCompanyName(nonRole[0])) {
      return nonRole[0];
    }
  }

  return null;
}

function extractEducation(cvText: string): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  const lines = cvText.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    let matchedDictOnLine = false;
    for (const edu of EDUCATION_DICTIONARY) {
      // Guard MIT when line explicitly says Manipal Institute of Technology
      if (edu.canonical === "MIT" && /manipal\s+institute/i.test(line)) {
        continue;
      }
      if (matchesAnyPattern(line, edu.patterns)) {
        facts.push({ kind: "education", value: edu.canonical, source: "cv" });
        matchedDictOnLine = true;
      }
    }

    if (!matchedDictOnLine && hasDegreeOrSchoolKeyword(line)) {
      const cleaned = cleanEducationLine(line);
      if (cleaned.length >= 4 && !ACTION_BULLET_START_RE.test(cleaned)) {
        facts.push({ kind: "education", value: cleaned, source: "cv" });
      }
    }
  }

  return facts;
}

function stripTrailingSkillsFromOrg(candidate: string): string {
  // If candidate begins with a known startup name followed by unrelated words, prefer the startup name
  for (const startup of STARTUP_NAMES) {
    const escaped = escapeRegExp(startup);
    const prefixRe = new RegExp(`^${escaped}\\s+(.+)$`, "i");
    const match = candidate.match(prefixRe);
    if (match && match[1]) {
      const rest = match[1].trim();
      if (!/^(?:Labs|Technologies|Tech|Payments|Pay|AI|India|Inc|Pvt|Ltd)$/i.test(rest)) {
        return startup;
      }
    }
  }

  const words = candidate.split(/\s+/);
  while (words.length > 1) {
    const tail = words[words.length - 1];
    const isSkillWord = SKILL_DICTIONARY.some((skill) =>
      matchesAnyPattern(tail, skill.patterns)
    );
    if (!isSkillWord) break;
    words.pop();
  }
  return words.join(" ");
}

function extractCompanies(cvText: string): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  const lines = cvText.split(/\r?\n/);

  // 1. Experience / Internship / Work section lines
  let inExperienceSection = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (EXPERIENCE_HEADER_RE.test(line)) {
      inExperienceSection = true;
      continue;
    }
    if (OTHER_SECTION_HEADER_RE.test(line)) {
      inExperienceSection = false;
      continue;
    }

    if (inExperienceSection) {
      const extracted = extractCompanyFromExperienceLine(line);
      if (extracted) {
        facts.push({ kind: "company", value: extracted, source: "cv" });
      }
    }
  }

  // 2. "at <Org>" patterns anywhere in text
  for (const match of cvText.matchAll(AT_ORG_RE)) {
    const rawOrg = stripTrailingSkillsFromOrg(
      stripDatesAndParen(match[1] ?? "")
    );
    if (looksLikeCompanyName(rawOrg)) {
      facts.push({ kind: "company", value: rawOrg, source: "cv" });
    }
  }

  // 3. Startup names from data/startups.json
  for (const companyName of STARTUP_NAMES) {
    const caseSensitive = CASE_SENSITIVE_STARTUPS.has(companyName);
    const pattern = boundaryPattern(companyName, caseSensitive);
    if (pattern.test(cvText)) {
      facts.push({ kind: "company", value: companyName, source: "cv" });
    }
  }

  return facts;
}

function extractSkills(cvText: string): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  for (const skill of SKILL_DICTIONARY) {
    if (matchesAnyPattern(cvText, skill.patterns)) {
      facts.push({ kind: "skill", value: skill.canonical, source: "cv" });
    }
  }
  return facts;
}

function extractInterestsFromText(cvText: string): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  const lines = cvText.split(/\r?\n/);
  let inInterestSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inInterestSection) inInterestSection = false;
      continue;
    }

    const inlineMatch = line.match(
      /^(?:interests?|hobbies|areas\s+of\s+interest|extracurriculars?)\s*:\s*(.+)$/i
    );
    if (inlineMatch && inlineMatch[1]) {
      for (const item of splitInterestTokens(inlineMatch[1])) {
        facts.push({ kind: "interest", value: item, source: "cv" });
      }
      inInterestSection = false;
      continue;
    }

    if (INTEREST_SECTION_HEADER_RE.test(line)) {
      inInterestSection = true;
      continue;
    }

    if (
      OTHER_SECTION_HEADER_RE.test(line) ||
      EXPERIENCE_HEADER_RE.test(line)
    ) {
      inInterestSection = false;
      continue;
    }

    if (inInterestSection) {
      for (const item of splitInterestTokens(line)) {
        facts.push({ kind: "interest", value: item, source: "cv" });
      }
    }
  }

  return facts;
}

function extractLocationsFromText(cvText: string): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  // Scan header lines + explicit Location/Based-in lines to avoid noisy city mentions
  const lines = cvText.split(/\r?\n/);
  const candidateLines = lines
    .slice(0, 8)
    .concat(
      lines.filter((line) =>
        /\b(?:location|based in|city|hometown|address)\b/i.test(line)
      )
    )
    .join("\n");

  for (const city of CITY_DICTIONARY) {
    if (matchesAnyPattern(candidateLines, city.patterns)) {
      facts.push({ kind: "location", value: city.canonical, source: "cv" });
    }
  }

  return facts;
}

/**
 * Deterministic extraction of structured background facts from CV plain text.
 * Uses rule-based dictionaries and patterns with zero network or LLM calls.
 */
export function extractFromText(cvText: string): ExtractedFact[] {
  if (!cvText || !cvText.trim()) return [];

  const combined: ExtractedFact[] = [
    ...extractEducation(cvText),
    ...extractCompanies(cvText),
    ...extractSkills(cvText),
    ...extractInterestsFromText(cvText),
    ...extractLocationsFromText(cvText),
  ];

  return dedupeFacts(combined);
}

/**
 * Deterministic extraction of background facts from short-answer fields.
 */
export function extractFromAnswers(
  answers: Partial<ProfileAnswers>
): ExtractedFact[] {
  const facts: ExtractedFact[] = [];

  if (answers.hometown?.trim()) {
    facts.push({
      kind: "location",
      value: answers.hometown,
      source: "answer",
    });
  }

  if (answers.collegeCity?.trim()) {
    facts.push({
      kind: "location",
      value: answers.collegeCity,
      source: "answer",
    });
  }

  if (answers.activities?.trim()) {
    const items = answers.activities
      .split(/(?:\n|;|,)/)
      .map((item) => cleanFactValue(item))
      .filter((item) => item.length >= 2);
    for (const item of items) {
      facts.push({
        kind: "other",
        value: item,
        source: "answer",
      });
    }
  }

  if (answers.interests?.trim()) {
    for (const item of splitInterestTokens(answers.interests)) {
      facts.push({
        kind: "interest",
        value: item,
        source: "answer",
      });
    }
  }

  if (Array.isArray(answers.targetSectors)) {
    for (const sector of answers.targetSectors) {
      if (typeof sector === "string" && sector.trim()) {
        facts.push({
          kind: "interest",
          value: sector,
          source: "answer",
        });
      }
    }
  }

  return dedupeFacts(facts);
}

export const FACT_KINDS: FactKind[] = [
  "education",
  "company",
  "skill",
  "interest",
  "location",
  "other",
];

export const SKILL_DICTIONARY_COUNT = SKILL_DICTIONARY.length;

function normalizeAliasKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.,()'"’`-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Resolves a school/university string to its canonical dictionary name when known. */
export function canonicalizeEducation(raw: string): string {
  const cleaned = cleanFactValue(raw);
  if (!cleaned) return "";
  for (const edu of EDUCATION_DICTIONARY) {
    if (edu.canonical === "MIT" && /manipal\s+institute/i.test(cleaned)) {
      continue;
    }
    if (matchesAnyPattern(cleaned, edu.patterns)) {
      return edu.canonical.toLowerCase();
    }
  }
  return normalizeAliasKey(cleaned.replace(/,\s*[a-z\s]+$/i, ""));
}

/** Resolves a city name to its canonical lowercase name (alias-aware). */
export function canonicalizeCity(raw: string): string {
  const cleaned = cleanFactValue(raw);
  if (!cleaned) return "";
  for (const city of CITY_DICTIONARY) {
    if (matchesAnyPattern(cleaned, city.patterns)) {
      if (city.canonical === "New Delhi") return "delhi";
      return city.canonical.toLowerCase();
    }
  }
  return normalizeAliasKey(cleaned);
}

/** Returns word-boundary patterns for a skill, reusing SKILL_DICTIONARY aliases when known. */
export function getSkillPatterns(skillName: string): RegExp[] {
  const cleaned = cleanFactValue(skillName);
  if (!cleaned) return [];
  for (const skill of SKILL_DICTIONARY) {
    if (
      skill.canonical.toLowerCase() === cleaned.toLowerCase() ||
      matchesAnyPattern(cleaned, skill.patterns)
    ) {
      return skill.patterns;
    }
  }
  return [boundaryPattern(cleaned, cleaned.length <= 2)];
}

/** Finds all canonical skills from SKILL_DICTIONARY present in text. */
export function findSkillsInText(text: string): string[] {
  const found: string[] = [];
  for (const skill of SKILL_DICTIONARY) {
    if (matchesAnyPattern(text, skill.patterns)) {
      found.push(skill.canonical);
    }
  }
  return found;
}

/** Finds all canonical cities from CITY_DICTIONARY present in text. */
export function findCitiesInText(text: string): string[] {
  const found: string[] = [];
  for (const city of CITY_DICTIONARY) {
    if (matchesAnyPattern(text, city.patterns)) {
      found.push(city.canonical === "New Delhi" ? "Delhi" : city.canonical);
    }
  }
  return Array.from(new Set(found));
}

/** Finds all canonical schools from EDUCATION_DICTIONARY present in text. */
export function findEducationInText(text: string): string[] {
  const found: string[] = [];
  for (const edu of EDUCATION_DICTIONARY) {
    if (edu.canonical === "MIT" && /manipal\s+institute/i.test(text)) {
      continue;
    }
    if (matchesAnyPattern(text, edu.patterns)) {
      found.push(edu.canonical);
    }
  }
  return found;
}
