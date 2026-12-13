/**
 * Sample Lens Academic content: shown on the public /academic page and in the Lens Academic feed until real
 * university articles are published. The institutions and people are made up, and every screen that shows this
 * labels it as sample content.
 */

export interface AcademicSample {
  id: string;
  title: string;
  abstract: string;
  institution: string;
  department: string;
  author: string;
  authorRole: string;
  kind: "Research paper" | "Thesis summary" | "Conference paper" | "Working paper";
  field: string;
  readMin: number;
  citations: number;
  published: string; // YYYY-MM-DD
  openToIndustry: boolean;
}

export const SAMPLE_INSTITUTIONS = [
  { name: "Southern Coast University", country: "Australia", articles: 42 },
  { name: "Northgate Institute of Technology", country: "Singapore", articles: 27 },
  { name: "Harbourview University", country: "New Zealand", articles: 19 },
  { name: "Eastfield Research Institute", country: "Sri Lanka", articles: 14 },
];

export const ACADEMIC_SAMPLES: AcademicSample[] = [
  {
    id: "sample-1",
    title: "Cold Chain Losses on Regional Freight Routes: A Two-Year Field Study",
    abstract:
      "Temperature logs from 1,240 refrigerated loads show where spoilage happens on regional routes, and which handover practices cut it by a third.",
    institution: "Southern Coast University",
    department: "School of Logistics",
    author: "Dr. Amara Fernando",
    authorRole: "Senior Lecturer",
    kind: "Research paper",
    field: "Supply Chain",
    readMin: 14,
    citations: 23,
    published: "2026-11-28",
    openToIndustry: true,
  },
  {
    id: "sample-2",
    title: "Small Language Models for Clinical Note Summaries in Low-Bandwidth Hospitals",
    abstract:
      "We compare four compact models on 9,000 de-identified notes and show which ones keep accuracy when run fully offline on ward computers.",
    institution: "Northgate Institute of Technology",
    department: "Faculty of Computing",
    author: "Wei Lin Tan",
    authorRole: "PhD Candidate",
    kind: "Thesis summary",
    field: "AI",
    readMin: 11,
    citations: 8,
    published: "2026-11-20",
    openToIndustry: true,
  },
  {
    id: "sample-3",
    title: "Household Solar and Battery Uptake After Feed-in Tariff Changes",
    abstract:
      "Survey and meter data from 3,100 homes show how a tariff cut changed who buys batteries, and what it means for grid planning.",
    institution: "Harbourview University",
    department: "Energy Economics Group",
    author: "Prof. Rachel Moana",
    authorRole: "Professor of Economics",
    kind: "Working paper",
    field: "Finance",
    readMin: 9,
    citations: 31,
    published: "2026-11-12",
    openToIndustry: false,
  },
  {
    id: "sample-4",
    title: "Measuring Tourism Recovery with Mobile Payment Data",
    abstract:
      "A method for tracking visitor spending week by week from anonymised payment records, tested across six coastal towns.",
    institution: "Eastfield Research Institute",
    department: "Centre for Tourism Studies",
    author: "Dr. Nuwan Perera",
    authorRole: "Research Fellow",
    kind: "Conference paper",
    field: "Travel",
    readMin: 8,
    citations: 5,
    published: "2026-10-30",
    openToIndustry: true,
  },
  {
    id: "sample-5",
    title: "Peer Tutoring and First-Year Retention in Engineering",
    abstract:
      "Students who joined weekly peer tutoring were 18% more likely to continue into second year. We look at why, and at what it costs to run.",
    institution: "Southern Coast University",
    department: "School of Engineering Education",
    author: "Dr. Priya Raman",
    authorRole: "Lecturer",
    kind: "Research paper",
    field: "Education",
    readMin: 12,
    citations: 14,
    published: "2026-10-18",
    openToIndustry: false,
  },
  {
    id: "sample-6",
    title: "Early Detection of Crop Stress from Low-Cost Drone Imagery",
    abstract:
      "A model trained on 40,000 field images spots water stress in rice paddies about five days before it shows to the eye.",
    institution: "Northgate Institute of Technology",
    department: "Agri-Tech Lab",
    author: "Kavin Rajapaksa",
    authorRole: "Master's Student",
    kind: "Thesis summary",
    field: "Technology",
    readMin: 10,
    citations: 3,
    published: "2026-10-05",
    openToIndustry: true,
  },
];
