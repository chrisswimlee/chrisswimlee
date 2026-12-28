// The /resume/ page. Mirrors the one-page PDF at site.resumePdf: change both together.
// The longer write-ups of each job live in site.ts and show under Experience.

export type ResumeRole = {
  title: string;
  company: string;
  dates: string;
  location: string;
  note: string;
  bullets: string[];
};

export const resumeSummary =
  'Software engineer who has shipped production systems at Goldman Sachs and taken new systems from zero to live. Three years on beneficiary and market-data platforms used across the firm, then a trading system taken to live orders. Now head of IT and assistant professor at HAIT, a new AI institute in Thailand.';

export const resumeRoles: ResumeRole[] = [
  {
    title: 'Head of IT and Assistant Professor',
    company: 'HAIT — Hebron Asia International Institute of Technology',
    dates: 'Jul 2026 — present',
    location: 'Chiang Rai, Thailand',
    note: 'New English-language university in AI engineering. First class in 2026, and no IT team to inherit.',
    bullets: [
      'Stood up AWS hosting, security, accounts, and the campus systems before the building opened.',
      'Rebuilt haitedu.com and shipped the public chatbot prospective students use.',
      'Set up self-hosted assistants for staff workflows, and wrote and taught the first AI course.',
    ],
  },
  {
    title: 'Founding CTO',
    company: 'Stealth startup (funded)',
    dates: 'Sep 2025 — Aug 2026',
    location: 'New York, NY',
    note: 'Funded trading startup. Crypto futures on Kraken, from an empty repository to live orders.',
    bullets: [
      'Built a Python, Kafka, and Spring Boot path for millions of ticks a day, under 100ms from the feed to the book.',
      'Owned the model loop: PyTorch time-series signals retrained through the day, shipped with Docker and GitLab CI.',
      'Built agents that checked portfolios against the SQL ledger, and a pre-market brief that cut manual analysis by 90%.',
    ],
  },
  {
    title: 'Full Stack Software Developer',
    company: 'Goldman Sachs',
    dates: 'May 2022 — Jul 2025',
    location: 'New York, NY',
    note: 'Client-servicing technology: who gets paid on an account, and market data used by teams across the firm.',
    bullets: [
      'Built a beneficiary system in Java, Spring Boot, and Docker for 10,000+ accounts, cutting processing time by 80%.',
      'Scaled Kafka pipelines and REST APIs used by 50+ internal teams, and cut data-access latency by 15%.',
      'On the trading, compliance, and market-data APIs, restored a post-deploy outage in 30 minutes and cut tickets 25%.',
    ],
  },
  {
    title: 'Full Stack Software Engineer',
    company: 'One Dave Software',
    dates: 'Oct 2020 — May 2022',
    location: 'La Brea, CA',
    note: 'Consultancy for Curtis, a government nuclear contractor, and for national defense programs.',
    bullets: [
      'Built inventory pipelines and screens inside Curtis’s systems, and defense web apps that passed security review.',
      'Led an email-system upgrade that cut server response time by 70%.',
    ],
  },
];

export const resumeSkills = {
  Languages: ['Python', 'Java', 'SQL', 'JavaScript', 'C++', 'C#'],
  Backend: ['Spring Boot', 'Apache Kafka', 'REST APIs', 'Docker', 'AWS', 'GitLab CI/CD'],
  'Data / ML': ['PyTorch', 'NumPy', 'Time-series models'],
  Testing: ['JUnit', 'Selenium', 'TestNG'],
  Spoken: ['English', 'Korean'],
};
