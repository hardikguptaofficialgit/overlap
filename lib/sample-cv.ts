import type { ProfileAnswers } from "./types";

export const SAMPLE_PROFILE_NAME = "Rohan Kulkarni (Sample Student)";
export const SAMPLE_PROFILE_EMAIL = "rohan.sample@example.com";

export const SAMPLE_CV_TEXT = `Rohan Kulkarni (Fictional Sample Profile)
Mumbai, Maharashtra | rohan.sample@example.com

Education
B.Tech in Computer Science and Engineering, IIT Bombay (2022 - 2026) | CGPA: 8.9/10

Experience
Software Engineering Intern | Razorpay | May 2025 - Jul 2025
- Built idempotent webhook retry queues in TypeScript and PostgreSQL handling 40k daily events.
- Added OpenTelemetry traces and Redis caching to cut p95 latency by 28%.

Backend Developer Intern at Setu | Dec 2024 - Jan 2025
- Built sandbox API connectors using Node.js, Next.js, and Docker for UPI reconciliation demos.

Projects
- Open-source CLI for inspecting REST APIs and GraphQL schemas in Go and Python.
- Deployed RAG semantic search demo using pgvector, FastAPI, and AWS Lambda.

Skills
TypeScript, JavaScript, Python, Go, React, Next.js, Node.js, PostgreSQL, Redis, Docker, AWS, Tailwind CSS, SQL, Git

Interests
Developer tools, fintech infrastructure, long-distance running and open-source software
`;

export const SAMPLE_ANSWERS: ProfileAnswers = {
  hometown: "Pune",
  collegeCity: "Mumbai",
  activities: "Open-source CLI tools, college hackathon organizer",
  interests: "UPI infrastructure, developer experience and marathon running",
  targetSectors: ["Fintech", "Dev Tools"],
};
