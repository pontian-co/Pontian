// Pitch pages for education creators, one per handle at /education/<handle>.
// Every figure about a creator is taken from a public page listed in `sources`.

export type DemoQuestion = {
  topic: string;
  position: string;
  stem: string;
  instruction: string;
  multiple: boolean;
  choices: { text: string; correct: boolean }[];
  rationale: string;
};

export type Creator = {
  handle: string;
  first: string;
  name: string;
  exam: string;
  platform: string;
  description: string;
  hero: string;
  reach: { value: string; label: string }[];
  today: { heading: [string, string]; body: string; product: string };
  yours: { heading: [string, string]; body: string };
  modules: { name: string; detail: string }[];
  demo: { heading: [string, string]; body: string; rail: string[]; streak: string; question: DemoQuestion };
  market: { heading: [string, string]; body: string; rows: { name: string; price: string; detail: string }[] };
  upside: {
    body: string;
    basis: string;
    students: number;
    studentsMax: number;
    oneOff: number;
    oneOffLabel: string;
    share: number;
    price: number;
    months: number;
  };
  close: [string, string];
  sources: { label: string; href: string }[];
};

export const CHECKED = "December 6, 2026";

export const caseModules = ["Question bank", "Practice tests", "Daily drills", "Weekly calls", "Courses", "Study planner"];

export const creators: Creator[] = [
  {
    handle: "nursingstudybyally",
    first: "Ally",
    name: "Ally, RN",
    exam: "NCLEX",
    platform: "Nursing Study by Ally",
    description: "What Pontian would build around Nursing Study by Ally: an NCLEX platform with a question bank, adaptive practice exams and a membership.",
    hero: "132,800 people follow you on TikTok for help passing the NCLEX. This is what we would build around that.",
    reach: [
      { value: "132.8K", label: "TikTok followers" },
      { value: "$40", label: "Your study guide" },
      { value: "328,443", label: "NCLEX-RN candidates in 2025" },
    ],
    today: {
      heading: ["A big audience.", "One PDF at a time."],
      body: "Your study guide sells for $40 and the bundle for $55. A student pays once, downloads it, and has nothing left to buy from you. When they need a question bank, your link sends them to Archer.",
      product: "$40 study guide",
    },
    yours: {
      heading: ["Your notes become", "the whole prep."],
      body: "Your guide and your way of explaining things sit in the middle. Around them go the parts students now leave you to find: questions, practice exams, a daily habit, live review and tutors.",
    },
    modules: [
      { name: "NGN question bank", detail: "Case studies, bow-tie, matrix and select-all items, each with your rationale and scored the way the exam scores them." },
      { name: "Adaptive practice exam", detail: "85 to 150 items with a five-hour clock, stopping when the result is clear, as the real one does." },
      { name: "Daily five", detail: "Five questions a day picked from each student's weak areas, with a streak that brings them back tomorrow." },
      { name: "Weekly live review", detail: "One group session a week with you, recorded for members who miss it." },
      { name: "Your study guide", detail: "The notes and the 30-day plan, built into the platform and linked to the questions on each topic." },
      { name: "Tutor network", detail: "The tutors you approve, matched to students who need one, with booking and payment on the platform." },
    ],
    demo: {
      heading: ["A small piece", "of your platform."],
      body: "Answer it. This is the format your students will sit in the exam, with the rationale they would get from you.",
      rail: ["Home", "Question bank", "Practice exam", "Daily five", "Live review", "Tutors"],
      streak: "Day 6",
      question: {
        topic: "Pharmacology",
        position: "Question 4 of 5",
        stem: "A client is due for a morning dose of digoxin 0.125 mg. Which findings should the nurse report to the provider before giving it?",
        instruction: "Select all that apply.",
        multiple: true,
        choices: [
          { text: "Apical pulse of 52 beats per minute", correct: true },
          { text: "Serum potassium of 3.1 mEq/L", correct: true },
          { text: "Blood pressure of 128/78 mm Hg", correct: false },
          { text: "Seeing yellow halos around lights", correct: true },
          { text: "Urine output of 60 mL per hour", correct: false },
          { text: "Nausea and no appetite since yesterday", correct: true },
        ],
        rationale: "A slow pulse, nausea and yellow halos are early signs of digoxin toxicity, and low potassium makes toxicity more likely. Hold the dose and call the provider. The blood pressure and urine output are within normal limits.",
      },
    },
    market: {
      heading: ["Your students already", "pay someone monthly."],
      body: "They buy your guide, then subscribe to a question bank somewhere else. The second purchase is the larger one.",
      rows: [
        { name: "Archer Review", price: "$79 a month", detail: "3,100+ questions, readiness exams" },
        { name: "UWorld", price: "$139 for 30 days", detail: "Question bank, adaptive tests" },
        { name: "SimpleNursing", price: "$50 to $60 a month", detail: "Videos and 4,000 questions" },
      ],
    },
    upside: {
      body: "A guide is bought once. A membership is paid each month a student is preparing, and gives them a reason to stay.",
      basis: "The starting figures are ours: 275 guides a month is about $11,000 at $40, in line with the slower months you described to Sellfy. Change them to your own.",
      students: 275,
      studentsMax: 800,
      oneOff: 40,
      oneOffLabel: "study guide",
      share: 40,
      price: 39,
      months: 3,
    },
    close: ["Thirty minutes, Ally.", "We will show you how it works."],
    sources: [
      { label: "Sellfy: Ally's story, follower count and sales", href: "https://sellfy.com/blog/how-ally-turned-terrible-tiktoks-into-a-25000-month-selling-nursing-school-notes/" },
      { label: "Nursing Study by Ally store: products and prices", href: "https://nursingstudybyally.sellfy.store/" },
      { label: "Linktree: Archer affiliate link", href: "https://linktr.ee/nursingstudybyally" },
      { label: "NCSBN: 2025 NCLEX statistics and exam length", href: "https://ncsbn.org/public-files/2025_NCLEXExamStats_Final.pdf" },
      { label: "Competitor prices, from a published comparison", href: "https://nclexkey.com/resources/uworld-vs-archer-review/" },
      { label: "SimpleNursing price, from a published comparison", href: "https://mocktestprep.com/nclex/compare-uworld-simplenursing/" },
    ],
  },
  {
    handle: "civilgriffin",
    first: "Griffin",
    name: "Griffin Furlong, P.E.",
    exam: "FE Civil",
    platform: "Civil Hub",
    description: "What Pontian would build around Civil Griffin: a Civil Hub membership with an FE Civil question bank, exam simulator, courses and live sessions.",
    hero: "116,000 people follow you on TikTok to learn how civil engineering works in practice. This is what we would build around that.",
    reach: [
      { value: "116.1K", label: "TikTok followers" },
      { value: "81.7K", label: "Instagram followers" },
      { value: "28.8K", label: "YouTube subscribers" },
    ],
    today: {
      heading: ["A big audience.", "A shelf of downloads."],
      body: "Civil Hub sells guides, templates and crash courses for $8 to $40, one download at a time. Your FE practice set is 115 problems in a PDF for $18. An engineer buys a file and has no reason to come back next month.",
      product: "$18 problem set",
    },
    yours: {
      heading: ["Civil Hub, from student", "to licensed engineer."],
      body: "You teach the whole path: school, the FE, the first job, the PE. One membership can follow an engineer along it, with you in the middle and the tools around you.",
    },
    modules: [
      { name: "FE Civil question bank", detail: "Problems across all 14 exam areas, each with your worked solution and the reference handbook page it uses." },
      { name: "FE exam simulator", detail: "110 questions in 5 hours 20 minutes with the scheduled break, laid out like the computer-based exam." },
      { name: "Daily problem", detail: "One problem a day from each member's weakest area, with a streak that brings them back tomorrow." },
      { name: "Live office hours", detail: "A weekly session with you on exam problems or real project questions, recorded for members." },
      { name: "Courses and tools", detail: "Your Civil 3D, land development and project management courses, with the calculators and templates, in one library." },
      { name: "Firm licences", detail: "Seats a firm buys for its interns and EITs, with progress their manager can see." },
    ],
    demo: {
      heading: ["A small piece", "of Civil Hub."],
      body: "Answer it. This is how a member would practise for the FE, with the worked solution they would get from you.",
      rail: ["Home", "Question bank", "FE simulator", "Daily problem", "Office hours", "Courses"],
      streak: "Day 6",
      question: {
        topic: "Structural engineering",
        position: "Question 4 of 5",
        stem: "A simply supported beam spans 20 ft and carries a uniform load of 1.5 kips/ft, including its own weight. The maximum bending moment is most nearly:",
        instruction: "Choose one.",
        multiple: false,
        choices: [
          { text: "37.5 kip-ft", correct: false },
          { text: "60 kip-ft", correct: false },
          { text: "75 kip-ft", correct: true },
          { text: "150 kip-ft", correct: false },
        ],
        rationale: "For a simply supported beam under a uniform load, the maximum moment is at midspan: M = wL²/8 = 1.5 × 20² / 8 = 75 kip-ft. 150 kip-ft comes from dividing by 4, and 37.5 kip-ft from dividing by 16.",
      },
    },
    market: {
      heading: ["FE prep is sold", "by the month."],
      body: "The established courses charge a monthly or one-time fee many times the price of a PDF. None of them has your audience.",
      rows: [
        { name: "PPI (Kaplan)", price: "$149 a month", detail: "2,700+ questions, two full exams" },
        { name: "PrepFE", price: "$59.99 a month", detail: "500+ problems, timed exams" },
        { name: "Civil Engineering Academy", price: "$397 a month", detail: "Video course, exam simulator" },
      ],
    },
    upside: {
      body: "A download is bought once. A membership is paid each month an engineer is studying or learning, and gives them a reason to stay.",
      basis: "We do not know your sales, so the starting figures are placeholders. Change them to your own.",
      students: 80,
      studentsMax: 400,
      oneOff: 18,
      oneOffLabel: "problem set",
      share: 40,
      price: 29,
      months: 5,
    },
    close: ["Thirty minutes, Griffin.", "We will show you how it works."],
    sources: [
      { label: "TikTok: @civilgriffin follower count", href: "https://www.tiktok.com/@civilgriffin" },
      { label: "griffinfurlong.com: Instagram audience and training", href: "https://www.griffinfurlong.com/" },
      { label: "YouTube: Civil Griffin channel", href: "https://www.youtube.com/@civilgriffin" },
      { label: "Civil Hub on Payhip: products and prices", href: "https://payhip.com/civilhub" },
      { label: "NCEES: FE exam format", href: "https://ncees.org/exams/fe-exam/" },
      { label: "PPI: FE Civil prices", href: "https://ppi2pass.com/fe-exam/civil" },
      { label: "PrepFE: prices", href: "https://www.prepfe.com/pricing" },
      { label: "Civil Engineering Academy: FE review course", href: "https://civilfereviewcourse.com/" },
    ],
  },
];

export function findCreator(handle: string) {
  return creators.find((creator) => creator.handle === handle.toLowerCase()) ?? null;
}
